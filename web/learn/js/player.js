// The session player. One step is one screen, and nothing scrolls: the
// question on top, a short feedback panel once answered, one button below.
// After an answer, tapping any option shows why it is right or wrong.
// Progress is saved after every answer.

import { h, mdEl, shuffled, pill, toast, track, autofit } from './ui.js';
import { inline, md } from './md.js';
import * as store from './store.js';
import { openTutor } from './tutorsheet.js';

const LABEL = {
  brief: 'The problem',
  read: 'Key idea',
  cold: 'Gut call',
  choice: 'Decide',
  reasons: 'Pick all that hold',
  estimate: 'Estimate',
  order: 'Put in order',
  flaw: 'Spot the flaw',
  build: 'At the keyboard',
};

// ---- scoring --------------------------------------------------------------

const ratio = (a, b) => (a > 0 && b > 0 ? Math.max(a / b, b / a) : Infinity);

export function score(step, ans) {
  if (!ans || !ans.checked) return null;
  switch (step.type) {
    case 'choice':
    case 'card': {
      const kind = step.items[ans.pick]?.kind;
      return kind === 'key' ? 1 : kind === 'fine' ? 0.5 : 0;
    }
    case 'reasons': {
      const picks = new Set(ans.picks);
      const keys = step.items.filter((it) => it.kind === 'key').length;
      let s = 0;
      step.items.forEach((it, i) => {
        if (!picks.has(i)) return;
        if (it.kind === 'key') s += 1;
        if (it.kind === 'trap' || it.kind === 'wrong') s -= 1;
        if (it.kind === 'off') s -= 0.25;
      });
      return Math.max(0, Math.min(1, s / keys));
    }
    case 'estimate': {
      const r = ratio(ans.value, step.answer);
      return r <= step.tol ? 1 : r <= step.tol * step.tol ? 0.5 : 0;
    }
    case 'order': {
      // Share of pairs in the right relative order.
      const seq = ans.seq || [];
      let good = 0;
      let all = 0;
      for (let a = 0; a < seq.length; a++)
        for (let b = a + 1; b < seq.length; b++) {
          all++;
          if (seq[a] < seq[b]) good++;
        }
      return all ? good / all : 1;
    }
    case 'flaw': {
      const flaws = step.items.filter((it) => it.kind === 'trap').length;
      let s = 0;
      for (const i of ans.picks || []) s += step.items[i].kind === 'trap' ? 1 : -0.5;
      return Math.max(0, Math.min(1, s / flaws));
    }
    default:
      return null;
  }
}

function verdict(s) {
  if (s === null) return null;
  if (s >= 0.85) return { cls: 'good', text: 'Right' };
  if (s >= 0.5) return { cls: 'mid', text: 'Partly' };
  return { cls: 'bad', text: 'Not quite' };
}

// What the learner did, in words, for Claude.
export function describe(step, ans) {
  if (!ans) return '';
  const it = (i) => step.items[i]?.text;
  switch (step.type) {
    case 'cold':
    case 'choice':
      return ans.pick != null ? `I chose: ${it(ans.pick)}` : '';
    case 'reasons':
      return ans.picks?.length ? `Statements I picked:\n${ans.picks.map((i) => `- ${it(i)}`).join('\n')}` : '';
    case 'estimate':
      return ans.value ? `My estimate: ${ans.value} ${step.unit || ''}` : '';
    case 'order':
      return ans.seq ? `My order:\n${ans.seq.map((i, k) => `${k + 1}. ${it(i)}`).join('\n')}` : '';
    case 'flaw':
      return ans.picks?.length ? `Lines I flagged:\n${ans.picks.map((i) => `- ${it(i)}`).join('\n')}` : '';
    default:
      return '';
  }
}

// A lesson's shape. Saved answers are by step number, so when a lesson is
// rewritten its half-finished sessions start over instead of misreading.
const signature = (lesson) => lesson.steps.map((s) => `${s.type[0]}${s.items?.length || 0}`).join('');

