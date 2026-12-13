// The session player: one step at a time, saved after every answer, so a long
// session can be left and picked up again at the same place.

import { h, mdEl, shuffled, pill, toast, track } from './ui.js';
import { inline, md } from './md.js';
import * as store from './store.js';
import { openTutor } from './tutorsheet.js';

const LABEL = {
  brief: 'The brief',
  read: 'Read',
  cold: 'Cold take',
  choice: 'Decide',
  reasons: 'Pick the reasons',
  estimate: 'Estimate',
  order: 'Put in order',
  flaw: 'Spot the flaw',
};

// ---- scoring --------------------------------------------------------------

export function score(step, ans) {
  if (!ans || !ans.checked) return null;
  switch (step.type) {
    case 'choice': {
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
      const seq = ans.seq;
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
      for (const i of ans.picks) s += step.items[i].kind === 'trap' ? 1 : -0.5;
      return Math.max(0, Math.min(1, s / flaws));
    }
    default:
      return null;
  }
}

// The verdict goes above what was answered, and the page scrolls to it.
function showVerdict(anchor, el) {
  anchor.before(el);
  requestAnimationFrame(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }));
}

const ratio = (a, b) => (a > 0 && b > 0 ? Math.max(a / b, b / a) : Infinity);

function verdict(s) {
  if (s === null) return null;
  if (s >= 0.85) return { cls: 'good', text: 'Strong' };
  if (s >= 0.5) return { cls: 'mid', text: 'Partly there' };
  return { cls: 'bad', text: 'Worth another look' };
}

