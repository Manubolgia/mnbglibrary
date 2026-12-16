#!/usr/bin/env node
// Sanity checks run before every deploy:
//   - games.json is well formed and every game names a tape that exists,
//   - every tape plays for a couple of minutes without throwing or drawing
//     at impossible positions,
//   - every file the service worker precaches is really there,
//   - Why Not That (web/learn/): the curriculum is consistent, every written
//     lesson parses, and its own service worker's shell is complete.
//
//   node tools/check.mjs            everything
//   node tools/check.mjs --learn    skip the tapes, for lesson writing

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const problems = [];
const fail = (msg) => problems.push(msg);

// ---- the catalogue --------------------------------------------------------

const { games } = JSON.parse(readFileSync(WEB + 'games.json', 'utf8'));
if (!Array.isArray(games) || !games.length) fail('games.json: "games" must be a non-empty list');
const ids = new Set();
for (const g of games || []) {
  const where = `games.json: ${g.id || '(no id)'}`;
  for (const key of ['id', 'title', 'url', 'players', 'description']) {
    if (!g[key]) fail(`${where}: missing "${key}"`);
  }
  if (g.id && !/^[a-z0-9-]+$/.test(g.id)) fail(`${where}: id must be lowercase letters, digits and dashes`);
  if (ids.has(g.id)) fail(`${where}: duplicate id`);
  ids.add(g.id);
  if (g.minutes !== undefined && !(Number.isInteger(g.minutes) && g.minutes > 0)) fail(`${where}: "minutes" must be a whole number`);
  if (g.tint !== undefined && !/^#[0-9a-f]{6}$/i.test(g.tint)) fail(`${where}: "tint" must look like #5ff5e6`);
  if (g.tape && !existsSync(`${WEB}js/tapes/${g.tape}.js`)) fail(`${where}: no tape web/js/tapes/${g.tape}.js`);
}

// ---- the tapes ------------------------------------------------------------

// Tapes draw on the fine grid (60 x 20) and may put big text over it, in
// main-grid cells counted from the tape's corner (30 x 10).
const BOX = { x: 0, y: 0, w: 60, h: 20 };
const BIG = { w: 30, h: 10 };
// --learn skips the tapes (slow) when only lessons changed.
const tapes = process.argv.includes('--learn') ? [] : readdirSync(WEB + 'js/tapes');
for (const file of tapes) {
  if (!file.endsWith('.js')) continue;
  const name = file.replace(/\.js$/, '');
  try {
    const mod = await import(`${WEB}js/tapes/${file}`);
    const draw = mod.default({ id: 'test', title: 'Test Game', short: 'TEST GAME' });
    let outside = null;
    // Both grids clip, so drawing off the edge is harmless; this catches
    // values that are not numbers at all, which would draw nothing.
    const grid = (w, h, name) => ({
      put(x, y, ch) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) outside = [x, y, ch, name];
      },
      text(x, y, s) {
        [...String(s)].forEach((c, i) => this.put(x + i, y, c));
      },
      center(y, s) {
        const a = [...String(s)];
        this.text(Math.floor((w - a.length) / 2), y, s);
      },
    });
    const fine = grid(BOX.w, BOX.h, 'fine');
    const big = grid(BIG.w, BIG.h, 'big');
    for (let t = 0; t < 120; t += 1 / 30) {
      draw(fine, BOX, t, 1 / 30, big);
      if (outside) {
        fail(`tape ${name}: drew '${outside[2]}' on the ${outside[3]} grid at ${outside[0]},${outside[1]} (t=${t.toFixed(2)})`);
        break;
      }
    }
  } catch (err) {
    fail(`tape ${name}: ${err.stack || err}`);
  }
}

// ---- the service workers' shells ------------------------------------------

function checkShell(dir, name) {
  const sw = readFileSync(dir + 'sw.js', 'utf8');
  const shell = sw.match(/const SHELL = \[([\s\S]*?)\];/);
  if (!shell) fail(`${name}: could not find SHELL`);
  for (const [, path] of shell ? shell[1].matchAll(/'([^']+)'/g) : []) {
    if (path === './') continue;
    if (!existsSync(new URL(path, `file://${dir}`))) fail(`${name} precaches ${path}, which does not exist`);
  }
}
checkShell(WEB, 'sw.js');