// ---- the frame: top bar, stage, feedback panel, footer --------------------

function frame(root, { progress, color, onExit, onBack }) {
  const stage = h('div', { class: 'stage' });
  const panel = h('section', { class: 'panel', hidden: true, 'aria-live': 'polite' });
  const foot = h('footer', { class: 'playfoot' });
  const bar = h(
    'header',
    { class: 'playbar' },
    h('button', { class: 'icon', 'aria-label': 'Close and save', onclick: onExit }, '✕'),
    h('div', { class: 'progress', style: `--c:${color}` }, h('i', { style: `width:${progress * 100}%` })),
    onBack
      ? h('button', { class: 'icon', 'aria-label': 'Previous step', onclick: onBack }, '‹')
      : h('span', { class: 'icon' }),
  );
  stage.append(panel);
  root.className = 'framed';
  root.replaceChildren(bar, stage, foot);
  autofit(stage);
  return { stage, panel, foot };
}

// The context a step renderer works with.
function context({ stage, panel, foot }, { step, ans, seed, save, next, color, tutor, onChecked }) {
  let tail = null;
  const ctx = {
    step,
    ans,
    seed,
    save,
    next,
    put(el) {
      stage.insertBefore(el, panel);
    },
    footer(label, enabled, onclick) {
      foot.replaceChildren(h('button', { class: 'primary wide', disabled: !enabled, onclick, style: `--c:${color}` }, label));
    },
    footer2(second, onSecond, label, onclick) {
      foot.replaceChildren(h('button', { class: 'ghost', onclick: onSecond }, second), h('button', { class: 'primary', onclick }, label));
    },
    // The panel: a verdict line, then a short explanation.
    feedback(v, html, hint) {
      if (v && v.text.length > 14) hint = null; // keep the header to one line
      panel.hidden = false;
      panel.className = `panel ${v ? v.cls : 'plain'}`;
      tail = h('div', { class: 'pbody prose', html });
      panel.replaceChildren(
        h(
          'div',
          { class: 'phead' },
          v ? h('b', {}, v.text) : null,
          hint ? h('small', {}, hint) : null,
          tutor ? h('button', { class: 'ask', onclick: tutor }, '✦ Ask Claude') : null,
        ),
        tail,
      );
    },
    explain(html) {
      if (tail) tail.innerHTML = html;
    },
    checked() {
      onChecked?.(score(step, ans));
    },
  };
  return ctx;
}

const para = (...parts) => parts.filter(Boolean).map((p) => `<p>${p}</p>`).join('');
const why = (it) => (it.why ? inline(it.why) : '');

// ---- the player -----------------------------------------------------------

export function play(root, lesson, { onExit, onNext, nextMeta }) {
  const rec = store.session(lesson.id);
  const sig = signature(lesson);
  if (rec.sig !== sig) {
    if (rec.sig && !rec.doneAt) {
      rec.step = 0;
      rec.answers = {};
    }
    if (rec.sig && rec.doneAt) rec.answers = {};
    rec.sig = sig;
  }
  if (!rec.startedAt) rec.startedAt = Date.now();
  store.save();
  let idx = Math.min(rec.step, lesson.steps.length);
  const color = track(lesson.track).color;
  const total = lesson.steps.length;

  function go(i) {
    idx = Math.max(0, Math.min(total, i));
    rec.step = Math.max(rec.step, idx);
    store.save();
    draw();
  }

  function draw() {
    const parts = frame(root, { progress: idx / total, color, onExit, onBack: idx > 0 ? () => go(idx - 1) : null });
    if (idx >= total) {
      recap(parts, lesson, { onExit, onNext, nextMeta, color });
      return;
    }
    const step = lesson.steps[idx];
    const ans = (rec.answers[idx] ||= {});
    const ctx = context(parts, {
      step,
      ans,
      seed: `${lesson.id}:${idx}`,
      save: () => store.save(),
      next: () => go(idx + 1),
      color,
      tutor: () => openTutor(lesson, step, describe(step, ans)),
    });
    ctx.put(
      h(
        'div',
        { class: 'kicker' },
        h('span', {}, step.title || LABEL[step.type]),
        h('span', {}, step.type === 'cold' || step.type === 'build' ? 'not graded' : `${idx + 1}/${total}`),
      ),
    );
    if (step.twist) ctx.put(h('div', { class: 'twist' }, h('b', {}, 'New constraint'), h('span', { html: inline(step.twist) })));
    RENDER[step.type](ctx, lesson);
  }

  draw();
}

