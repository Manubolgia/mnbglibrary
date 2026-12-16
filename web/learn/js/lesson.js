// Lesson files: plain text, one per session, written to be pleasant to author.
//
//   id: t1-hashing            front matter, key: value (goal may repeat)
//   title: ...
//
//   ::: choice twist="..."    a block: type plus attributes
//   Prompt in markdown.
//   [x] the best option       items: [x] right / key, [ ] wrong,
//     -> why it is right        [~] fine but not the point, [!] trap,
//   [ ] another option          [o] true but off topic, [1] [2] .. order
//     -> why not
//   ---                       then what to show once answered
//   Explanation in markdown.
//   :::
//
// The parser runs in the browser and in node (tools/check.mjs).

const ITEM = /^\[(x| |~|!|o|\d+)\] ?(.*)$/;
const ITEMS = new Set(['choice', 'cold', 'reasons', 'order', 'flaw', 'card']);
const SPLIT = new Set([...ITEMS, 'estimate']);
const KINDS = { x: 'key', ' ': 'wrong', '~': 'fine', '!': 'trap', o: 'off' };
export const STEP_TYPES = ['brief', 'read', 'cold', 'choice', 'reasons', 'estimate', 'order', 'flaw', 'build'];
const EXTRA = ['decision', 'card', 'deeper', 'doc'];

function attrs(s) {
  const out = {};
  for (const m of s.matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/g)) out[m[1]] = m[2] ?? m[3];
  return out;
}

function trimBlock(lines) {
  const s = lines.join('\n');
  return s.replace(/^\s*\n/, '').replace(/\s+$/, '');
}

function parseBlock(type, attr, lines, errors, where) {
  const block = { type, ...attr };
  if (type === 'decision') {
    let key = null;
    for (const line of lines) {
      const m = line.match(/^(\w+):\s*(.*)$/);
      if (m) {
        key = m[1];
        block[key] = m[2];
      } else if (key && line.trim()) block[key] += ' ' + line.trim();
    }
    for (const k of ['choose', 'over', 'when', 'because']) if (!block[k]) errors.push(`${where}: decision needs "${k}"`);
    return block;
  }
  if (!SPLIT.has(type)) {
    block.body = trimBlock(lines);
    return block;
  }
  const prompt = [];
  const after = [];
  const items = [];
  let part = 'prompt';
  let item = null;
  for (const line of lines) {
    if (line === '---') {
      part = 'after';
      item = null;
      continue;
    }
    if (part === 'after') {
      after.push(line);
      continue;
    }
    const m = ITEMS.has(type) ? line.match(ITEM) : null;
    if (m) {
      item = { mark: m[1], text: m[2], why: '' };
      items.push(item);
      part = 'items';
      continue;
    }
    if (part === 'items') {
      if (!line.trim()) continue;
      const t = line.trim();
      if (t.startsWith('-> ')) {
        item.whyOpen = true;
        item.why = t.slice(3);
      } else if (item.whyOpen) item.why += ' ' + t;
      else item.text += ' ' + t;
      continue;
    }
    prompt.push(line);
  }
  block.prompt = trimBlock(prompt);
  block.after = trimBlock(after);
  block.items = items.map(({ mark, text, why }) =>
    /\d/.test(mark) ? { pos: Number(mark), text, why } : { kind: KINDS[mark], text, why },
  );
  // Checks per type.
  const n = (k) => block.items.filter((i) => i.kind === k).length;
  if (type === 'choice' || type === 'card') {
    if (n('key') !== 1) errors.push(`${where}: ${type} needs exactly one [x] (has ${n('key')})`);
    if (block.items.length < 2) errors.push(`${where}: ${type} needs options`);
  }
  if (type === 'reasons') {
    if (n('key') < 2) errors.push(`${where}: reasons needs at least two [x]`);
    if (n('trap') + n('wrong') < 2) errors.push(`${where}: reasons needs at least two [!] traps`);
  }
  if (type === 'flaw' && !block.items.some((i) => i.kind === 'trap')) errors.push(`${where}: flaw needs a [!] line`);
  if (type === 'order') {
    const pos = block.items.map((i) => i.pos);
    if (pos.some((p) => !p) || pos.join() !== pos.map((_, i) => i + 1).join())
      errors.push(`${where}: order items must be [1], [2], ... in order`);
  }
  if (type === 'estimate') {
    block.answer = Number(block.answer);
    block.tol = Number(block.tol || 2);
    if (!Number.isFinite(block.answer) || block.answer <= 0) errors.push(`${where}: estimate needs answer=<positive number>`);
  }
  if (!block.prompt && type !== 'flaw') errors.push(`${where}: ${type} has no prompt`);
  return block;
}

export function parseLesson(text, name = 'lesson') {
  const errors = [];
  const lesson = { goals: [], steps: [], decisions: [], cards: [], deeper: '', doc: '' };
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  // Front matter: everything before the first block.
  for (; i < lines.length && !lines[i].startsWith(':::'); i++) {
    const m = lines[i].match(/^(\w+):\s*(.*)$/);
    if (!m) continue;
    if (m[1] === 'goal') lesson.goals.push(m[2]);
    else lesson[m[1]] = m[2];
  }
  if (lesson.minutes) lesson.minutes = Number(lesson.minutes);
  for (const k of ['id', 'title', 'track', 'minutes', 'summary']) if (!lesson[k]) errors.push(`${name}: missing "${k}"`);

  while (i < lines.length) {
    const head = lines[i].match(/^::: (\w+)(.*)$/);
    if (!head) {
      if (lines[i].trim()) errors.push(`${name}:${i + 1}: text outside a block: "${lines[i].slice(0, 40)}"`);
      i++;
      continue;
    }
    const start = i + 1;
    const body = [];
    for (i++; i < lines.length && lines[i] !== ':::'; i++) body.push(lines[i]);
    if (i >= lines.length) errors.push(`${name}:${start}: block "${head[1]}" never closed`);
    i++;
    const type = head[1];
    const where = `${name}:${start}`;
    if (!STEP_TYPES.includes(type) && !EXTRA.includes(type)) {
      errors.push(`${where}: unknown block "${type}"`);
      continue;
    }
    const block = parseBlock(type, attrs(head[2]), body, errors, where);
    if (type === 'decision') lesson.decisions.push(block);
    else if (type === 'card') lesson.cards.push(block);
    else if (type === 'deeper') lesson.deeper = block.body;
    else if (type === 'doc') lesson.doc = block.body;
    else lesson.steps.push(block);
  }
  if (!lesson.steps.length) errors.push(`${name}: no steps`);
  if (lesson.steps[0] && lesson.steps[0].type !== 'brief') errors.push(`${name}: the first block should be the brief`);
  return { lesson, errors };
}
