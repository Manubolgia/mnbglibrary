// Why Not That: the shell, the router and the views around the player.
// Every view is one screen: a top bar, a stage that never scrolls, and tabs.

import { h, mdEl, pill, loadCurriculum, loadLesson, ready, track, toast, download, shuffled, autofit, swipe } from './ui.js';
import { inline } from './md.js';
import * as store from './store.js';
import { play, runCards, decisionEl } from './player.js';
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
  settings: viewSettings,
};

function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  const view = routes[name] || viewToday;
  Promise.resolve(view(arg ? decodeURIComponent(arg) : undefined)).catch((err) => {
    console.error(err);
    shell('today', h('div', { class: 'empty' }, h('h2', {}, 'Something went wrong'), h('p', {}, String(err.message || err))));
  });
}
window.addEventListener('hashchange', route);
const go = (hash) => {
  if (location.hash === hash) route();
  else location.hash = hash;
};

// The frame for the tab views.
function shell(tab, ...content) {
  const due = store.dueCards().length;
  const tabs = [
    ['today', 'Today', '◐'],
    ['map', 'Map', '▦'],
    ['review', 'Review', '↻', due],
    ['book', 'Book', '❏'],
  ];
  const header = h(
    'header',
    { class: 'top' },
    inLibrary
      ? h('button', { class: 'icon', 'aria-label': 'Back to the tape library', title: 'Back to the tape library', onclick: ejectToLibrary }, '⏏')
      : h('span', { class: 'icon' }),
    h('canvas', { class: 'logo', 'aria-label': 'Why Not That', role: 'img', onclick: () => go('#/today') }),
    h('button', { class: `icon${tab === 'settings' ? ' on' : ''}`, 'aria-label': 'Settings', onclick: () => go('#/settings') }, '⚙'),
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
  const stage = h('main', { class: 'stage' }, ...content);
  app.className = 'tabbed';
  app.replaceChildren(header, stage, nav);
  drawLogo(header.querySelector('.logo'));
  autofit(stage);
  return stage;
}

// ---- helpers --------------------------------------------------------------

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

const MARK = { done: '✓', started: '◐', ready: '', coming: '' };

function sessionRow(id) {
  const meta = C.byId[id];
  const st = status(id);
  const inner = [
    h('span', { class: `mark ${st}`, style: `--c:${track(meta.track).color}` }, MARK[st]),
    h('span', { class: 'rt' }, meta.title),
    h('span', { class: 'rm' }, st === 'coming' ? 'soon' : pill(meta.track)),
  ];
  return st === 'coming'
    ? h('div', { class: 'row coming' }, ...inner)
    : h('a', { class: `row ${st}`, href: `#/s/${id}` }, ...inner);
}

// A week as a row of segments, one per session.
function weekBar(week) {
  return h(
    'div',
    { class: 'weekbar' },
    week.sessions.map((id) => h('i', { class: status(id), style: `--c:${track(C.byId[id].track).color}`, title: C.byId[id].title })),
  );
}

// ---- Today ----------------------------------------------------------------

async function viewToday() {
  C = await loadCurriculum(store.settings().path);
  const done = C.inPath.filter((s) => status(s.id) === 'done').length;
  const due = store.dueCards().length;
  const next = nextUp();
  const week = C.weeks.find((w) => w.n === (next?.week || C.weeks.length)) || C.weeks[0];
  const weekDone = week.sessions.filter((id) => status(id) === 'done').length;
  const parts = [
    h('div', { class: 'kicker' }, h('span', {}, `${C.current.short} · Week ${week.n} · ${week.title}`), h('span', {}, `${weekDone}/${week.sessions.length}`)),
    weekBar(week),
  ];

  if (next) {
    const meta = C.byId[next.id];
    const rec = store.peek(next.id);
    const lesson = await loadLesson(next.id).catch(() => null);
    const steps = lesson?.steps.length;
    parts.push(
      h(
        'a',
        { class: 'hero', href: `#/s/${next.id}`, style: `--c:${track(meta.track).color}` },
        h('div', { class: 'meta' }, pill(meta.track), h('span', {}, `${meta.minutes} min`)),
        h('h2', {}, meta.title),
        h('p', {}, meta.summary),
        h(
          'span',
          { class: 'primary wide' },
          next.started && steps ? `Resume · ${Math.min(rec.step + 1, steps)} of ${steps}` : 'Start ▸',
        ),
      ),
    );
    const rest = week.sessions.filter((id) => id !== next.id).slice(0, 4);
    if (rest.length) parts.push(h('div', { class: 'rows' }, rest.map(sessionRow)));
  } else {
    parts.push(h('div', { class: 'hero quiet' }, h('h2', {}, 'All caught up'), h('p', {}, 'Every written session is done. New ones appear on the map as they are written.')));
  }

  parts.push(
    h(
      'div',
      { class: 'tiles' },
      h('a', { class: `tile${due ? ' hot' : ''}`, href: '#/review' }, h('b', {}, due), h('span', {}, due === 1 ? 'card due' : 'cards due')),
      h('div', { class: 'tile' }, h('b', {}, store.streak()), h('span', {}, 'day streak')),
      h('a', { class: 'tile', href: '#/map' }, h('b', {}, done), h('span', {}, `of ${C.inPath.length} done`)),
    ),
  );
  shell('today', ...parts);
}

// ---- Map: one week per screen ---------------------------------------------

async function viewMap() {
  C = await loadCurriculum(store.settings().path);
  const fallback = nextUp()?.week || 1;
  let n = Number(sessionStorage.getItem('mapWeek')) || fallback;
  const show = () => {
    n = Math.max(1, Math.min(C.weeks.length, n));
    sessionStorage.setItem('mapWeek', n);
    const week = C.weeks[n - 1];
    const strip = h(
      'div',
      { class: 'weeks' },
      C.weeks.map((w) => {
        const d = w.sessions.filter((id) => status(id) === 'done').length / w.sessions.length;
        const written = w.sessions.some((id) => ready(C.byId[id]));
        return h(
          'button',
          {
            class: `wk${w.n === n ? ' on' : ''}${written ? '' : ' soon'}`,
            style: `--d:${d}`,
            'aria-label': `Week ${w.n}`,
            onclick: () => {
              n = w.n;
              show();
            },
          },
          w.n,
        );
      }),
    );
    const stage = shell(
      'map',
      h(
        'div',
        { class: 'pagehead' },
        h('h1', {}, 'Map'),
        h(
          'div',
          { class: 'seg' },
          C.paths.map((p) =>
            h(
              'button',
              {
                class: p.id === C.current.id ? 'on' : '',
                onclick: () => {
                  store.setSetting('path', p.id);
                  sessionStorage.removeItem('mapWeek');
                  viewMap();
                },
              },
              p.short,
            ),
          ),
        ),
      ),
      strip,
      h(
        'div',
        { class: 'pager' },
        h('button', { class: 'icon', 'aria-label': 'Previous week', disabled: n === 1, onclick: () => ((n -= 1), show()) }, '‹'),
        h('div', {}, h('b', {}, `Week ${week.n}`), h('span', {}, week.title)),
        h('button', { class: 'icon', 'aria-label': 'Next week', disabled: n === C.weeks.length, onclick: () => ((n += 1), show()) }, '›'),
      ),
      h('div', { class: 'rows' }, week.sessions.map(sessionRow)),
    );
    swipe(stage, () => n > 1 && ((n -= 1), show()), () => n < C.weeks.length && ((n += 1), show()));
  };
  show();
}

// ---- a session's front page -----------------------------------------------

async function viewIntro(id) {
  C = await loadCurriculum(store.settings().path);
  const meta = C.byId[id];
  if (!meta) return go('#/map');
  const t = track(meta.track);
  const head = (...extra) => [h('div', { class: 'meta' }, pill(meta.track), ...extra), h('h1', { class: 'title' }, meta.title)];
  if (!ready(meta)) {
    shell('map', h('div', { class: 'intro', style: `--c:${t.color}` }, ...head(), h('p', { class: 'lede' }, meta.summary), h('p', { class: 'hint' }, 'Not written yet.')));
    return;
  }
  const lesson = await loadLesson(id);
  const rec = store.peek(id);
  const due = store.dueCards().length;
  const st = status(id);
  const buttons = [];
  if (st === 'started') buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, `Resume · ${Math.min(rec.step + 1, lesson.steps.length)} of ${lesson.steps.length}`));
  else if (st === 'done') buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, 'See the recap'));
  else buttons.push(h('button', { class: 'primary wide', onclick: () => go(`#/play/${id}`) }, 'Start'));
  const second = [];
  if (st === 'ready' && due) second.push(h('button', { class: 'ghost', onclick: () => go(`#/review/${id}`) }, `Warm up · ${Math.min(due, 6)} cards`));
  if (st !== 'ready')
    second.push(
      h(
        'button',
        {
          class: 'ghost',
          onclick: () => {
            if (!confirm('Start this session again? Your answers here are cleared; review cards stay.')) return;
            delete store.get().sessions[id];
            store.save();
            go(`#/play/${id}`);
          },
        },
        'Start again',
      ),
    );
  shell(
    'map',
    h(
      'div',
      { class: 'intro', style: `--c:${t.color}` },
      ...head(h('span', {}, `${lesson.minutes} min`), h('span', {}, `${lesson.steps.length} screens`)),
      h('p', { class: 'lede' }, lesson.summary),
      lesson.goals.length
        ? h('div', { class: 'goals' }, h('div', { class: 'lbl' }, 'You will be able to'), h('ul', {}, lesson.goals.map((g) => h('li', { html: inline(g) }))))
        : null,
      meta.track === 'capstone' && C.capstone ? mdEl(C.capstone, 'prose hint') : null,
    ),
    h('div', { class: 'actions' }, ...buttons, second.length ? h('div', { class: 'row2' }, ...second) : null),
  );
}

