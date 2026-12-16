#!/usr/bin/env node
// Why Not That never scrolls. This walks every screen in a real browser, at
// a few phone sizes, and reports any screen whose content doesn't fit:
//   - every step of every lesson, unanswered and in each answered state,
//     with the feedback panel showing each option's reason in turn;
//   - each lesson's front page and recap;
//   - Today, the Map's weeks, Review, a review card, the Book and Settings.
//
// A screen that needs its type shrunk a little still passes (the app does
// that on small screens); one that would have to scroll fails.
//
//   node tools/fit-screens.mjs              check
//   node tools/fit-screens.mjs --shots DIR  also save a screenshot of each
//
// Needs Playwright with Chromium (not a dependency of the site).

import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const LEARN = WEB + 'learn/';
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('fit-screens needs Playwright: npm i -g playwright && npx playwright install chromium');
  process.exit(2);
}

// ---- a static server for web/ ---------------------------------------------

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path.endsWith('/')) path += 'index.html';
  const file = join(WEB, path);
  if (!file.startsWith(WEB) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
}).listen(0);
const BASE = `http://localhost:${server.address().port}/learn/`;

// ---- what to check --------------------------------------------------------

const { parseLesson } = await import(LEARN + 'js/lesson.js');
const cur = JSON.parse(readFileSync(LEARN + 'content/curriculum.json', 'utf8'));
const lessons = cur.sessions.filter((s) => s.file).map((s) => parseLesson(readFileSync(`${LEARN}content/sessions/${s.file}`, 'utf8'), s.file).lesson);

// Answers that put a step in each state worth looking at.
function variants(step) {
  const n = step.items?.length || 0;
  const all = [...Array(n).keys()];
  const kinds = (k) => all.filter((i) => step.items[i].kind === k);
  switch (step.type) {
    case 'cold':
      return [{}, { pick: 0 }];
    case 'choice':
      return [{}, ...all.map((pick) => ({ pick, checked: true }))];
    case 'reasons':
      return [{ picks: all }, { picks: kinds('key'), checked: true }, { picks: all, checked: true }];
    case 'estimate':
      return [{}, { value: step.answer, checked: true }, { value: step.answer * 37, checked: true }];
    case 'order':
      return [{ seq: [] }, { seq: all, checked: true }, { seq: [...all].reverse(), checked: true }];
    case 'flaw':
      return [{ picks: [] }, { picks: kinds('trap'), checked: true }, { picks: [0], checked: true }];
    default:
      return [{}];
  }
}

const VIEWPORTS = [
  { name: 'iphone-se', width: 375, height: 667 },
  { name: 'iphone-safari', width: 390, height: 664 },
  { name: 'android', width: 360, height: 640 },
];

const browser = await chromium.launch();
const failures = [];
const squeezed = [];
let screens = 0;

