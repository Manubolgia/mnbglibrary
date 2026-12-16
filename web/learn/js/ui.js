// Small helpers shared by the views.

import { md } from './md.js';
import { parseLesson } from './lesson.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const mdEl = (src, cls = 'prose') => h('div', { class: cls, html: md(src) });

// The same shuffle every time for the same seed, so options stay put when a
// session is resumed.
export function shuffled(list, seed) {
  let s = 0;
  for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const a = list.map((v, i) => [v, i]);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a; // [[item, originalIndex], ...]
}

// ---- content --------------------------------------------------------------

let curriculum = null;
const lessons = new Map();

// The curriculum has several paths (ML engineer, applied AI engineer), each
// a list of weeks over the shared sessions. weeks and path follow the one
// asked for.
export async function loadCurriculum(pathId) {
  if (!curriculum) {
    const res = await fetch('./content/curriculum.json');
    curriculum = await res.json();
    curriculum.byId = Object.fromEntries(curriculum.sessions.map((s) => [s.id, s]));
    curriculum.trackById = Object.fromEntries(curriculum.tracks.map((t) => [t.id, t]));
  }
  const p = curriculum.paths.find((x) => x.id === pathId) || curriculum.paths[0];
  curriculum.current = p;
  curriculum.weeks = p.weeks;
  curriculum.path = p.weeks.flatMap((w) => w.sessions.map((id) => ({ id, week: w.n })));
  curriculum.inPath = curriculum.path.map((x) => curriculum.byId[x.id]);
  return curriculum;
}

export function ready(meta) {
  return Boolean(meta && meta.file);
}

export async function loadLesson(id) {
  if (lessons.has(id)) return lessons.get(id);
  const meta = curriculum.byId[id];
  if (!ready(meta)) throw new Error(`"${id}" isn't written yet.`);
  const res = await fetch(`./content/sessions/${meta.file}`);
  if (!res.ok) throw new Error(`Couldn't load the lesson (HTTP ${res.status}).`);
  const { lesson, errors } = parseLesson(await res.text(), meta.file);
  if (errors.length) console.warn(errors);
  lessons.set(id, lesson);
  return lesson;
}

export function track(id) {
  return curriculum.trackById[id] || { id, name: id, color: '#999' };
}

export function pill(trackId) {
  const t = track(trackId);
  return h('span', { class: 'pill', style: `--c:${t.color}` }, t.short || t.name);
}

export function toast(text) {
  const el = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('on'));
  setTimeout(() => {
    el.classList.remove('on');
    setTimeout(() => el.remove(), 300);
  }, 2400);
}

// Screens never scroll. Content is written to fit a phone (tools/check.mjs
// keeps every field within a word budget); this is the safety net for small
// or landscape screens: it shrinks the stage's type until everything fits,
// and only as a last resort lets the stage scroll rather than cut text off.
const MIN_FIT = 0.74;
export function autofit(stage) {
  let queued = false;
  const run = () => {
    queued = false;
    if (!stage.isConnected) return stop();
    stage.classList.remove('overflowing');
    const fits = (k) => {
      stage.style.setProperty('--fit', k.toFixed(3));
      return stage.scrollHeight <= stage.clientHeight + 1;
    };
    // The largest type that fits, to within 1%.
    let k = 1;
    if (!fits(1)) {
      let lo = MIN_FIT;
      let hi = 1;
      while (hi - lo > 0.01) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      k = lo;
      if (!fits(k)) stage.classList.add('overflowing');
    }
    stage.dataset.fit = k.toFixed(2);
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  };
  const ro = new ResizeObserver(queue);
  ro.observe(stage);
  const mo = new MutationObserver(queue);
  mo.observe(stage, { childList: true, subtree: true, characterData: true });
  function stop() {
    ro.disconnect();
    mo.disconnect();
  }
  run();
  return queue;
}

// Horizontal swipes on a pager.
export function swipe(el, onPrev, onNext) {
  let x0 = null;
  let y0 = 0;
  el.addEventListener(
    'touchstart',
    (e) => {
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    },
    { passive: true },
  );
  el.addEventListener(
    'touchend',
    (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) (dx < 0 ? onNext : onPrev)?.();
    },
    { passive: true },
  );
}

export function download(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