// ---- the player -----------------------------------------------------------

async function viewPlay(id) {
  C = await loadCurriculum(store.settings().path);
  const meta = C.byId[id];
  if (!ready(meta)) return go('#/map');
  const lesson = await loadLesson(id);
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

// #/review shows what's due; #/review/go runs the due cards; #/review/practice
// runs a few anyway; #/review/<session> is a warm-up before that session.
async function viewReview(arg) {
  C = await loadCurriculum(store.settings().path);
  const all = Object.keys(store.get().cards);
  const due = store.dueCards();
  if (arg) {
    const practice = arg === 'practice';
    const ids = practice ? shuffled(all, Date.now()).map(([v]) => v).slice(0, 6) : arg === 'go' ? due : due.slice(0, 6);
    const cards = await cardsFor(ids);
    if (!cards.length) return go('#/review');
    const then = C.byId[arg] ? arg : null;
    runCards(app, cards, { practice, onExit: () => go(then ? `#/play/${then}` : '#/review') });
    return;
  }
  const nextDue = Math.min(...Object.values(store.get().cards).map((c) => c.due));
  const when = Number.isFinite(nextDue) ? new Date(nextDue).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' }) : null;
  const cards = all.length;
  shell(
    'review',
    h('div', { class: 'pagehead' }, h('h1', {}, 'Review'), h('span', { class: 'count' }, `${cards} card${cards === 1 ? '' : 's'}`)),
    h(
      'div',
      { class: 'empty' },
      h('div', { class: 'bigscore' }, h('b', {}, due.length), h('span', {}, 'due now')),
      h(
        'p',
        {},
        due.length
          ? `About ${Math.max(1, Math.round(due.length * 0.4))} min. A right answer pushes a card further out: 1, 3, 7, 16, 35, 80 days.`
          : cards
            ? `Next one is due ${when}.`
            : 'Each finished session adds a few cards. They start the next day.',
      ),
    ),
    h(
      'div',
      { class: 'actions' },
      due.length ? h('button', { class: 'primary wide', onclick: () => go('#/review/go') }, `Review ${due.length}`) : null,
      cards ? h('button', { class: 'ghost wide', onclick: () => go('#/review/practice') }, 'Practise 6 at random') : null,
    ),
  );
}

// ---- the Decision Book: one entry per screen ------------------------------

async function viewBook() {
  C = await loadCurriculum(store.settings().path);
  const done = C.sessions.filter((s) => status(s.id) === 'done').map((s) => s.id);
  const entries = [];
  const docs = [];
  for (const id of done) {
    try {
      const lesson = await loadLesson(id);
      for (const d of lesson.decisions) entries.push({ d, lesson });
      if (lesson.doc) docs.push(lesson.doc);
    } catch {
      /* skip */
    }
  }
  const exportBook = () => {
    const text = entries
      .map(({ d, lesson }) => `### Choose ${d.choose} over ${d.over}\n*${lesson.title}*\n\n- **When:** ${d.when}\n- **Because:** ${d.because}\n`)
      .join('\n');
    download('decision-book.md', `# Decision Book\n\n${text}`, 'text/markdown');
  };
  if (!entries.length) {
    shell(
      'book',
      h('div', { class: 'pagehead' }, h('h1', {}, 'Book')),
      h('div', { class: 'empty' }, h('h2', {}, 'Empty for now'), h('p', {}, 'Each session ends with its key trade-offs: choose this, over that, when, because. They collect here.')),
    );
    return;
  }
  let n = Math.min(Number(sessionStorage.getItem('bookAt')) || 0, entries.length - 1);
  const show = () => {
    n = (n + entries.length) % entries.length;
    sessionStorage.setItem('bookAt', n);
    const { d, lesson } = entries[n];
    const stage = shell(
      'book',
      h('div', { class: 'pagehead' }, h('h1', {}, 'Book'), h('span', { class: 'count' }, `${n + 1} / ${entries.length}`)),
      h('div', { class: 'bookcard', style: `--c:${track(lesson.track).color}` }, decisionEl(d), h('a', { class: 'from', href: `#/s/${lesson.id}` }, pill(lesson.track), ' ', lesson.title)),
      h(
        'div',
        { class: 'pager' },
        h('button', { class: 'icon', 'aria-label': 'Previous', onclick: () => ((n -= 1), show()) }, '‹'),
        h('div', { class: 'pdots' }, entries.length <= 24 ? entries.map((_, i) => h('i', { class: i === n ? 'on' : '' })) : null),
        h('button', { class: 'icon', 'aria-label': 'Next', onclick: () => ((n += 1), show()) }, '›'),
      ),
      h(
        'div',
        { class: 'actions row2' },
        h('button', { class: 'ghost', onclick: exportBook }, 'Export book'),
        docs.length
          ? h('button', { class: 'ghost', onclick: () => download('ask-the-docs-design.md', docs.join('\n\n'), 'text/markdown') }, 'Design doc')
          : null,
      ),
    );
    swipe(stage, () => ((n -= 1), show()), () => ((n += 1), show()));
  };
  show();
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
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Anthropic API key (optional)', value: s.apiKey || '' });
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
    'settings',
    h('div', { class: 'pagehead' }, h('h1', {}, 'Settings')),
    h('div', { class: 'field' }, h('span', {}, 'Theme'), seg('theme', [['dark', 'Dark'], ['light', 'Light']])),
    h('div', { class: 'field' }, h('span', {}, 'Text'), seg('size', [['s', 'S'], ['m', 'M'], ['l', 'L']])),
    h('div', { class: 'lbl' }, 'Claude tutor'),
    h(
      'p',
      { class: 'hint' },
      `With a key, “Ask Claude” replies in the app (${MODEL}, a few cents a reply). Without one, it copies a prompt for claude.ai. The key stays on this device.`,
    ),
    h(
      'div',
      { class: 'keyrow' },
      key,
      h(
        'button',
        {
          class: 'ghost',
          onclick: () => {
            store.setSetting('apiKey', key.value.trim());
            toast(key.value.trim() ? 'Key saved on this device' : 'Key removed');
          },
        },
        'Save',
      ),
    ),
    h('div', { class: 'field' }, h('span', {}, 'Effort'), seg('effort', [['low', 'Low'], ['medium', 'Med'], ['high', 'High']])),
    h('div', { class: 'lbl' }, 'Progress on this device'),
    h(
      'div',
      { class: 'row3' },
      h('button', { class: 'ghost', onclick: () => download(`why-not-that-${store.today()}.json`, store.exportJSON()) }, 'Export'),
      h('button', { class: 'ghost', onclick: () => file.click() }, 'Import'),
      h(
        'button',
        {
          class: 'ghost danger',
          onclick: () => {
            if (!confirm('Erase all progress, review cards and streak on this device?')) return;
            store.reset();
            toast('Progress erased');
            go('#/today');
          },
        },
        'Erase',
      ),
      file,
    ),
  );
}

// ---- start ----------------------------------------------------------------

applySettings();
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
