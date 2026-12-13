// Why Not That: the shell, the router and the views around the player.

import { h, mdEl, pill, loadCurriculum, loadLesson, ready, track, toast, download, shuffled } from './ui.js';
import { inline } from './md.js';
import * as store from './store.js';
import { play, decisionEl } from './player.js';
import { drawLogo } from './logo.js';
import { MODEL } from './tutor.js';

const app = document.getElementById('app');
let C = null;

// ---- inside the tape library ----------------------------------------------

const inLibrary = window.parent !== window && window.name === 'mnbglibrary';
if (inLibrary) {
  document.documentElement.classList.add('in-library');
  try {
    window.parent.postMessage({ type: 'mnbglibrary:hello', exit: true }, location.origin);
  } catch {
    /* not reachable */
  }
}
function ejectToLibrary() {
  try {
    window.parent.mnbglibrary.eject();
  } catch {
    window.parent.postMessage({ type: 'mnbglibrary:eject' }, location.origin);
  }
}

// ---- appearance -----------------------------------------------------------

function applySettings() {
  const s = store.settings();
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.dataset.size = s.size;
  document.querySelector('meta[name=theme-color]').content = s.theme === 'light' ? '#f4f2ee' : '#0e0f11';
}

// ---- routing --------------------------------------------------------------

const routes = {
  today: viewToday,
  map: viewMap,
  s: viewIntro,
  play: viewPlay,
  review: viewReview,
  book: viewBook,
  project: viewProject,
  settings: viewSettings,
};

function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const view = routes[name] || viewToday;
  window.scrollTo(0, 0);
  Promise.resolve(view(arg ? decodeURIComponent(arg) : undefined)).catch((err) => {
    console.error(err);
    shell('today', h('div', { class: 'empty-state' }, h('h2', {}, 'Something went wrong'), h('p', {}, String(err.message || err))));
  });
}
window.addEventListener('hashchange', route);
const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};

// The page frame for the tab views.
function shell(tab, ...content) {
  const due = store.dueCards().length;
  const tabs = [
    ['today', 'Today', '◐'],
    ['map', 'Map', '▦'],
    ['review', 'Review', '↻', due],
    ['book', 'Book', '❏'],
    ['project', 'Project', '◇'],
  ];
  const header = h(
    'header',
    { class: 'top' },
    inLibrary
      ? h('button', { class: 'icon lib', 'aria-label': 'Back to the tape library', title: 'Back to the tape library', onclick: ejectToLibrary }, '⏏')
      : h('span'),
    h('canvas', { class: 'logo', 'aria-label': 'Why Not That', role: 'img', onclick: () => go('#/today') }),
    h('button', { class: 'icon', 'aria-label': 'Settings', onclick: () => go('#/settings') }, '⚙'),
  );
  const nav = h(
    'nav',
    { class: 'tabs' },
    tabs.map(([id, label, icon, badge]) =>
      h(
        'a',
        { href: `#/${id}`, class: id === tab ? 'on' : '', 'aria-current': id === tab ? 'page' : null },
        h('span', { class: 'ti' }, icon, badge ? h('em', {}, badge) : null),
        h('span', {}, label),
      ),
    ),
  );
  app.className = 'tabbed';
  app.replaceChildren(header, h('main', { class: 'page' }, ...content), nav);
  drawLogo(header.querySelector('.logo'));
}

// ---- helpers --------------------------------------------------------------

const plural = (n, word) => (n ? `${n} ${word}${n > 1 ? 's' : ''}` : null);

function status(id) {
  const rec = store.peek(id);
  if (!ready(C.byId[id])) return 'coming';
  if (rec?.doneAt) return 'done';
  if (rec?.startedAt) return 'started';
  return 'ready';
}

function nextUp() {
  const started = C.path.find((p) => status(p.id) === 'started');
  if (started) return { ...started, started: true };
  return C.path.find((p) => status(p.id) === 'ready') || null;
}

function sessionRow(id) {
  const meta = C.byId[id];
  const st = status(id);
  const mark = { done: '✓', started: '◐', ready: '○', coming: '·' }[st];
  const inner = [
    h('span', { class: `mark ${st}`, style: `--c:${track(meta.track).color}` }, mark),
    h('span', { class: 'rt' }, h('b', {}, meta.title), h('small', {}, meta.summary)),
    h('span', { class: 'rm' }, st === 'coming' ? 'soon' : `${meta.minutes}′`),
  ];
  return st === 'coming'
    ? h('div', { class: 'row coming' }, ...inner)
    : h('a', { class: `row ${st}`, href: `#/s/${id}` }, ...inner);
}

