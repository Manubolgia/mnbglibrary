// The "Talk it through" sheet that slides up over a step.

import { h, mdEl, toast } from './ui.js';
import { ask, copyToClaude, hasKey, promptFor } from './tutor.js';

export function openTutor(lesson, step, summary) {
  const first = promptFor(lesson, step, summary);
  const close = () => {
    sheet.classList.remove('on');
    setTimeout(() => shade.remove(), 250);
  };
  const shade = h('div', { class: 'shade', onclick: (e) => e.target === shade && close() });
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Talk it through with Claude' });
  const head = h('header', {}, h('b', {}, '✦ Talk it through'), h('button', { class: 'icon', 'aria-label': 'Close', onclick: close }, '✕'));
  sheet.append(head);
  shade.append(sheet);
  document.body.append(shade);
  requestAnimationFrame(() => sheet.classList.add('on'));

  if (!hasKey()) {
    sheet.append(
      mdEl(
        'Claude will look at your answer, say what holds up, name the biggest gap, and ask you one question to push you further.\n\n' +
          '**Copy** puts the tutor instructions and your answer on the clipboard and opens Claude. Paste it into a new chat there.\n\n' +
          'To do this inside the app instead, add an Anthropic API key in **Settings**.',
      ),
      h(
        'button',
        {
          class: 'primary wide',
          onclick: async () => {
            const ok = await copyToClaude(first);
            toast(ok ? 'Copied. Paste it into Claude.' : 'Copy failed: select the text below instead.');
            if (ok) window.open('https://claude.ai/new', '_blank', 'noopener');
          },
        },
        'Copy and open Claude',
      ),
      h('details', { class: 'others' }, h('summary', {}, 'What gets copied'), h('pre', { class: 'code' }, first)),
    );
    return;
  }

  const messages = [{ role: 'user', content: first }];
  const log = h('div', { class: 'chat' });
  log.append(h('details', { class: 'others' }, h('summary', {}, 'Your answer, as sent'), h('pre', { class: 'code' }, first)));
  const input = h('textarea', { rows: 2, placeholder: 'Answer the question, or push back…' });
  const send = h('button', { class: 'primary', onclick: () => turn(input.value) }, 'Send');
  const form = h('div', { class: 'reply' }, input, send);
  sheet.append(log, form);

  async function turn(text) {
    if (!text.trim() || send.disabled) return;
    messages.push({ role: 'user', content: text.trim() });
    log.append(h('div', { class: 'msg me' }, text.trim()));
    input.value = '';
    const wait = h('div', { class: 'msg claude thinking' }, 'Thinking…');
    log.append(wait);
    send.disabled = true;
    wait.scrollIntoView({ block: 'end', behavior: 'smooth' });
    try {
      const reply = await ask(messages);
      messages.push({ role: 'assistant', content: reply });
      wait.replaceWith(h('div', { class: 'msg claude' }, mdEl(reply)));
    } catch (err) {
      // Drop the unanswered turn so the conversation stays well formed.
      messages.pop();
      wait.replaceWith(h('div', { class: 'msg error' }, String(err.message || err)));
    } finally {
      send.disabled = false;
      log.lastElementChild?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }
  // The first turn is the answer itself.
  turnFirst();
  async function turnFirst() {
    const wait = h('div', { class: 'msg claude thinking' }, 'Reading your answer…');
    log.append(wait);
    send.disabled = true;
    try {
      const reply = await ask(messages);
      messages.push({ role: 'assistant', content: reply });
      wait.replaceWith(h('div', { class: 'msg claude' }, mdEl(reply)));
    } catch (err) {
      wait.replaceWith(h('div', { class: 'msg error' }, String(err.message || err)));
    } finally {
      send.disabled = false;
    }
  }
}