// ---- review cards, run like a short session --------------------------------

export function runCards(root, cards, { practice, onExit }) {
  let n = 0;
  let right = 0;
  const draw = () => {
    const parts = frame(root, { progress: n / cards.length, color: 'var(--accent)', onExit });
    if (n >= cards.length) {
      store.studied();
      parts.stage.classList.add('center-stage');
      parts.stage.prepend(
        h(
          'div',
          { class: 'done' },
          h('div', { class: 'bigscore' }, h('b', {}, `${right}/${cards.length}`)),
          h('p', {}, practice ? 'Practice only: the schedule is unchanged.' : 'Missed cards return later today. The rest come back at longer intervals.'),
        ),
      );
      parts.foot.append(h('button', { class: 'primary wide', onclick: onExit }, 'Done'));
      return;
    }
    const { id, card, lesson } = cards[n];
    const ans = {};
    const ctx = context(parts, {
      step: card,
      ans,
      seed: id + (store.get().cards[id]?.right || 0),
      save: () => {},
      next: () => {
        n++;
        draw();
      },
      color: 'var(--accent)',
      onChecked: (s) => {
        if (s === 1) right++;
        if (!practice) store.grade(id, s === 1);
      },
    });
    ctx.put(h('div', { class: 'kicker' }, h('span', {}, pill(lesson.track), ' ', lesson.title), h('span', {}, `${n + 1}/${cards.length}`)));
    RENDER.choice(ctx, lesson, n + 1 < cards.length ? 'Next card' : 'Finish');
  };
  draw();
}

// ---- step renderers -------------------------------------------------------

// Option buttons that can be picked before checking and inspected after.
function optionList(ctx, { multi, onPick, onInspect }) {
  const { step, ans } = ctx;
  const list = h('div', { class: `options${multi ? ' multi' : ''}` });
  const buttons = [];
  for (const [it, k] of shuffled(step.items, ctx.seed)) {
    const b = h(
      'button',
      {
        class: 'option',
        'data-i': k,
        onclick: () => (ans.checked ? onInspect(k) : onPick(k)),
      },
      multi ? h('i', { class: 'box' }) : null,
      h('span', { class: 'ot', html: inline(it.text) }),
    );
    buttons.push(b);
    list.append(b);
  }
  return {
    list,
    buttons,
    each(fn) {
      buttons.forEach((b) => fn(b, Number(b.dataset.i), step.items[Number(b.dataset.i)]));
    },
    inspect(k) {
      buttons.forEach((b) => b.classList.toggle('inspect', Number(b.dataset.i) === k));
    },
  };
}