// ---- Today ----------------------------------------------------------------

async function viewToday() {
  C = await loadCurriculum();
  const done = C.sessions.filter((s) => status(s.id) === 'done').length;
  const avail = C.sessions.filter((s) => ready(s)).length;
  const due = store.dueCards().length;
  const next = nextUp();
  const parts = [];

  parts.push(
    h(
      'div',
      { class: 'stats' },
      h('div', {}, h('b', {}, store.streak()), h('span', {}, 'day streak')),
      h('div', {}, h('b', {}, `${done}/${C.sessions.length}`), h('span', {}, 'sessions')),
      h('div', {}, h('b', {}, due), h('span', {}, 'cards due')),
    ),
  );

  if (next) {
    const meta = C.byId[next.id];
    const rec = store.peek(next.id);
    const t = track(meta.track);
    parts.push(
      h(
        'a',
        { class: 'hero', href: `#/s/${next.id}`, style: `--c:${t.color}` },
        h('div', { class: 'kicker' }, h('span', {}, next.started ? 'Continue' : 'Next up'), h('span', {}, `Week ${next.week}`)),
        h('h2', {}, meta.title),
        h('p', {}, meta.summary),
        h(
          'div',
          { class: 'meta' },
          pill(meta.track),
          h('span', {}, `${meta.minutes} min`),
          next.started ? h('span', {}, `step ${rec.step + 1}`) : null,
        ),
        h('span', { class: 'go' }, next.started ? 'Resume ▸' : 'Start ▸'),
      ),
    );
  } else {
    parts.push(
      h(
        'div',
        { class: 'hero quiet' },
        h('h2', {}, avail ? 'All caught up' : 'Lessons on the way'),
        h('p', {}, `You've done every lesson written so far (${avail}). More are coming. Meanwhile, review keeps it fresh.`),
      ),
    );
  }

  if (due)
    parts.push(
      h(
        'a',
        { class: 'cta', href: '#/review' },
        h('b', {}, `Review ${due} card${due > 1 ? 's' : ''}`),
        h('span', {}, 'A few minutes of recall. It is what makes the sessions stick.'),
      ),
    );

  const week = C.weeks.find((w) => w.n === (next?.week || 1)) || C.weeks[0];
  parts.push(
    h('h3', { class: 'section' }, `Week ${week.n} · ${week.title}`),
    h('div', { class: 'rows' }, week.sessions.map(sessionRow)),
  );
  if (!store.get().days.length)
    parts.push(
      h(
        'section',
        { class: 'card intro' },
        mdEl(
          '**How this works.** Each session is a realistic problem. You commit to an answer before you are taught, then pick the reasons that hold up, estimate, and spot flaws. The constraints change halfway through, and you decide whether your answer survives.\n\n' +
            'Sessions take 40 to 60 minutes and save after every step, so stop whenever you like. Key decisions go into your **Book**; short **Review** cards come back over the following weeks.',
        ),
      ),
    );
  shell('today', ...parts);
}

// ---- Map ------------------------------------------------------------------

async function viewMap() {
  C = await loadCurriculum();
  const mode = sessionStorage.getItem('mapMode') || 'week';
  const toggle = h(
    'div',
    { class: 'seg' },
    ['week', 'track'].map((m) =>
      h(
        'button',
        {
          class: m === mode ? 'on' : '',
          onclick: () => {
            sessionStorage.setItem('mapMode', m);
            viewMap();
          },
        },
        m === 'week' ? 'By week' : 'By track',
      ),
    ),
  );
  const groups = [];
  if (mode === 'week') {
    for (const w of C.weeks)
      groups.push(h('h3', { class: 'section' }, `Week ${w.n} · ${w.title}`), h('div', { class: 'rows' }, w.sessions.map(sessionRow)));
  } else {
    for (const t of C.tracks) {
      const ids = C.sessions.filter((s) => s.track === t.id).map((s) => s.id);
      const done = ids.filter((id) => status(id) === 'done').length;
      groups.push(
        h(
          'div',
          { class: 'trackhead', style: `--c:${t.color}` },
          h('h3', {}, t.name),
          h('span', {}, `${done}/${ids.length}`),
          h('p', {}, t.blurb),
        ),
        h('div', { class: 'rows' }, ids.map(sessionRow)),
      );
    }
  }
  shell('map', h('div', { class: 'pagehead' }, h('h1', {}, 'The map'), toggle), ...groups);
}

// ---- a session's front page -----------------------------------------------

