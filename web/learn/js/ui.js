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

export async function loadCurriculum() {
  if (curriculum) return curriculum;
  const res = await fetch('./content/curriculum.json');
  curriculum = await res.json();
  curriculum.byId = Object.fromEntries(curriculum.sessions.map((s) => [s.id, s]));
  curriculum.trackById = Object.fromEntries(curriculum.tracks.map((t) => [t.id, t]));
  curriculum.path = curriculum.weeks.flatMap((w) => w.sessions.map((id) => ({ id, week: w.n })));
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

export function download(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