const RENDER = {
  brief(ctx, lesson) {
    ctx.ans.seen = true;
    ctx.put(h('h1', { class: 'title' }, lesson.title));
    ctx.put(mdEl(ctx.step.body));
    ctx.footer('Start', true, ctx.next);
  },

  read(ctx) {
    ctx.ans.seen = true;
    ctx.put(mdEl(ctx.step.body));
    ctx.footer('Continue', true, ctx.next);
  },

  // A coding exercise to do away from the phone, at a keyboard, without AI
  // help. Not graded; the recap counts the ones still to do.
  build(ctx) {
    const { step, ans } = ctx;
    ctx.put(h('div', { class: 'build' }, mdEl(step.body)));
    ctx.put(h('p', { class: 'hint low' }, ans.built ? 'Marked as built.' : 'Blank file, no autocomplete, no AI. Then come back and mark it.'));
    const mark = (built) => () => {
      ans.built = built;
      ans.seen = true;
      ctx.save();
      ctx.next();
    };
    ctx.footer2(ans.built ? 'Not yet' : 'Later', mark(false), 'Built it', mark(true));
  },

  cold(ctx) {
    const { step, ans } = ctx;
    ctx.put(mdEl(step.prompt, 'prose prompt'));
    const opts = optionList(ctx, {
      onPick(k) {
        ans.pick = k;
        ctx.save();
        opts.each((b, i) => b.classList.toggle('picked', i === k));
        ctx.footer('Commit', true, commit);
      },
      onInspect() {},
    });
    opts.each((b, i) => b.classList.toggle('picked', i === ans.pick));
    ctx.put(opts.list);
    ctx.put(h('p', { class: 'hint low' }, 'Your first instinct. It comes back at the end.'));
    const commit = () => {
      ans.checked = true;
      ctx.save();
      ctx.next();
    };
    ctx.footer('Commit', ans.pick != null, commit);
  },

  choice(ctx, lesson, nextLabel = 'Continue') {
    const { step, ans } = ctx;
    ctx.put(mdEl(step.prompt, 'prose prompt'));
    const key = step.items.find((it) => it.kind === 'key');
    const TAG = { key: 'Best', fine: 'Defensible', wrong: 'No' };
    const opts = optionList(ctx, {
      onPick(k) {
        ans.pick = k;
        ctx.save();
        opts.each((b, i) => b.classList.toggle('picked', i === k));
        ctx.footer('Check', true, check);
      },
      onInspect(k) {
        opts.inspect(k);
        const it = step.items[k];
        ctx.explain(para(`<b>${TAG[it.kind]}.</b> ${why(it)}`));
      },
    });
    ctx.put(opts.list);
    const reveal = () => {
      opts.each((b, i, it) => {
        b.classList.add(it.kind === 'key' ? 'right' : it.kind === 'fine' ? 'fine' : 'wrong');
        b.classList.toggle('picked', i === ans.pick);
      });
      const picked = step.items[ans.pick];
      const html =
        picked === key
          ? para(why(key), step.after && md(step.after).replace(/^<p>|<\/p>$/g, ''))
          : para(why(picked), key.why ? `<b>Best:</b> ${why(key)}` : '');
      ctx.feedback(verdict(score(step, ans)), html, 'tap an option for its reason');
      ctx.footer(nextLabel, true, ctx.next);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      ctx.checked();
      reveal();
    };
    opts.each((b, i) => b.classList.toggle('picked', i === ans.pick));
    if (ans.checked) reveal();
    else ctx.footer('Check', ans.pick != null, check);
  },

  reasons(ctx) {
    const { step, ans } = ctx;
    ctx.put(mdEl(step.prompt, 'prose prompt'));
    const picks = new Set(ans.picks || []);
    const TAG = { key: 'Belongs', fine: 'True, optional', trap: 'Trap', wrong: 'Wrong', off: 'Beside the point' };
    const opts = optionList(ctx, {
      multi: true,
      onPick(k) {
        if (picks.has(k)) picks.delete(k);
        else picks.add(k);
        ans.picks = [...picks];
        ctx.save();
        opts.each((b, i) => b.classList.toggle('picked', picks.has(i)));
        ctx.footer(picks.size ? `Check ${picks.size}` : 'Pick at least one', picks.size > 0, check);
      },
      onInspect(k) {
        opts.inspect(k);
        const it = step.items[k];
        ctx.explain(para(`<b>${TAG[it.kind]}.</b> ${why(it)}`));
      },
    });
    opts.each((b, i) => b.classList.toggle('picked', picks.has(i)));
    ctx.put(opts.list);
    const reveal = () => {
      let missed = 0;
      let traps = 0;
      opts.each((b, i, it) => {
        const picked = picks.has(i);
        if (it.kind === 'key' && !picked) missed++;
        if ((it.kind === 'trap' || it.kind === 'wrong') && picked) traps++;
        const good = it.kind === 'key' ? picked : it.kind === 'fine' ? true : !picked;
        b.classList.add(good ? 'right' : 'wrong', `k-${it.kind}`);
        b.append(h('em', { class: 'tag' }, { key: '✓', fine: 'optional', off: 'off-topic', trap: 'trap', wrong: 'wrong' }[it.kind]));
      });
      const s = score(step, ans);
      const v = verdict(s);
      const counts = [missed ? `${missed} missed` : '', traps ? `${traps} trap${traps > 1 ? 's' : ''} picked` : ''].filter(Boolean).join(' · ');
      ctx.feedback(
        { ...v, text: `${v.text}${counts ? ` · ${counts}` : ''}` },
        step.after ? md(step.after) : para('Tap any statement for its reason.'),
        'tap one for its reason',
      );
      ctx.footer('Continue', true, ctx.next);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      ctx.checked();
      reveal();
    };
    if (ans.checked) reveal();
    else ctx.footer(picks.size ? `Check ${picks.size}` : 'Pick at least one', picks.size > 0, check);
  },

  estimate(ctx) {
    const { step, ans } = ctx;
    ctx.put(mdEl(step.prompt, 'prose prompt'));
    const input = h('input', {
      type: 'number',
      inputmode: 'decimal',
      step: 'any',
      min: '0',
      placeholder: '?',
      'aria-label': `Your estimate${step.unit ? `, in ${step.unit}` : ''}`,
      oninput: (e) => {
        ans.value = Number(e.target.value);
        ctx.save();
        ctx.footer('Check', ans.value > 0, check);
      },
      onkeydown: (e) => {
        if (e.key === 'Enter' && ans.value > 0 && !ans.checked) check();
      },
    });
    if (ans.value) input.value = ans.value;
    const scale = h('div', { class: 'scale', hidden: true });
    ctx.put(h('div', { class: 'estimate' }, input, step.unit ? h('span', { class: 'unit' }, step.unit) : null));
    ctx.put(scale);
    const fmt = (n) => (n >= 1000 ? Math.round(n).toLocaleString('en') : Number(n.toPrecision(3)).toLocaleString('en'));
    const reveal = () => {
      input.disabled = true;
      input.blur();
      const r = ratio(ans.value, step.answer);
      const off = r < 1.05 ? 'spot on' : `${r < 10 ? r.toFixed(1) : Math.round(r)}× ${ans.value > step.answer ? 'high' : 'low'}`;
      // A log scale from a tenth to ten times the reference, with the
      // "right" band (within tol) and "close" band (within tol²) shaded.
      const at = (x) => Math.max(0, Math.min(100, 50 + (Math.log10(x / step.answer) / 1) * 50));
      const band = (t) => `left:${at(step.answer / t)}%;right:${100 - at(step.answer * t)}%`;
      scale.hidden = false;
      scale.replaceChildren(
        h('i', { class: 'close', style: band(step.tol * step.tol) }),
        h('i', { class: 'near', style: band(step.tol) }),
        h('b', { class: 'ref', style: `left:50%` }),
        h('b', { class: 'you', style: `left:${at(ans.value)}%` }),
        h('span', { style: 'left:0' }, '÷10'),
        h('span', { style: 'left:50%' }, fmt(step.answer)),
        h('span', { style: 'left:100%' }, '×10'),
      );
      const v = verdict(score(step, ans));
      ctx.feedback({ ...v, text: `${v.text} · ${off}` }, md(step.after || ''));
      ctx.footer('Continue', true, ctx.next);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      ctx.checked();
      reveal();
    };
    if (ans.checked) reveal();
    else {
      ctx.footer('Check', ans.value > 0, check);
    }
  },

  // Tap the items in order; each gets its number. Tap again to take it back.
  order(ctx) {
    const { step, ans } = ctx;
    ctx.put(mdEl(step.prompt, 'prose prompt'));
    ans.seq ||= [];
    const opts = optionList(ctx, {
      onPick(k) {
        const at = ans.seq.indexOf(k);
        if (at >= 0) ans.seq.splice(at, 1);
        else ans.seq.push(k);
        ctx.save();
        mark();
        const done = ans.seq.length === step.items.length;
        ctx.footer(done ? 'Check' : `${step.items.length - ans.seq.length} to place`, done, check);
      },
      onInspect(k) {
        opts.inspect(k);
        const it = step.items[k];
        ctx.explain(para(`<b>${it.pos}.</b> ${why(it) || inline(it.text)}`));
      },
    });
    opts.list.classList.add('ordered');
    const mark = () =>
      opts.each((b, i) => {
        const n = ans.seq.indexOf(i);
        b.classList.toggle('picked', n >= 0);
        let badge = b.querySelector('.n');
        if (!badge) {
          badge = h('i', { class: 'n' });
          b.prepend(badge);
        }
        badge.textContent = n >= 0 ? n + 1 : '';
      });
    mark();
    ctx.put(opts.list);
    const reveal = () => {
      mark();
      opts.each((b, i, it) => {
        const n = ans.seq.indexOf(i) + 1;
        b.classList.add(n === it.pos ? 'right' : 'wrong');
        if (n !== it.pos) b.append(h('em', { class: 'tag' }, `→ ${it.pos}`));
      });
      ctx.feedback(verdict(score(step, ans)), step.after ? md(step.after) : para('Tap an item for why it goes there.'), 'tap an item for why');
      ctx.footer('Continue', true, ctx.next);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      ctx.checked();
      reveal();
    };
    if (ans.checked) reveal();
    else {
      const done = ans.seq.length === step.items.length;
      ctx.footer(done ? 'Check' : 'Tap them in order', done, check);
    }
  },

  flaw(ctx) {
    const { step, ans } = ctx;
    if (step.prompt) ctx.put(mdEl(step.prompt, 'prose prompt'));
    const picks = new Set(ans.picks || []);
    const n = step.items.filter((it) => it.kind === 'trap').length;
    const lines = h('div', { class: `lines${step.lang ? ' code' : ''}` });
    const buttons = step.items.map((it, k) => {
      const b = h(
        'button',
        {
          class: `line${picks.has(k) ? ' picked' : ''}`,
          'data-i': k,
          onclick: () => {
            if (ans.checked) {
              if (it.kind === 'trap') {
                buttons.forEach((x) => x.classList.toggle('inspect', x === b));
                ctx.explain(para(`<b>Line ${k + 1}.</b> ${why(it)}`));
              }
              return;
            }
            if (picks.has(k)) picks.delete(k);
            else picks.add(k);
            ans.picks = [...picks];
            ctx.save();
            b.classList.toggle('picked');
            ctx.footer(picks.size ? 'Check' : `Tap ${n > 1 ? `the ${n} bad lines` : 'the bad line'}`, picks.size > 0, check);
          },
        },
        step.lang ? h('i', { class: 'ln' }, k + 1) : null,
        step.lang ? h('code', {}, it.text || ' ') : h('span', { html: inline(it.text) }),
      );
      lines.append(b);
      return b;
    });
    ctx.put(lines);
    const reveal = () => {
      buttons.forEach((b, k) => {
        const it = step.items[k];
        if (it.kind === 'trap') b.classList.add(picks.has(k) ? 'right' : 'missed');
        else if (picks.has(k)) b.classList.add('wrong');
      });
      const flaws = step.items.map((it, k) => [it, k]).filter(([it]) => it.kind === 'trap');
      const html =
        flaws.length === 1
          ? para(why(flaws[0][0]), step.after ? inline(step.after) : '')
          : para(...flaws.map(([it, k]) => `<b>Line ${k + 1}.</b> ${why(it)}`));
      ctx.feedback(verdict(score(step, ans)), html, flaws.length > 1 ? 'tap a flagged line' : null);
      ctx.footer('Continue', true, ctx.next);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      ctx.checked();
      reveal();
    };
    if (ans.checked) reveal();
    else ctx.footer(picks.size ? 'Check' : `Tap ${n > 1 ? `the ${n} bad lines` : 'the bad line'}`, picks.size > 0, check);
  },
};