async function viewIntro(id) {
  C = await loadCurriculum();
  const meta = C.byId[id];
  if (!meta) return go('#/map');
  const t = track(meta.track);
  if (!ready(meta)) {
    shell('map', h('div', { class: 'intro-page', style: `--c:${t.color}` }, pill(meta.track), h('h1', {}, meta.title), h('p', { class: 'lede' }, meta.summary), h('p', { class: 'hint' }, 'This lesson is not written yet.')));
    return;
  }
  const lesson = await loadLesson(id);
  const rec = store.peek(id);
  const due = store.dueCards().length;
  const st = status(id);
  const buttons = [];
  if (st === 'started')
    buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, `Continue · step ${rec.step + 1} of ${lesson.steps.length}`));
  else if (st === 'done') buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, 'See the recap'));
  else {
    if (due) buttons.push(h('button', { class: 'ghost wide', onclick: () => go(`#/review/${id}`) }, `Warm up first · ${Math.min(due, 6)} cards`));
    buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, 'Start'));
  }
  if (st !== 'ready')
    buttons.push(
      h(
        'button',
        {
          class: 'ghost wide',
          onclick: () => {
            if (!confirm('Start this session again from the beginning? Your answers here are cleared; your review cards stay.')) return;
            delete store.get().sessions[id];
            store.save();
            go(`#/play/${id}`);
          },
        },
        'Start again',
      ),
    );
  const counts = {};
  for (const s of lesson.steps) counts[s.type] = (counts[s.type] || 0) + 1;
  shell(
    'map',
    h(
      'div',
      { class: 'intro-page', style: `--c:${t.color}` },
      h('div', { class: 'meta' }, pill(meta.track), h('span', {}, `${lesson.minutes} min`), h('span', {}, `${lesson.steps.length} steps`)),
      h('h1', {}, lesson.title),
      h('p', { class: 'lede' }, lesson.summary),
      lesson.goals.length
        ? h('section', { class: 'card' }, h('h3', {}, 'By the end you can'), h('ul', { class: 'goals' }, lesson.goals.map((g) => h('li', { html: inline(g) }))))
        : null,
      h(
        'p',
        { class: 'hint' },
        [
          plural(counts.choice, 'decision'),
          plural(counts.reasons, 'reason pick'),
          plural(counts.estimate, 'estimate'),
          plural(counts.flaw, 'flaw hunt'),
          plural(counts.order, 'ordering'),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      h('div', { class: 'buttons' }, buttons),
    ),
  );
}

// ---- the player -----------------------------------------------------------

async function viewPlay(id) {
  C = await loadCurriculum();
  const meta = C.byId[id];
  if (!ready(meta)) return go('#/map');
  const lesson = await loadLesson(id);
  app.className = 'playing';
  app.replaceChildren();
  const i = C.path.findIndex((p) => p.id === id);
  const nextId = C.path.slice(i + 1).find((p) => ready(C.byId[p.id]) && status(p.id) !== 'done')?.id;
  play(app, lesson, {
    onExit: () => go('#/today'),
    onNext: () => go(`#/s/${nextId}`),
    nextMeta: nextId ? C.byId[nextId] : null,
  });
}

// ---- Review ---------------------------------------------------------------

async function cardsFor(ids) {
  const out = [];
  for (const cid of ids) {
    const [lid, k] = cid.split('#');
    try {
      const lesson = await loadLesson(lid);
      const card = lesson.cards[Number(k)];
      if (card) out.push({ id: cid, card, lesson });
    } catch {
      /* lesson gone or not loadable: skip */
    }
  }
  return out;
}

async function viewReview(then) {
  C = await loadCurriculum();
  let ids = store.dueCards();
  let practice = false;
  if (!ids.length) {
    const all = Object.keys(store.get().cards);
    const nextDue = Math.min(...Object.values(store.get().cards).map((c) => c.due));
    const when = Number.isFinite(nextDue) ? new Date(nextDue).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }) : null;
    shell(
      'review',
      h('div', { class: 'pagehead' }, h('h1', {}, 'Review')),
      h(
        'div',
        { class: 'empty-state' },
        h('h2', {}, all.length ? 'Nothing due' : 'No cards yet'),
        h('p', {}, all.length ? `Next card comes back ${when}.` : 'Finish a session and its cards appear here the next day.'),
        all.length
          ? h(
              'button',
              {
                class: 'ghost',
                onclick: async () => {
                  practice = true;
                  ids = shuffled(all, Date.now()).map(([v]) => v).slice(0, 6);
                  run(await cardsFor(ids));
                },
              },
              'Practise a few anyway',
            )
          : null,
        then ? h('button', { class: 'primary', onclick: () => go(`#/play/${then}`) }, 'Start the session') : null,
      ),
    );
    return;
  }
  if (then) ids = ids.slice(0, 6);
  run(await cardsFor(ids));

  function run(cards) {
    let n = 0;
    let right = 0;
    const show = () => {
      if (n >= cards.length) {
        store.studied();
        shell(
          'review',
          h('div', { class: 'pagehead' }, h('h1', {}, 'Review')),
          h(
            'div',
            { class: 'empty-state' },
            h('h2', {}, `${right} of ${cards.length} right`),
            h('p', {}, practice ? 'Practice rounds do not move the schedule.' : 'Missed cards come back later today; the rest at longer intervals.'),
            then ? h('button', { class: 'primary', onclick: () => go(`#/play/${then}`) }, 'Start the session') : h('a', { class: 'primary btn', href: '#/today' }, 'Back to Today'),
          ),
        );
        return;
      }
      const { id, card, lesson } = cards[n];
      const opts = h('div', { class: 'options' });
      const after = h('div');
      let answered = false;
      for (const [it, k] of shuffled(card.items, id + store.get().cards[id]?.right)) {
        opts.append(
          h(
            'button',
            {
              class: 'option',
              'data-i': k,
              onclick: (e) => {
                if (answered) return;
                answered = true;
                const ok = it.kind === 'key';
                if (ok) right++;
                if (!practice) store.grade(id, ok);
                opts.querySelectorAll('.option').forEach((b) => {
                  const kk = Number(b.dataset.i);
                  b.disabled = true;
                  if (card.items[kk].kind === 'key') b.classList.add('right');
                  else if (b === e.currentTarget) b.classList.add('wrong');
                });
                e.currentTarget.classList.add('picked');
                if (card.after) after.append(mdEl(card.after, 'prose after'));
                after.append(h('button', { class: 'primary wide', onclick: () => (n++, show()) }, n + 1 < cards.length ? 'Next card' : 'Finish'));
              },
            },
            h('span', { html: inline(it.text) }),
          ),
        );
      }
      shell(
        'review',
        h('div', { class: 'pagehead' }, h('h1', {}, practice ? 'Practice' : 'Review'), h('span', { class: 'count' }, `${n + 1} / ${cards.length}`)),
        h('div', { class: 'reviewcard' }, h('div', { class: 'meta' }, pill(lesson.track), h('small', {}, lesson.title)), mdEl(card.prompt), opts, after),
      );
    };
    show();
  }
}