// ---- Why Not That: every screen fits a phone --------------------------------
//
// The app never scrolls, so each lesson field has a word budget. The numbers
// come from what fits a 375 x 667 screen at the default text size;
// tools/fit-screens.mjs checks the real rendering in a browser.

const words = (s) => (s || '').replace(/```[\s\S]*?```/g, ' ').replace(/^\s*\|.*$/gm, ' ').replace(/[*_`>|#-]/g, ' ').split(/\s+/).filter(Boolean).length;
const BUDGET = {
  title: 8,
  summary: 20,
  goal: 12,
  goals: 3,
  steps: 16,
  body: 70, // brief and read, not counting code or tables
  codeLines: 10,
  tableRows: 6,
  twist: 22,
  prompt: { cold: 30, choice: 35, card: 35, reasons: 30, order: 25, flaw: 20, estimate: 55 },
  items: { cold: 4, choice: 4, card: 4, reasons: 6, order: 6, flaw: 12 },
  item: { cold: 14, choice: 18, card: 16, reasons: 13, order: 10, flaw: 14 },
  why: 28,
  panel: 52, // the most the feedback panel ever shows at once
  after: { cold: 35, reasons: 35, order: 35, estimate: 45, choice: 30, card: 30, flaw: 20 },
  decision: { choose: 10, over: 10, when: 20, because: 22 },
};

function budgets(lesson, file) {
  const over = (what, n, max) => n > max && fail(`${file}: ${what} is ${n} words; keep it to ${max}`);
  over('title', words(lesson.title), BUDGET.title);
  over('summary', words(lesson.summary), BUDGET.summary);
  if (lesson.goals.length > BUDGET.goals) fail(`${file}: ${lesson.goals.length} goals; keep it to ${BUDGET.goals}`);
  lesson.goals.forEach((g, i) => over(`goal ${i + 1}`, words(g), BUDGET.goal));
  if (lesson.steps.length > BUDGET.steps) fail(`${file}: ${lesson.steps.length} steps; keep a session to ${BUDGET.steps}`);
  const check = (step, where) => {
    const t = step.type;
    if (step.twist) over(`${where} twist`, words(step.twist), BUDGET.twist);
    if (t === 'brief' || t === 'read' || t === 'build') {
      over(`${where} text`, words(step.body), BUDGET.body);
      for (const code of step.body.match(/```[\s\S]*?```/g) || []) {
        const n = code.split('\n').length - 2;
        if (n > BUDGET.codeLines) fail(`${file}: ${where} code is ${n} lines; keep it to ${BUDGET.codeLines}`);
        code.split('\n').slice(1, -1).forEach((l, i) => {
          if ([...l].length > 38) fail(`${file}: ${where} code line ${i + 1} is ${[...l].length} characters; keep it to 38 so it never wraps on a phone`);
        });
      }
      const rows = step.body.split('\n').filter((l) => /^\s*\|/.test(l) && !/^\s*\|[\s:|-]+\|\s*$/.test(l)).length;
      if (rows > BUDGET.tableRows) fail(`${file}: ${where} table has ${rows} rows; keep it to ${BUDGET.tableRows}`);
      return;
    }
    over(`${where} prompt`, words(step.prompt), BUDGET.prompt[t]);
    if (BUDGET.after[t]) over(`${where} text after ---`, words(step.after), BUDGET.after[t]);
    const items = step.items || [];
    if (BUDGET.items[t] && items.length > BUDGET.items[t]) fail(`${file}: ${where} has ${items.length} options; keep it to ${BUDGET.items[t]}`);
    items.forEach((it, i) => {
      if (t === 'flaw' && step.lang) {
        if (it.text.length > 42) fail(`${file}: ${where} code line ${i + 1} is ${it.text.length} characters; keep it to 42`);
      } else over(`${where} option ${i + 1}`, words(it.text), BUDGET.item[t]);
      over(`${where} option ${i + 1} reason`, words(it.why), BUDGET.why);
    });
    // What the feedback panel shows at once (see js/player.js).
    const key = items.find((it) => it.kind === 'key');
    if (t === 'choice' || t === 'card') {
      over(`${where} panel when right`, words(key?.why) + words(step.after), BUDGET.panel);
      for (const it of items) if (it !== key) over(`${where} panel when wrong`, words(it.why) + words(key?.why), BUDGET.panel);
    }
    if (t === 'flaw') {
      const traps = items.filter((it) => it.kind === 'trap');
      over(`${where} panel`, traps.reduce((n, it) => n + words(it.why) + 2, 0) + (traps.length === 1 ? words(step.after) : 0), BUDGET.panel);
    }
  };
  lesson.steps.forEach((step, i) => check(step, `step ${i + 1} (${step.type})`));
  lesson.cards.forEach((card, i) => check(card, `card ${i + 1}`));
  lesson.decisions.forEach((d, i) => {
    for (const [k, max] of Object.entries(BUDGET.decision)) over(`decision ${i + 1} "${k}"`, words(d[k]), max);
  });
}

// ---- Why Not That -----------------------------------------------------------

const LEARN = WEB + 'learn/';
checkShell(LEARN, 'learn/sw.js');
const { parseLesson } = await import(`${LEARN}js/lesson.js`);
const cur = JSON.parse(readFileSync(LEARN + 'content/curriculum.json', 'utf8'));
const trackIds = new Set(cur.tracks.map((t) => t.id));
const sessionIds = new Set();
let written = 0;
for (const s of cur.sessions) {
  const where = `curriculum: ${s.id}`;
  if (sessionIds.has(s.id)) fail(`${where}: duplicate id`);
  sessionIds.add(s.id);
  if (!trackIds.has(s.track)) fail(`${where}: unknown track "${s.track}"`);
  for (const k of ['title', 'summary', 'minutes']) if (!s[k]) fail(`${where}: missing "${k}"`);
  if (!s.file) continue;
  const path = `${LEARN}content/sessions/${s.file}`;
  if (!existsSync(path)) {
    fail(`${where}: no file content/sessions/${s.file}`);
    continue;
  }
  written++;
  const { lesson, errors } = parseLesson(readFileSync(path, 'utf8'), s.file);
  errors.forEach(fail);
  budgets(lesson, s.file);
  if (lesson.id !== s.id) fail(`${s.file}: id "${lesson.id}" doesn't match the curriculum's "${s.id}"`);
  if (lesson.track !== s.track) fail(`${s.file}: track "${lesson.track}" doesn't match the curriculum's "${s.track}"`);
}
if (written === 0) fail('curriculum: no written lessons');
// Paths: each is weeks over the shared sessions. A session appears at most
// once per path, and in at least one path.
if (!Array.isArray(cur.paths) || !cur.paths.length) fail('curriculum: needs "paths"');
const onPath = new Set();
for (const p of cur.paths || []) {
  for (const k of ['id', 'name', 'short', 'weeks']) if (!p[k]) fail(`curriculum: path ${p.id || '?'} missing "${k}"`);
  const seen = new Set();
  (p.weeks || []).forEach((w, i) => {
    if (w.n !== i + 1) fail(`curriculum: path ${p.id}: week ${i + 1} is numbered ${w.n}`);
    for (const id of w.sessions) {
      if (!sessionIds.has(id)) fail(`curriculum: path ${p.id} week ${w.n} lists unknown session "${id}"`);
      if (seen.has(id)) fail(`curriculum: path ${p.id} lists "${id}" twice`);
      seen.add(id);
      onPath.add(id);
    }
  });
}
for (const id of sessionIds) if (!onPath.has(id)) fail(`curriculum: "${id}" isn't on any path`);
for (const f of readdirSync(LEARN + 'content/sessions')) {
  if (!cur.sessions.some((s) => s.file === f)) fail(`content/sessions/${f} isn't listed in the curriculum`);
}

if (problems.length) {
  console.error(problems.map((p) => `✗ ${p}`).join('\n'));
  process.exit(1);
}
console.log(`✓ ${games.length} games, ${tapes.length ? 'all tapes play' : 'tapes skipped'}, service worker shells complete`);
console.log(`✓ Why Not That: ${cur.sessions.length} sessions on ${cur.paths.length} paths, ${written} written, all lessons parse`);
