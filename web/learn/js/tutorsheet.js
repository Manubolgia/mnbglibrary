// "Ask Claude": a sheet over the step. Like every screen in the app it never
// scrolls, so it shows one turn at a time: Claude's latest reply, with ‹ ›
// to look back through earlier turns, and the reply box under it.

import { h, mdEl, toast, autofit } from './ui.js';
import { ask, copyToClaude, hasKey, promptFor } from './tutor.js';

export function openTutor(lesson, step, summary) {
  const first = promptFor(lesson, step, summary);
  const close = () => {
    sheet.classList.remove('on');
    setTimeout(() => shade.remove(), 250);
  };
  const shade = h('div', { class: 'shade', onclick: (e) => e.target === shade && close() });
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Ask Claude' });
  const pos = h('span', { class: 'count' });
  const head = h('header', {}, h('b', {}, '✦ Ask Claude'), pos, h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '✕'));
  const view = h('div', { class: 'stage' });
  sheet.append(head, view);
  shade.append(sheet);
  document.body.append(shade);
  requestAnimationFrame(() => sheet.classList.add('on'));
  autofit(view);

  if (!hasKey()) {
    view.append(
      mdEl(
        'Claude reads your answer, says what holds up, names the biggest gap, and asks one question that pushes further.\n\n' +
          '**Copy** puts the tutor brief and your answer on the clipboard and opens claude.ai: paste it into a new chat.\n\n' +
          'Add an API key in Settings to get the reply here instead.',
      ),
    );
    sheet.append(
      h(
        'button',
        {
          class: 'primary wide',
          onclick: async () => {
            const ok = await copyToClaude(first);
            toast(ok ? 'Copied. Paste it into Claude.' : 'Copy failed. Check clipboard permissions.');
            if (ok) window.open('https://claude.ai/new', '_blank', 'noopener');
          },
        },
        'Copy and open Claude',
      ),
    );
    return;
  }

  // turns: [{ me, claude }] — the first "me" is the exercise itself.
  const messages = [{ role: 'user', content: first }];
  const turns = [{ me: null, claude: null }];
  let at = 0;
  const input = h('textarea', { rows: 2, placeholder: 'Answer, or push back…' });
  const send = h('button', { class: 'primary', onclick: () => turn(input.value) }, 'Send');
  const nav = (d) => {
    at = Math.max(0, Math.min(turns.length - 1, at + d));
    show();
  };
  const back = h('button', { class: 'icon', 'aria-label': 'Earlier', onclick: () => nav(-1) }, '‹');
  const fwd = h('button', { class: 'icon', 'aria-label': 'Later', onclick: () => nav(1) }, '›');
  sheet.append(h('div', { class: 'reply' }, back, input, send, fwd));

  function show() {
    const t = turns[at];
    pos.textContent = turns.length > 1 ? `${at + 1} / ${turns.length}` : '';
    back.disabled = at === 0;
    fwd.disabled = at === turns.length - 1;
    view.replaceChildren(
      t.me ? h('div', { class: 'msg me' }, t.me) : null,
      t.claude === null
        ? h('div', { class: 'msg claude thinking' }, at === 0 ? 'Reading your answer…' : 'Thinking…')
        : t.error
          ? h('div', { class: 'msg error' }, t.error)
          : h('div', { class: 'msg claude' }, mdEl(t.claude)),
    );
  }

  async function run(t) {
    send.disabled = true;
    show();
    try {
      t.claude = await ask(messages);
      messages.push({ role: 'assistant', content: t.claude });
    } catch (err) {
      // Drop the unanswered turn so the conversation stays well formed.
      if (messages.length > 1) messages.pop();
      t.claude = '';
      t.error = String(err.message || err);
    } finally {
      send.disabled = false;
      show();
    }
  }

  function turn(text) {
    if (!text.trim() || send.disabled) return;
    messages.push({ role: 'user', content: text.trim() });
    turns.push({ me: text.trim(), claude: null });
    at = turns.length - 1;
    input.value = '';
    run(turns[at]);
  }

  run(turns[0]);
}
