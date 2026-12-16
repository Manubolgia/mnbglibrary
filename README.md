# MNBG Tape Library

Every Manubolgia game on one pocket tape deck. The screen is an old
dot-matrix display. Skip between games the way you'd skip tracks, read the
player count, the play time and a short description, then press play to load
the game. The eject button brings you back.

It installs to the home screen as its own app and works offline. There's no
build step: `web/` is served as it is.

The deck also carries one tape that isn't a game: **Why Not That**
(`web/learn/`), a study app with short, guided sessions on ML engineering,
algorithms, LLMs, RAG, agents and cloud systems. See [Why Not That](#why-not-that) below.

---

## How it works

- **The screen** is a 30 × 22 grid of characters. Each character is drawn
  from a hand-made 5 × 7 dot-matrix font as glowing dots, with the unlit dots
  faintly visible behind. Lit dots fade out over a few frames, like a real
  vacuum-fluorescent display. The animation window is a finer 60 × 20 grid of
  the same font at half size, so pictures get four times the detail while the
  text stays big.
- **The animations ("tapes")** are real 3D scenes rendered into characters.
  A small ray marcher ([`web/js/sdf.js`](web/js/sdf.js)) renders each scene,
  and every cell's brightness picks a symbol (` .:-=+*#%@`). Each game has
  one:
  - a bull watching cards land until the sixth takes the row;
  - a torch-lit stepped temple with an explorer and rockfalls;
  - a model railway with a flyover and thrown dice;
  - a cut gem turning in the light;
  - a derelict ship venting air as its cabin lights die, all but two;
  - a pencil finishing a puzzle on squared paper before a fresh sheet,
    and a new puzzle number, slides in;
  - two stick fighters trading a read: a dash, a kick, a freeze-frame hit
    and a knockdown, with health bars ticking down;
  - two cartoon robots square off in an arena: three, two, one, fight; the
    spinner's disc bites, sparks fly and the wedge goes up, tumbling, onto
    its back with crossed-out eyes for the count. Next bout, the flipper
    launches the spinner instead;
  - a cabin in the pines at night with one window lit, and a masked figure
    walking up to the door; lightning, the window goes dark, and a torch
    beam runs off into the trees.

  Games without their own get a turning cassette with their name on the
  label.
- **Launching a game** loads it in a full-screen frame over the deck. The
  games live next to the library on the same site
  (`manubolgia.github.io/6nimmt/`, `/MnbGold/`, …) but outside this app's
  own path. An installed iPhone app opens outside pages in a Safari sheet, so
  the frame is what keeps them inside the app. It also means:
  - the games need no changes;
  - they always run their latest deploy;
  - they keep their own saved names, seats and offline caches.
- **Getting back**: each game has a "Back to the library" button on its
  home screen, shown only when it runs inside the library. Android's back
  button (and Esc) asks "Eject?" first. On iPhone, the edge swipe does
  nothing, so nobody gets thrown out mid-game by accident.
- **Edge to edge**: a framed page isn't told where the notch and home bar
  are. The library measures them and passes them in as CSS variables, so a
  game fills the screen exactly as it does on its own.
- **Always current**: before loading a game, the library has the game's
  service worker fetch any update (the loading screen covers the wait), so
  the frame never opens a stale copy.

| Control | Does |
| --- | --- |
| REW / FF keys, swipe the screen, ← / → | previous / next game |
| PLAY key, Enter, Space | play the selected game |
| the game's "Back to the library", Esc / Android back (asks first) | eject and return to the deck |
| BEEP switch | beeps and tape noises on or off |

## Adding a game

Add an entry to [`web/games.json`](web/games.json):

```json
{
  "id": "deep-temple",
  "title": "Deep Temple",
  "short": "DEEP TEMPLE",
  "url": "../MnbGold/",
  "players": "2-10",
  "minutes": 30,
  "tape": "temple",
  "tint": "#ffb347",
  "description": "Push deeper into the temple or run home with your gems..."
}
```

| Field | Meaning |
| --- | --- |
| `id` | lowercase, digits and dashes. Used in the link: `…/mnbglibrary/#deep-temple` |
| `title` | shown on the screen, scrolling if it is longer than 30 characters. Use your own name for the game, not the published one |
| `short` | optional: label on the fallback cassette |
| `url` | where the game lives, relative to the library. Games on this GitHub account are siblings: `../<repo>/` |
| `players` | text, e.g. `2-10` or `2` |
| `minutes` | typical play time |
| `tape` | the animation, a file in `web/js/tapes/`. Leave it out and the game gets a cassette with its name on the label and turning reels |
| `tint` | the screen colour while this game is selected |
| `description` | a sentence or three. It is shown three lines at a time |

A new game works immediately with the fallback cassette, and a slim ⏏ tab
on the screen edge to get back. Drawing it a proper tape, and giving it its
own way back, are optional.

### A way back inside the game

The library loads games in a frame named `mnbglibrary`. A game can check
for that and show a button, ideally on its home screen so nobody leaves
mid-round by accident. The button tells the library to eject. Saying hello on
load hides the library's ⏏ tab. Until a game says hello, even a stale cached
copy, the tab stays, so there's always a way out.

```js
const inLibrary = window.parent !== window && window.name === 'mnbglibrary';
if (inLibrary) window.parent.postMessage({ type: 'mnbglibrary:hello', exit: true }, location.origin);
// on the button:
window.parent.postMessage({ type: 'mnbglibrary:eject' }, location.origin);
```

A game on this site can also call the deck directly, which doesn't depend on
the message getting through:

```js
try { window.parent.mnbglibrary.eject(); } catch { /* fall back to the message */ }
```

For the notch and home bar, use `var(--mnbg-safe-top, env(safe-area-inset-top))`
(and `-right`, `-bottom`, `-left`) wherever the game would use
`env(safe-area-inset-*)`. On its own it behaves the same; in the library it
gets the real values.

Games from anywhere else can be listed too, but `url` then points to another
site. Browsers keep separate storage per site, and some sites refuse to be
framed, so a game on this account is the smooth path.

### Drawing a tape

A tape is a module in `web/js/tapes/` whose default export takes the game and
returns a draw function. That function is called every frame:

```js
import { Pixels, blit } from '../gfx.js';
import { paint, camera, sphere } from '../sdf.js';

export default function create(game) {
  const px = new Pixels(60, 20);
  const scene = {
    bound: { x: 0, y: 0, z: 0, r: 1.2 },   // everything fits in here
    map: (x, y, z) => sphere(x, y, z, 1), // distance to the surface
  };
  return (f, box, t, dt, big) => {
    // f: the fine 60 x 20 grid; big: 30 x 10 big-text cells over it
    // t: seconds since this game was selected; dt: seconds since last frame
    const cam = camera(Math.sin(t) * 3, 0.5, Math.cos(t) * 3, 0, 0, 0);
    paint(scene, cam, px); // ray-march the scene
    blit(f, px, box.x, box.y); // brightness -> symbols
    big.text(0, 0, 'HELLO', 0.7); // readable text on top
  };
}
```

[`sdf.js`](web/js/sdf.js) has the shapes: `sphere`, `ellipsoid`, `box`,
`cylinder`, `torus`, `cone`, with `smin`/`smax` for smooth joins and cuts.
Scenes can also define:
- `material()`, for brightness, shine and glow;
- `lights`, for point lights such as torches;
- `project()`, which places text or particles on a 3D point.

`paint` drops to fewer rays per cell, or skips frames, on a slow phone.

The characters the font draws are in [`web/js/font.js`](web/js/font.js). They
cover A–Z, 0–9 and punctuation, plus blocks (`█▓▒░▀▄▌▐▬`), box drawing
(`─│┌┐└┘├┤┬┴┼═║╔╗╚╝╪╫`) and symbols (`▶◀▲▼■□●○◆◇♥★♪°·`).

`node tools/check.mjs` plays every tape for two minutes and fails if one
throws or draws outside its box. CI runs it before every deploy.

## Layout

```
web/                  the app, served as is
  index.html          the deck
  styles.css          the case, the display window, the piano keys
  games.json          the catalogue
  sw.js               offline shell (only ever clears its own caches)
  manifest.webmanifest
  icons/              generated by tools/make-icons.mjs
  js/
    app.js            modes, controls, the game frame, eject
    display.js        the dot-matrix renderer (main grid + fine grid)
    font.js           the 5×7 font
    sdf.js            the 3D ray marcher the tapes render with
    gfx.js            pixel buffer -> symbols
    audio.js          synthesised beeps and tape noises
    tapes/            one animation per game, plus reels.js (the fallback)
  learn/              Why Not That, its own installable app (see below)
tools/
  check.mjs           catalogue, tape, lesson and offline-shell checks
  fit-screens.mjs     Why Not That: every screen fits a phone (Playwright)
  make-icons.mjs      draws both apps' icons with the deck's own font
```

## Why Not That

A study app on the deck, at `…/mnbglibrary/learn/`. It installs on its own
too. Each session is 12–15 minutes on one realistic problem: a gut call
before any teaching, then decisions, estimates, flaws to spot in designs and
code, and a constraint that changes halfway. Progress saves after every step.

**Every screen fits the phone; nothing scrolls.** A step is one screen: the
question, and once answered a short feedback panel. Tapping any option then
shows why it's right or wrong. Lesson fields have word budgets (checked by
`tools/check.mjs`), and on a screen too small for a step the app shrinks the
type slightly rather than scroll.

