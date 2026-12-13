// The wordmark, drawn as glowing dots with the tape deck's own font.

import { glyph, CELL_W, CELL_H } from '../../js/font.js';

const WORD = 'WHY NOT THAT?';

export function drawLogo(canvas) {
  if (!canvas) return;
  const pitch = 2.6;
  const cols = WORD.length * CELL_W - 1;
  const rows = CELL_H - 1;
  const ratio = window.devicePixelRatio || 1;
  const w = Math.ceil(cols * pitch);
  const hgt = Math.ceil(rows * pitch);
  canvas.width = w * ratio;
  canvas.height = hgt * ratio;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${hgt}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const css = getComputedStyle(document.documentElement);
  const lit = css.getPropertyValue('--accent').trim() || '#ffb347';
  const dim = css.getPropertyValue('--dot-off').trim() || 'rgba(255,179,71,0.08)';
  [...WORD].forEach((ch, n) => {
    const bits = glyph(ch);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < CELL_W - 1; x++) {
        const on = bits[y * CELL_W + x];
        ctx.fillStyle = on ? lit : dim;
        ctx.shadowColor = on ? lit : 'transparent';
        ctx.shadowBlur = on ? 3 : 0;
        ctx.beginPath();
        ctx.arc((n * CELL_W + x + 0.5) * pitch, (y + 0.5) * pitch, pitch * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}