// ---- the Decision Book ----------------------------------------------------

async function viewBook() {
  C = await loadCurriculum();
  const done = C.path.filter((p) => status(p.id) === 'done').map((p) => p.id);
  const entries = [];
  for (const id of done) {
    try {
      const lesson = await loadLesson(id);
      for (const d of lesson.decisions) entries.push({ d, lesson });
    } catch {
      /* skip */
    }
  }
  const list = h('div', { class: 'book' });
  const fill = (q) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = entries.filter(({ d, lesson }) => {
      const hay = `${d.choose} ${d.over} ${d.when} ${d.because} ${lesson.title}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    list.replaceChildren(
      ...hits.map(({ d, lesson }) =>
        decisionEl(d, h('a', { class: 'from', href: `#/s/${lesson.id}` }, pill(lesson.track), ' ', lesson.title)),
      ),
    );
    if (!hits.length) list.append(h('p', { class: 'hint center' }, entries.length ? 'Nothing matches.' : 'Your Decision Book fills up as you finish sessions.'));
  };
  const search = h('input', { type: 'search', placeholder: 'Search decisions', oninput: (e) => fill(e.target.value) });
  shell(
    'book',
    h('div', { class: 'pagehead' }, h('h1', {}, 'Decision Book'), h('span', { class: 'count' }, entries.length)),
    h('p', { class: 'hint' }, 'Every "choose this over that, when, because" from your sessions. Read it the week before an interview.'),
    entries.length ? search : null,
    list,
    entries.length
      ? h(
          'button',
          {
            class: 'ghost wide',
            onclick: () => {
              const text = entries
                .map(({ d, lesson }) => `### Choose ${d.choose} over ${d.over}\n*${lesson.title}*\n\n- **When:** ${d.when}\n- **Because:** ${d.because}\n`)
                .join('\n');
              download('decision-book.md', `# Decision Book\n\n${text}`, 'text/markdown');
            },
          },
          'Download as Markdown',
        )
      : null,
  );
  fill('');
}