- **Today**: the next session, the rest of the week, cards due, the streak.
- **Map**: one week per screen, with a toggle between two paths:
  - **ML engineer** (the default): 9 weeks on how models compute, memory and
    number formats, GPU performance, parallelism, experiments, post-training,
    inference and safety research, with the algorithms practice alongside.
  - **Applied AI engineer**: 14 weeks on LLMs, prompting, RAG, agents,
    evals and cloud systems. The capstone, Ask the Docs, is built in stages
    along the way.

  Both paths draw on one pool of 78 sessions, so a session finished on one
  counts on the other. Sessions without a lesson file show as "soon".
- **Review**: each finished session adds cards that come back at growing
  intervals (1, 3, 7, 16, 35, 80 days).
- **Book**: every "choose this over that, when, because" from finished
  sessions, one per screen, exportable as Markdown with the capstone's design
  doc.
- **Ask Claude**: on any graded step, Claude says what holds up, names the
  biggest gap and asks one follow-up. Without a key it copies a ready prompt
  for claude.ai; with an Anthropic API key (Settings, stored only on the
  device) it replies in the app, one short turn per screen.

Progress lives in the browser's local storage; Settings exports and imports
it as a file.

### Writing a lesson

A lesson is a plain-text file in `web/learn/content/sessions/`, listed by
`file` in `content/curriculum.json`, whose `paths` put sessions into weeks
(a session can sit on more than one path, and every session must be on at
least one). Front matter, then blocks:

