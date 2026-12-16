// Everything the learner has done lives in localStorage on this device, in
// one object. Export and import move it between devices.

const KEY = 'whynotthat.v1';
const DAY = 86400000;
// Days until a card comes back, by box. A right answer moves it up a box,
// a wrong one sends it back to the start.
export const BOXES = [1, 3, 7, 16, 35, 80];

const blank = () => ({
  version: 1,
  sessions: {}, // id -> { step, answers: {i: answer}, startedAt, doneAt, score }
  cards: {}, // cardId -> { box, due, right, wrong }
  days: [], // yyyy-mm-dd of each day something was studied
  settings: { theme: 'dark', size: 'm', apiKey: '', effort: 'medium', path: 'mle' },
});

let state = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.version === 1) return { ...blank(), ...s, settings: { ...blank().settings, ...s.settings } };
  } catch {
    /* fall through */
  }
  return blank();
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep going in memory */
  }
}

export const get = () => state;
export const settings = () => state.settings;

export function setSetting(k, v) {
  state.settings[k] = v;
  save();
}

export function session(id) {
  return (state.sessions[id] ||= { step: 0, answers: {}, startedAt: null, doneAt: null, score: null });
}

export function peek(id) {
  return state.sessions[id] || null;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function studied() {
  const t = today();
  if (state.days[state.days.length - 1] !== t) state.days.push(t);
  save();
}

export function streak() {
  const set = new Set(state.days);
  let n = 0;
  const d = new Date();
  // Today not studied yet doesn't break the streak.
  if (!set.has(today())) d.setDate(d.getDate() - 1);
  for (;;) {
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!set.has(k)) return n;
    n++;
    d.setDate(d.getDate() - 1);
  }
}

// ---- review cards ---------------------------------------------------------

export function addCards(ids) {
  for (const id of ids) state.cards[id] ||= { box: 0, due: Date.now() + DAY * BOXES[0], right: 0, wrong: 0 };
  save();
}

export function dueCards(now = Date.now()) {
  return Object.entries(state.cards)
    .filter(([, c]) => c.due <= now)
    .sort((a, b) => a[1].due - b[1].due)
    .map(([id]) => id);
}

export function grade(id, right) {
  const c = state.cards[id];
  if (!c) return;
  if (right) {
    c.right++;
    c.box = Math.min(BOXES.length - 1, c.box + 1);
  } else {
    c.wrong++;
    c.box = 0;
  }
  // Due at the start of the day it comes back, so it's ready that morning.
  const due = new Date(Date.now() + DAY * BOXES[c.box]);
  due.setHours(0, 0, 0, 0);
  c.due = right ? due.getTime() : Date.now() + DAY / 2;
  save();
}

// ---- moving progress between devices --------------------------------------

export function exportJSON() {
  const copy = { ...state, settings: { ...state.settings, apiKey: '' } };
  return JSON.stringify(copy, null, 1);
}

export function importJSON(text) {
  const s = JSON.parse(text);
  if (!s || s.version !== 1 || typeof s.sessions !== 'object') throw new Error('This is not a Why Not That progress file.');
  const key = state.settings.apiKey;
  state = { ...blank(), ...s, settings: { ...blank().settings, ...s.settings, apiKey: key } };
  save();
}

export function reset() {
  const key = state.settings.apiKey;
  state = blank();
  state.settings.apiKey = key;
  save();
}