// ---- the capstone project -------------------------------------------------

async function viewProject() {
  C = await loadCurriculum();
  const stages = C.sessions.filter((s) => s.track === 'capstone');
  const sections = [];
  for (const s of stages) {
    if (status(s.id) !== 'done') continue;
    try {
      const lesson = await loadLesson(s.id);
      if (lesson.doc) sections.push({ s, doc: lesson.doc });
    } catch {
      /* skip */
    }
  }
  shell(
    'project',
    h('div', { class: 'pagehead' }, h('h1', {}, 'Ask the Docs')),
    mdEl(C.capstone || ''),
    h('h3', { class: 'section' }, 'Stages'),
    h('div', { class: 'rows' }, stages.map((s) => sessionRow(s.id))),
    h('h3', { class: 'section' }, 'Your design doc'),
    sections.length
      ? h('div', { class: 'card doc' }, sections.map(({ doc }) => mdEl(doc)))
      : h('p', { class: 'hint' }, 'Each finished stage adds a section here. At the end it is a design doc and an agent-ready build spec you can export.'),
    sections.length
      ? h(
          'button',
          { class: 'ghost wide', onclick: () => download('ask-the-docs-design.md', sections.map((x) => x.doc).join('\n\n'), 'text/markdown') },
          'Download the doc',
        )
      : null,
  );
}

// ---- Settings -------------------------------------------------------------

function viewSettings() {
  const s = store.settings();
  const seg = (key, opts) =>
    h(
      'div',
      { class: 'seg' },
      opts.map(([v, label]) =>
        h(
          'button',
          {
            class: s[key] === v ? 'on' : '',
            onclick: () => {
              store.setSetting(key, v);
              applySettings();
              viewSettings();
            },
          },
          label,
        ),
      ),
    );
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'sk-ant-…', value: s.apiKey || '' });
  const file = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        store.importJSON(await f.text());
        toast('Progress imported');
        go('#/today');
      } catch (err) {
        toast(err.message);
      }
    },
  });
  shell(
    'today',
    h('div', { class: 'pagehead' }, h('h1', {}, 'Settings')),
    h('section', { class: 'card' }, h('h3', {}, 'Appearance'), h('label', { class: 'field' }, 'Theme', seg('theme', [['dark', 'Dark'], ['light', 'Light']])), h('label', { class: 'field' }, 'Text size', seg('size', [['s', 'S'], ['m', 'M'], ['l', 'L']]))),
    h(
      'section',
      { class: 'card' },
      h('h3', {}, 'Claude tutor (optional)'),
      mdEl(
        `Without a key, **Talk it through** copies your answer and a tutor prompt for you to paste into Claude. With an Anthropic API key, Claude replies right here (model \`${MODEL}\`, roughly 1–3 cents a reply). The key is stored only on this device and is sent only to api.anthropic.com. It is never included in exports.`,
      ),
      key,
      h('label', { class: 'field' }, 'Effort', seg('effort', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])),
      h(
        'div',
        { class: 'buttons row2' },
        h(
          'button',
          {
            class: 'primary',
            onclick: () => {
              store.setSetting('apiKey', key.value.trim());
              toast(key.value.trim() ? 'Key saved on this device' : 'Key removed');
            },
          },
          'Save key',
        ),
        s.apiKey
          ? h(
              'button',
              {
                class: 'ghost',
                onclick: () => {
                  store.setSetting('apiKey', '');
                  viewSettings();
                },
              },
              'Remove',
            )
          : null,
      ),
    ),
    h(
      'section',
      { class: 'card' },
      h('h3', {}, 'Progress'),
      h('p', { class: 'hint' }, 'Progress lives on this device. Export it to keep a copy or move to another phone.'),
      h(
        'div',
        { class: 'buttons row2' },
        h('button', { class: 'ghost', onclick: () => download(`why-not-that-${store.today()}.json`, store.exportJSON()) }, 'Export'),
        h('button', { class: 'ghost', onclick: () => file.click() }, 'Import'),
        file,
      ),
      h(
        'button',
        {
          class: 'ghost danger wide',
          onclick: () => {
            if (!confirm('Erase all progress, review cards and streak on this device?')) return;
            store.reset();
            toast('Progress erased');
            go('#/today');
          },
        },
        'Erase progress',
      ),
    ),
    h('p', { class: 'hint center' }, 'Why Not That · part of the MNBG Tape Library'),
  );
}

// ---- start ----------------------------------------------------------------

applySettings();
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