// What the learner did, in words, for Claude.
export function describe(step, ans) {
  if (!ans) return '';
  const it = (i) => step.items[i]?.text;
  switch (step.type) {
    case 'cold':
      return [ans.pick != null ? `I picked: ${it(ans.pick)}` : '', ans.text ? `My reasoning: ${ans.text}` : ''].filter(Boolean).join('\n');
    case 'choice':
      return ans.pick != null ? `I chose: ${it(ans.pick)}` : '';
    case 'reasons':
      return [
        ans.text ? `My own take before seeing the options: ${ans.text}` : '',
        ans.picks?.length ? `Reasons I picked:\n${ans.picks.map((i) => `- ${it(i)}`).join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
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

// ---- the player -----------------------------------------------------------

export function play(root, lesson, { onExit, onNext, nextMeta }) {
  const rec = store.session(lesson.id);
  if (!rec.startedAt) {
    rec.startedAt = Date.now();
    store.save();
  }
  let idx = Math.min(rec.step, lesson.steps.length);
  const color = track(lesson.track).color;

  function go(i) {
    idx = Math.max(0, Math.min(lesson.steps.length, i));
    rec.step = Math.max(rec.step, idx);
    store.save();
    draw();
    root.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
  }

  function draw() {
    root.replaceChildren();
    const total = lesson.steps.length;
    const bar = h(
      'header',
      { class: 'playbar' },
      h('button', { class: 'icon', 'aria-label': 'Close and save', onclick: onExit }, '✕'),
      h('div', { class: 'progress', style: `--c:${color}` }, h('i', { style: `width:${(idx / total) * 100}%` })),
      h(
        'button',
        { class: 'icon', 'aria-label': 'Previous step', disabled: idx === 0, onclick: () => go(idx - 1) },
        '‹',
      ),
    );
    root.append(bar);
    if (idx >= total) {
      root.append(recap(lesson, { onExit, onNext, nextMeta }));
      return;
    }
    const step = lesson.steps[idx];
    const ans = (rec.answers[idx] ||= {});
    const foot = h('footer', { class: 'playfoot' });
    const body = h('main', { class: `step step-${step.type}` });
    const ctx = {
      lesson,
      step,
      i: idx,
      ans,
      save: () => store.save(),
      next: () => go(idx + 1),
      footer(label, enabled, onclick, extra) {
        foot.replaceChildren(
          extra || h('span'),
          h('button', { class: 'primary', disabled: !enabled, onclick, style: `--c:${color}` }, label),
        );
      },
      tutorButton() {
        return h(
          'button',
          { class: 'ghost tutor', onclick: () => openTutor(lesson, step, describe(step, ans)) },
          '✦ Talk it through',
        );
      },
    };
    body.append(
      h(
        'div',
        { class: 'kicker' },
        h('span', {}, `${idx + 1} / ${total}`),
        h('span', {}, step.title || LABEL[step.type]),
      ),
    );
    if (step.twist) body.append(h('div', { class: 'twist' }, h('b', {}, 'Twist  '), h('span', { html: inline(step.twist) })));
    body.append(RENDER[step.type](ctx));
    root.append(body, foot);
  }

  draw();
}

// ---- step renderers -------------------------------------------------------

const RENDER = {
  brief(ctx) {
    ctx.ans.seen = true;
    ctx.footer('Start', true, ctx.next);
    return h('div', {}, h('h1', { class: 'title' }, ctx.lesson.title), mdEl(ctx.step.body));
  },

  read(ctx) {
    ctx.ans.seen = true;
    ctx.footer('Continue', true, ctx.next);
    return mdEl(ctx.step.body);
  },

  cold(ctx) {
    const { step, ans } = ctx;
    const wrap = h('div');
    wrap.append(mdEl(step.prompt));
    const update = () => ctx.footer('Commit', ans.pick != null || (ans.text || '').trim().length > 3, commit);
    const commit = () => {
      ans.checked = true;
      ctx.save();
      ctx.next();
    };
    if (step.items.length) {
      const list = h('div', { class: 'options' });
      step.items.forEach((it, i) => {
        const b = h(
          'button',
          {
            class: `option${ans.pick === i ? ' picked' : ''}`,
            onclick: () => {
              ans.pick = i;
              ctx.save();
              list.querySelectorAll('.option').forEach((o) => o.classList.remove('picked'));
              b.classList.add('picked');
              update();
            },
          },
          h('span', { html: inline(it.text) }),
        );
        list.append(b);
      });
      wrap.append(list);
    }
    const ta = h('textarea', {
      placeholder: 'Your gut reasoning, in a line or two (optional)',
      rows: 3,
      oninput: (e) => {
        ans.text = e.target.value;
        ctx.save();
        update();
      },
    });
    ta.value = ans.text || '';
    wrap.append(h('label', { class: 'note' }, ta));
    wrap.append(h('p', { class: 'hint' }, 'No right or wrong yet. You will see this again at the end.'));
    update();
    return wrap;
  },

  choice(ctx) {
    const { step, ans, lesson, i } = ctx;
    const wrap = h('div');
    wrap.append(mdEl(step.prompt));
    const list = h('div', { class: 'options' });
    const order = shuffled(step.items, `${lesson.id}:${i}`);
    const reveal = () => {
      list.querySelectorAll('.option').forEach((b) => {
        const k = Number(b.dataset.i);
        const it = step.items[k];
        b.disabled = true;
        b.classList.add(it.kind === 'key' ? 'right' : it.kind === 'fine' ? 'fine' : 'wrong');
        if (k === ans.pick) b.classList.add('picked');
        if (it.why && (k === ans.pick || it.kind === 'key' || it.kind === 'fine'))
          b.append(h('div', { class: 'why', html: inline(it.why) }));
      });
      // Reasons for the options not picked, folded away.
      const rest = step.items.map((it, k) => [it, k]).filter(([it, k]) => k !== ans.pick && it.kind === 'wrong' && it.why);
      if (rest.length)
        wrap.append(
          h(
            'details',
            { class: 'others' },
            h('summary', {}, 'Why not the others'),
            ...rest.map(([it]) => h('p', {}, h('b', { html: inline(it.text) }), ' ', h('span', { html: inline(it.why) }))),
          ),
        );
      const v = verdict(score(step, ans));
      showVerdict(list, h('div', { class: `verdict ${v.cls}` }, v.text));
      if (step.after) wrap.append(mdEl(step.after, 'prose after'));
      ctx.footer('Continue', true, ctx.next, ctx.tutorButton());
    };
    for (const [it, k] of order) {
      list.append(
        h(
          'button',
          {
            class: `option${ans.pick === k ? ' picked' : ''}`,
            'data-i': k,
            onclick: (e) => {
              if (ans.checked) return;
              ans.pick = k;
              ctx.save();
              list.querySelectorAll('.option').forEach((o) => o.classList.remove('picked'));
              e.currentTarget.classList.add('picked');
              ctx.footer('Check', true, check);
            },
          },
          h('span', { html: inline(it.text) }),
        ),
      );
    }
    const check = () => {
      ans.checked = true;
      ctx.save();
      reveal();
    };
    wrap.append(list);
    if (ans.checked) reveal();
    else ctx.footer('Check', ans.pick != null, check);
    return wrap;
  },

  reasons(ctx) {
    const { step, ans, lesson, i } = ctx;
    const wrap = h('div');
    wrap.append(mdEl(step.prompt));
    const think = () => {
      const ta = h('textarea', {
        rows: 5,
        placeholder: 'Think first: jot your own answer in a few words. Recall beats recognition. (optional)',
        oninput: (e) => {
          ans.text = e.target.value;
          ctx.save();
        },
      });
      ta.value = ans.text || '';
      wrap.append(h('label', { class: 'note' }, ta));
      ctx.footer('Show the reasons', true, () => {
        ans.phase = 'pick';
        ans.picks ||= [];
        ctx.save();
        wrap.querySelector('.note')?.remove();
        pick();
      });
    };
    const pick = () => {
      if (ans.text) wrap.append(h('div', { class: 'mine' }, h('b', {}, 'Your take: '), ans.text));
      wrap.append(
        h(
          'p',
          { class: 'hint' },
          'Pick every statement that belongs in a strong answer. Some are traps: plausible, but wrong here. Some are true but beside the point.',
        ),
      );
      const list = h('div', { class: 'options multi' });
      const picks = new Set(ans.picks || []);
      for (const [it, k] of shuffled(step.items, `${lesson.id}:${i}`)) {
        list.append(
          h(
            'button',
            {
              class: `option check${picks.has(k) ? ' picked' : ''}`,
              'data-i': k,
              onclick: (e) => {
                if (ans.checked) return;
                if (picks.has(k)) picks.delete(k);
                else picks.add(k);
                ans.picks = [...picks];
                ctx.save();
                e.currentTarget.classList.toggle('picked');
                ctx.footer(`Check (${picks.size})`, picks.size > 0, check);
              },
            },
            h('i', { class: 'box' }),
            h('span', { html: inline(it.text) }),
          ),
        );
      }
      wrap.append(list);
      const check = () => {
        ans.checked = true;
        ctx.save();
        reveal(list);
      };
      if (ans.checked) reveal(list);
      else ctx.footer(`Check (${picks.size})`, picks.size > 0, check);
    };
    const TAG = { key: 'Belongs', fine: 'True, optional', trap: 'Trap', wrong: 'Wrong', off: 'Beside the point' };
    const reveal = (list) => {
      const picks = new Set(ans.picks);
      let missed = 0;
      list.querySelectorAll('.option').forEach((b) => {
        const k = Number(b.dataset.i);
        const it = step.items[k];
        const picked = picks.has(k);
        b.disabled = true;
        const good = it.kind === 'key' ? picked : it.kind === 'fine' ? true : !picked;
        if (it.kind === 'key' && !picked) missed++;
        b.classList.add(good ? 'right' : 'wrong', `k-${it.kind}`);
        b.append(
          h(
            'div',
            { class: 'why' },
            h('b', {}, (it.kind === 'key' && !picked ? 'Missed · ' : '') + TAG[it.kind] + (it.why ? ' — ' : '')),
            h('span', { html: inline(it.why || '') }),
          ),
        );
      });
      const s = score(step, ans);
      const v = verdict(s);
      showVerdict(
        list,
        h(
          'div',
          { class: `verdict ${v.cls}` },
          `${v.text} · ${Math.round(s * 100)}%`,
          missed ? h('small', {}, ` · ${missed} key point${missed > 1 ? 's' : ''} missed`) : null,
        ),
      );
      if (step.after) wrap.append(h('h3', { class: 'ref' }, 'A strong answer'), mdEl(step.after, 'prose after'));
      ctx.footer('Continue', true, ctx.next, ctx.tutorButton());
    };
    if (ans.phase === 'pick' || ans.checked) pick();
    else think();
    return wrap;
  },

  estimate(ctx) {
    const { step, ans } = ctx;
    const wrap = h('div');
    wrap.append(mdEl(step.prompt));
    const input = h('input', {
      type: 'number',
      inputmode: 'decimal',
      step: 'any',
      min: '0',
      placeholder: 'your estimate',
      oninput: (e) => {
        ans.value = Number(e.target.value);
        ctx.save();
        ctx.footer('Check', ans.value > 0, check);
      },
    });
    if (ans.value) input.value = ans.value;
    wrap.append(h('div', { class: 'estimate' }, input, step.unit ? h('span', { class: 'unit' }, step.unit) : null));
    wrap.append(h('p', { class: 'hint' }, 'Round numbers are fine. Being within the right factor is the skill.'));
    const fmt = (n) => (n >= 100 ? Math.round(n).toLocaleString('en') : Number(n.toPrecision(3)).toLocaleString('en'));
    const reveal = () => {
      input.disabled = true;
      const r = ratio(ans.value, step.answer);
      const v = verdict(score(step, ans));
      const off = r === 1 ? 'exactly' : `${r < 10 ? r.toFixed(1) : Math.round(r)}× ${ans.value > step.answer ? 'high' : 'low'}`;
      wrap.append(
        h(
          'div',
          { class: `verdict ${v.cls}` },
          `${v.text} · reference ≈ ${fmt(step.answer)} ${step.unit || ''} · you were ${off}`,
        ),
      );
      if (step.after) wrap.append(mdEl(step.after, 'prose after'));
      ctx.footer('Continue', true, ctx.next, ctx.tutorButton());
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      reveal();
    };
    if (ans.checked) reveal();
    else ctx.footer('Check', ans.value > 0, check);
    return wrap;
  },

  order(ctx) {
    const { step, ans, lesson, i } = ctx;
    const wrap = h('div');
    wrap.append(mdEl(step.prompt));
    ans.seq ||= [];
    const placed = h('ol', { class: 'placed' });
    const pool = h('div', { class: 'options' });
    const pos = (k) => step.items[k].pos;
    const draw = () => {
      placed.replaceChildren(
        ...ans.seq.map((k, n) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                class: 'option slot',
                disabled: ans.checked,
                onclick: () => {
                  ans.seq.splice(n, 1);
                  ctx.save();
                  draw();
                },
              },
              h('span', { class: 'n' }, n + 1),
              h('span', { html: inline(step.items[k].text) }),
            ),
          ),
        ),
      );
      if (!ans.seq.length) placed.append(h('li', { class: 'empty' }, 'Tap the items below in order.'));
      pool.replaceChildren();
      for (const [it, k] of shuffled(step.items, `${lesson.id}:${i}`)) {
        if (ans.seq.includes(k)) continue;
        pool.append(
          h(
            'button',
            {
              class: 'option',
              onclick: () => {
                ans.seq.push(k);
                ctx.save();
                draw();
              },
            },
            h('span', { html: inline(it.text) }),
          ),
        );
      }
      if (!ans.checked) ctx.footer('Check', ans.seq.length === step.items.length, check);
    };
    const check = () => {
      ans.checked = true;
      ctx.save();
      reveal();
    };
    const reveal = () => {
      draw();
      placed.querySelectorAll('.slot').forEach((b, n) => {
        b.classList.add(pos(ans.seq[n]) === n + 1 ? 'right' : 'wrong');
      });
      const v = verdict(score(step, ans));
      showVerdict(placed, h('div', { class: `verdict ${v.cls}` }, v.text));
      wrap.append(
        h('h3', { class: 'ref' }, 'The order, and why'),
        h(
          'ol',
          { class: 'answer-list' },
          step.items.map((it) =>
            h('li', {}, h('b', { html: inline(it.text) }), it.why ? h('div', { class: 'why', html: inline(it.why) }) : null),
          ),
        ),
      );
      if (step.after) wrap.append(mdEl(step.after, 'prose after'));
      ctx.footer('Continue', true, ctx.next, ctx.tutorButton());
    };
    wrap.append(placed, pool);
    if (ans.checked) reveal();
    else draw();
    return wrap;
  },

  flaw(ctx) {
    const { step, ans } = ctx;
    const wrap = h('div');
    if (step.prompt) wrap.append(mdEl(step.prompt));
    const picks = new Set(ans.picks || []);
    const n = step.items.filter((it) => it.kind === 'trap').length;
    wrap.append(h('p', { class: 'hint' }, `Tap the line${n > 1 ? 's' : ''} with the problem. There ${n > 1 ? `are ${n}` : 'is one'}.`));
    const lines = h('div', { class: `lines${step.lang ? ' code' : ''}` });
    step.items.forEach((it, k) => {
      lines.append(
        h(
          'button',
          {
            class: `line${picks.has(k) ? ' picked' : ''}`,
            'data-i': k,
            onclick: (e) => {
              if (ans.checked) return;
              if (picks.has(k)) picks.delete(k);
              else picks.add(k);
              ans.picks = [...picks];
              ctx.save();
              e.currentTarget.classList.toggle('picked');
              ctx.footer('Check', picks.size > 0, check);
            },
          },
          step.lang ? h('code', {}, it.text || ' ') : h('span', { html: inline(it.text) }),
        ),
      );
    });
    wrap.append(lines);
    const check = () => {
      ans.checked = true;
      ctx.save();
      reveal();
    };
    const reveal = () => {
      lines.querySelectorAll('.line').forEach((b) => {
        const k = Number(b.dataset.i);
        const it = step.items[k];
        b.disabled = true;
        if (it.kind === 'trap') b.classList.add(picks.has(k) ? 'right' : 'missed');
        else if (picks.has(k)) b.classList.add('wrong');
      });
      const v = verdict(score(step, ans));
      showVerdict(lines, h('div', { class: `verdict ${v.cls}` }, v.text));
      const flaws = step.items.filter((it) => it.kind === 'trap');
      wrap.append(
        h(
          'ul',
          { class: 'answer-list' },
          flaws.map((it) =>
            h('li', {}, h('code', {}, it.text.trim()), it.why ? h('div', { class: 'why', html: inline(it.why) }) : null),
          ),
        ),
      );
      if (step.after) wrap.append(mdEl(step.after, 'prose after'));
      ctx.footer('Continue', true, ctx.next, ctx.tutorButton());
    };
    if (ans.checked) reveal();
    else ctx.footer('Check', picks.size > 0, check);
    return wrap;
  },
};

// ---- the end of a session -------------------------------------------------

function recap(lesson, { onExit, onNext, nextMeta }) {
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
  const wrap = h('main', { class: 'step recap' });
  wrap.append(h('div', { class: 'kicker' }, h('span', {}, 'Done'), pill(lesson.track)));
  wrap.append(h('h1', { class: 'title' }, lesson.title));
  if (avg !== null) wrap.append(h('div', { class: 'bigscore' }, h('b', {}, `${Math.round(avg * 100)}%`), h('span', {}, ' across the graded steps')));
  wrap.append(
    h(
      'div',
      { class: 'dots' },
      lesson.steps.map((s, i) => {
        const sc = score(s, rec.answers[i]);
        const v = verdict(sc);
        return h('i', { class: v ? v.cls : 'none', title: `${i + 1}. ${s.title || LABEL[s.type]}` });
      }),
    ),
  );

  // The cold take, looked at again.
  lesson.steps.forEach((s, i) => {
    if (s.type !== 'cold') return;
    const a = rec.answers[i] || {};
    wrap.append(
      h(
        'section',
        { class: 'card revisit' },
        h('h3', {}, 'Your cold take, revisited'),
        a.pick != null ? h('p', { class: 'mine' }, h('b', {}, 'You said: '), h('span', { html: inline(s.items[a.pick].text) })) : null,
        a.text ? h('p', { class: 'mine' }, `“${a.text}”`) : null,
        s.after ? mdEl(s.after) : null,
      ),
    );
  });

  if (lesson.decisions.length)
    wrap.append(
      h(
        'section',
        { class: 'card' },
        h('h3', {}, `Added to your Decision Book (${lesson.decisions.length})`),
        lesson.decisions.map((d) => decisionEl(d)),
      ),
    );
  if (lesson.cards.length)
    wrap.append(
      h(
        'p',
        { class: 'hint center' },
        `${lesson.cards.length} review cards will come back tomorrow, then at growing intervals.`,
      ),
    );
  if (lesson.deeper) wrap.append(h('section', { class: 'card deeper' }, h('h3', {}, 'Go deeper'), mdEl(lesson.deeper)));

  const foot = h(
    'footer',
    { class: 'playfoot' },
    h('button', { class: 'ghost', onclick: onExit }, 'Back to Today'),
    nextMeta ? h('button', { class: 'primary', onclick: onNext, title: nextMeta.title }, 'Next session ▸') : h('span'),
  );
  return h('div', {}, wrap, foot);
}

export function decisionEl(d, extra) {
  return h(
    'div',
    { class: 'decision' },
    h(
      'div',
      { class: 'dline' },
      h('span', { class: 'lbl' }, 'Choose'),
      h('b', { html: inline(d.choose) }),
      h('span', { class: 'lbl' }, 'over'),
      h('span', { html: inline(d.over) }),
    ),
    h('p', {}, h('span', { class: 'lbl' }, 'When '), h('span', { html: inline(d.when) })),
    h('p', {}, h('span', { class: 'lbl' }, 'Because '), h('span', { html: inline(d.because) })),
    extra || null,
  );
}

export { md };