```
id: a-hashing
title: What do I need to look up fast?
track: algo
minutes: 12
summary: One line for the map.
goal: Shown on the session's front page (repeat for more)

::: brief
The scenario, in Markdown. Always first.
:::

::: choice twist="Optional: a constraint that just changed"
The question.
[x] The best option
  -> Why it's right.
[~] Defensible, but not the best
  -> Why.
[ ] A wrong option
  -> Why not.
---
Shown after answering.
:::
```

| Block | What it is | Items |
|---|---|---|
| `brief`, `read` | Markdown | none |
| `cold` | a gut answer before teaching, revisited at the end | `[ ]` options; text after `---` is shown in the recap |
| `choice` | pick one | one `[x]`, any `[~]` and `[ ]` |
| `reasons` | pick every statement that belongs | `[x]` belongs, `[~]` true but optional, `[!]` trap, `[o]` beside the point |
| `estimate` | a number, scored by ratio | header `answer=… unit="…" tol=…` (within `tol`× is right, `tol²`× close) |
| `order` | tap items into order | `[1]`, `[2]`, … in the correct order (shown shuffled) |
| `flaw` | tap the bad lines | `[ ]` fine, `[!]` flawed; `lang=python` shows them as code |
| `decision` | a Decision Book entry | `choose:`, `over:`, `when:`, `because:` lines |
| `card` | a review card | like `choice` |
| `build` | "At the keyboard": code to write from a blank file, away from the phone; marked built or later, not graded | Markdown |
| `deeper`, `doc` | further reading; a capstone design-doc section | Markdown |

Items start at the beginning of a line; `  -> ` on the next, indented line
starts the explanation. Write options in whatever order reads best: choices,
reasons, orderings and cards are shown shuffled. `node tools/check.mjs`
parses every lesson and reports mistakes with line numbers (`--learn` skips
the slow tape check).

Write for a phone screen. One idea per `read`, a question in a sentence or
two, options of a line or so, a reason in one sentence. The checker enforces
budgets per field (see `BUDGET` in `tools/check.mjs`): about 70 words for a
brief or read, 35 for a question, 18 per option, 28 per reason, at most four
options to a choice and six to a list, ten lines of code of up to 42
characters in a `flaw` and 38 in a `read`. `node tools/fit-screens.mjs` (needs Playwright) then opens every
step in every answered state at three phone sizes and fails if anything
would have to scroll; `--shots DIR` saves a screenshot of each.

When the app's code or styles change, bump `VERSION` in `web/learn/sw.js` so
installed copies pick it up. New or edited lessons don't need it: lessons and
the curriculum are fetched network-first.

## Deploy

1. In the repo's **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Push to `main`. [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)
   runs the checks and publishes `web/` to
   `https://manubolgia.github.io/mnbglibrary/`.

Open that on the phone and add it to the home screen: on iPhone, **Share →
Add to Home Screen**; on Android, the **Install** button on the deck.

## Running locally

The library expects the games to be its siblings, the way Pages serves them.
Put the checkouts side by side under one folder, the way Pages lays them out,
and serve that folder:

```
site/
  mnbglibrary/      -> mnbglibrary/web
  6nimmt/           -> 6nimmt/web
  Mnbg-road/        -> Mnbg-road/web
  manubolgia-duel/  -> manubolgia-duel
  MnbGold/          -> MnbGold/dist   (after npm run build with BASE_PATH=/MnbGold/)
  mnbg-papergames/  -> mnbg-papergames/web
  Frame-feud/       -> Frame-feud/client/dist   (after npm run build)
  Robot-fight/      -> Robot-fight/dist   (after npm run build)
  Final-player/     -> Final-player/dist   (after npm run build)
```

```sh
npx http-server site -c-1
# open http://localhost:8080/mnbglibrary/
```