// ---- the end of a session -------------------------------------------------

function recap({ stage, foot }, lesson, { onExit, onNext, nextMeta }) {
  const rec = store.session(lesson.id);
  const scores = lesson.steps.map((s, i) => score(s, rec.answers[i])).filter((s) => s !== null);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
  if (!rec.doneAt) {
    rec.doneAt = Date.now();
    rec.score = avg;
    store.addCards(lesson.cards.map((_, k) => `${lesson.id}#${k}`));
    store.studied();
    toast('Session saved');
  }
  const put = (el) => stage.insertBefore(el, stage.lastChild);
  put(h('div', { class: 'kicker' }, h('span', {}, 'Session done'), pill(lesson.track)));
  put(h('h1', { class: 'title' }, lesson.title));
  if (avg !== null) put(h('div', { class: 'bigscore' }, h('b', {}, `${Math.round(avg * 100)}%`), h('span', {}, 'on graded steps')));
  put(
    h(
      'div',
      { class: 'dots' },
      lesson.steps.map((s, i) => {
        const v = verdict(score(s, rec.answers[i]));
        return h('i', { class: v ? v.cls : 'none', title: `${i + 1}. ${s.title || LABEL[s.type]}` });
      }),
    ),
  );
  // The gut call, looked at again.
  lesson.steps.forEach((s, i) => {
    if (s.type !== 'cold') return;
    const a = rec.answers[i] || {};
    put(
      h(
        'section',
        { class: 'card revisit' },
        h('div', { class: 'lbl' }, 'Your gut call'),
        a.pick != null ? h('p', { class: 'mine', html: inline(s.items[a.pick].text) }) : null,
        s.after ? mdEl(s.after) : null,
      ),
    );
  });
  const toBuild = lesson.steps.filter((s, i) => s.type === 'build' && !rec.answers[i]?.built).length;
  const gains = [
    lesson.decisions.length ? `+${lesson.decisions.length} in your Book` : '',
    toBuild ? `${toBuild} keyboard exercise${toBuild > 1 ? 's' : ''} to do` : '',
    lesson.cards.length ? `${lesson.cards.length} review cards from tomorrow` : '',
  ].filter(Boolean);
  if (gains.length) put(h('p', { class: 'gains' }, gains.join(' · ')));
  if (lesson.deeper) put(h('div', { class: 'deeper' }, h('div', { class: 'lbl' }, 'Read more'), mdEl(lesson.deeper)));
  foot.classList.add('two');
  foot.append(
    h('button', { class: 'ghost', onclick: onExit }, 'Done'),
    nextMeta ? h('button', { class: 'primary', onclick: onNext, title: nextMeta.title }, 'Next ▸') : null,
  );
}

export function decisionEl(d, extra) {
  return h(
    'div',
    { class: 'decision' },
    h('p', { class: 'dline' }, h('span', { class: 'lbl' }, 'Choose'), h('b', { html: inline(d.choose) })),
    h('p', { class: 'dline over' }, h('span', { class: 'lbl' }, 'over'), h('span', { html: inline(d.over) })),
    h('p', { class: 'dline' }, h('span', { class: 'lbl' }, 'When'), h('span', { html: inline(d.when) })),
    h('p', { class: 'dline' }, h('span', { class: 'lbl' }, 'Because'), h('span', { html: inline(d.because) })),
    extra || null,
  );
}
