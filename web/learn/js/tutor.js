// Talking an answer through with Claude.
//
// Two ways, both optional:
//   - no key: the app writes the prompt, copies it, and opens claude.ai so
//     the learner pastes it into their own Claude;
//   - with an API key (Settings): the app asks the Claude API directly, from
//     the browser. The key never leaves this device except to api.anthropic.com.
//
// This is a static page with no build step, so it calls the Messages API over
// plain fetch rather than bundling the SDK.

import { settings } from './store.js';

export const MODEL = 'claude-opus-5-5';
const API = 'https://api.anthropic.com/v1/messages';

export const SYSTEM = `You are a demanding but kind tutor inside "Why Not That", a study app for an engineer preparing for Forward Deployed Engineer and ML Engineer interviews at frontier AI labs. They hold a master's in AI (mostly computer vision, comfortable with transformers, attention and BERT) and want to train judgement: the why behind technical decisions, the trade-offs, what would change the answer. Implementation will be done by coding agents, so focus on reasoning, not syntax.

You are shown one exercise from a lesson and what the learner chose. The app shows your reply on a phone screen that does not scroll, so keep it under 90 words:
1. One sentence on what their reasoning gets right, specifically.
2. The single most important gap or misconception, in one or two sentences.
3. One probing follow-up question (a changed constraint, a failure mode, a number to estimate). Ask it and stop; don't answer it.
No headings, no preamble, no lists longer than three items. Code only if it is one or two lines. When they reply, keep going the same way, at the same length.`;

export function hasKey() {
  return Boolean(settings().apiKey);
}

// The text sent as the learner's first message, built from the exercise.
export function promptFor(lesson, step, summary) {
  const parts = [
    `Lesson: ${lesson.title} (${lesson.summary})`,
    step.title ? `Exercise: ${step.title}` : '',
    step.twist ? `Constraint change: ${step.twist}` : '',
    `Question:\n${step.prompt || step.body || ''}`,
    `My answer:\n${summary || '(nothing yet)'}`,
    step.after ? `(For the tutor: the lesson's own explanation, which I may already have read)\n${step.after}` : '',
  ];
  return parts.filter(Boolean).join('\n\n');
}

export async function copyToClaude(text) {
  const full = `${SYSTEM}\n\n---\n\n${text}`;
  try {
    await navigator.clipboard.writeText(full);
    return true;
  } catch {
    return false;
  }
}

// messages: [{ role: 'user' | 'assistant', content: string }]
export async function ask(messages) {
  const key = settings().apiKey;
  if (!key) throw new Error('Add an API key in Settings first.');
  const body = (fallback) => ({
    model: MODEL,
    max_tokens: 8000,
    system: SYSTEM,
    messages,
    output_config: { effort: settings().effort || 'medium' },
    ...(fallback ? { fallbacks: 'default' } : {}),
  });
  const send = (fallback) =>
    fetch(API, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      },
      body: JSON.stringify(body(fallback)),
    });
  let res = await send(true);
  // If this account can't use server-side fallbacks, ask again without them.
  if (res.status === 400) {
    const err = await res.clone().json().catch(() => null);
    if (/fallback|beta/i.test(err?.error?.message || '')) res = await send(false);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401) throw new Error('The API key was refused. Check it in Settings.');
    if (res.status === 429) throw new Error('Rate limited. Wait a moment and try again.');
    throw new Error(msg);
  }
  if (data.stop_reason === 'refusal') throw new Error('Claude declined to answer this one.');
  const text = (data.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
  if (!text) throw new Error('Empty reply. Try again.');
  return text;
}
