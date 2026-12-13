// Why Not That: a decision tree drawn one level at a time. At each node a
// question mark blinks, both branches appear, one is chosen and lights up
// while the other is crossed out, until the path reaches a star. Then the
// question the app is named after, and a fresh tree with new choices.

import { hash } from '../gfx.js';

const LEVELS = 4;
const DY = 5; // fine rows between levels
const STEP = 1.2; // seconds per level
const HOLD = 3; // seconds showing the finished path
const CYCLE = LEVELS * STEP + HOLD;

export default function create() {
  return (d, box, t, dt, big) => {
    const cycle = Math.floor(t / CYCLE);
    const u = t - cycle * CYCLE;
    // The path through the tree for this cycle: a node index per level.
    const path = [0];
    for (let l = 1; l < LEVELS; l++) path.push(path[l - 1] * 2 + (hash(cycle * 7.3 + l * 13.1) > 0.5 ? 1 : 0));
    const xAt = (l, i) => box.x + Math.round(((i + 0.5) / 2 ** l) * (box.w - 1));
    const yAt = (l) => box.y + l * DY;
    const blink = Math.sin(t * 9) > 0;

    for (let l = 0; l < LEVELS; l++) {
      const start = l * STEP;
      if (u < start) break;
      const p = path[l];
      const x0 = xAt(l, p);
      const y0 = yAt(l);
      const last = l === LEVELS - 1;
      // This level's node: a blinking question while deciding, then a dot.
      const deciding = !last && u < start + STEP;
      const node = last ? '★' : deciding ? (blink ? '?' : ' ') : '●';
      d.put(x0, y0, node, last ? 0.6 + 0.4 * Math.abs(Math.sin(t * 3)) : 1);
      if (last) continue;

      // Branches appear partway through the step, and one is chosen at its end.
      const grown = u - start - STEP * 0.35;
      if (grown < 0) continue;
      const chosen = u >= start + STEP ? path[l + 1] - p * 2 : -1;
      const xl = xAt(l + 1, p * 2);
      const xr = xAt(l + 1, p * 2 + 1);
      const yb = y0 + 2;
      const yc = yAt(l + 1);
      const reach = Math.min(1, grown / (STEP * 0.4));
      const lum = (side) => (chosen < 0 ? 0.35 : chosen === side ? 0.95 : 0.15);
      d.put(x0, y0 + 1, '│', chosen < 0 ? 0.5 : 0.95);
      const half = Math.round(((x0 - xl) * reach) | 0);
      for (let x = x0 - half; x <= x0 + half; x++) {
        if (x === x0) continue;
        const side = x < x0 ? 0 : 1;
        const end = side ? xr : xl;
        if ((side && x > xr) || (!side && x < xl)) continue;
        d.put(x, yb, x === end ? (side ? '┐' : '┌') : '─', lum(side));
      }
      d.put(x0, yb, '┴', chosen < 0 ? 0.5 : 0.95);
      if (reach < 1) continue;
      for (const [side, x] of [[0, xl], [1, xr]]) {
        for (let y = yb + 1; y < yc; y++) d.put(x, y, '│', lum(side));
        // The branch not taken.
        if (chosen >= 0 && chosen !== side) d.put(x, yc, '✕', 0.3);
        else if (chosen < 0) d.put(x, yc, '○', 0.35);
      }
    }

    const done = u > LEVELS * STEP - STEP * 0.5;
    if (done) {
      const s = 'WHY THIS, NOT THAT?';
      big.text(Math.floor((30 - s.length) / 2), 9, s, 0.55 + 0.45 * Math.min(1, (u - LEVELS * STEP + STEP * 0.5) * 2));
    } else {
      const dots = '.'.repeat(1 + (Math.floor(t * 2) % 3));
      big.text(0, 9, `THINKING${dots}`, 0.45);
    }
  };
}