for (const vp of VIEWPORTS) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => failures.push(`${vp.name}: page error: ${e.message}`));
  await page.goto(BASE + '#/today');
  await page.waitForSelector('.stage');

  // Put the app's own store in a given state and show a route.
  const show = async (hash, mutate) => {
    await page.evaluate(
      async ([hash, mutate]) => {
        const store = await import('./js/store.js');
        if (mutate) new Function('store', mutate)(store);
        location.hash = '#/blank';
        await new Promise((r) => setTimeout(r, 0));
        location.hash = hash;
      },
      [hash, mutate || ''],
    );
    await page.waitForTimeout(SHOTS ? 300 : 60);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  };
  const measure = async (label) => {
    screens++;
    const m = await page.evaluate(() => {
      const stages = [...document.querySelectorAll('.stage')];
      const s = stages[stages.length - 1];
      const doc = document.scrollingElement;
      return {
        fit: Number(s?.dataset.fit || 1),
        over: !s || s.classList.contains('overflowing'),
        page: doc.scrollHeight > innerHeight + 1 || doc.scrollWidth > innerWidth + 1,
        wide: s ? s.scrollWidth > s.clientWidth + 1 : false,
      };
    });
    const where = `${vp.name} ${label}`;
    if (m.over) failures.push(`${where}: does not fit, even at the smallest type`);
    if (m.page) failures.push(`${where}: the page itself scrolls`);
    if (m.wide) failures.push(`${where}: content wider than the screen`);
    if (m.fit < 0.9) squeezed.push(`${where}: type at ${Math.round(m.fit * 100)}%`);
    if (SHOTS) await page.waitForTimeout(250); // let the panel's fade-in finish
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${vp.name}--${label.replace(/[^\w.-]+/g, '_')}.png` });
  };

  for (const lesson of lessons) {
    await show(`#/s/${lesson.id}`, `localStorage.clear(); store.reset();`);
    await measure(`${lesson.id} front page`);
    for (const [i, step] of lesson.steps.entries()) {
      for (const [v, ans] of variants(step).entries()) {
        const state = JSON.stringify({ step: i, answers: { [i]: ans }, startedAt: 1, doneAt: null, score: null });
        await show(`#/play/${lesson.id}`, `const s = store.session('${lesson.id}'); Object.assign(s, ${state}); store.save();`);
        const label = `${lesson.id} ${String(i + 1).padStart(2, '0')}-${step.type} v${v}`;
        await measure(label);
        // Each option's reason in the panel.
        if (ans.checked && v === 1) {
          const n = await page.locator('.stage .option, .stage .line').count();
          for (let k = 0; k < n; k++) {
            await page.locator('.stage .option, .stage .line').nth(k).click();
            await page.waitForTimeout(20);
            await measure(`${label} reason ${k + 1}`);
          }
        }
      }
    }
    // The recap, with every step answered.
    const answers = Object.fromEntries(lesson.steps.map((s, i) => [i, { ...variants(s).at(-1), checked: true }]));
    await show(`#/play/${lesson.id}`, `const s = store.session('${lesson.id}'); Object.assign(s, ${JSON.stringify({ step: lesson.steps.length, answers, startedAt: 1 })}); store.save();`);
    await measure(`${lesson.id} recap`);
  }

  // The tab views, with every written lesson finished (so Review and the
  // Book have content), then fresh.
  await show('#/today', `localStorage.clear(); store.reset(); store.settings().apiKey = '';`);
  await measure('today fresh');
  await show('#/book');
  await measure('book empty');
  await show('#/review');
  await measure('review empty');
  const finish = lessons.map((l) => `Object.assign(store.session('${l.id}'), { step: ${l.steps.length}, startedAt: 1, doneAt: 1 }); store.addCards(${JSON.stringify(l.cards.map((_, k) => `${l.id}#${k}`))});`).join('');
  await show('#/today', `${finish} for (const c of Object.values(store.get().cards)) c.due = 0; store.save();`);
  await measure('today all done');
  await show('#/review');
  await measure('review due');
  await show('#/review/go');
  await measure('review card');
  await page.locator('.stage .option').first().click();
  await page.locator('.playfoot .primary').click();
  await measure('review card answered');
  for (const p of cur.paths)
    for (let w = 1; w <= p.weeks.length; w++) {
      await show('#/map', `store.setSetting('path', '${p.id}'); sessionStorage.setItem('mapWeek', ${w});`);
      await measure(`map ${p.id} week ${w}`);
    }
  for (const p of cur.paths) {
    await show('#/today', `store.setSetting('path', '${p.id}');`);
    await measure(`today ${p.id}`);
  }
  await show('#/book');
  await measure('book');
  await show('#/settings');
  await measure('settings');
  await page.close();
}

await browser.close();
server.close();

if (squeezed.length) console.log(`~ ${squeezed.length} screens shrink their type below 90%:\n  ${squeezed.join('\n  ')}`);
if (failures.length) {
  console.error(failures.map((f) => `✗ ${f}`).join('\n'));
  process.exit(1);
}
console.log(`✓ ${screens} screens fit without scrolling (${VIEWPORTS.map((v) => `${v.width}×${v.height}`).join(', ')})`);
