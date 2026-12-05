import test from 'node:test';
import assert from 'node:assert/strict';
import { getPrompt, listPrompts } from '../.test-dist/tools/prompts.js';

test('prompts are listed without their builders', () => {
  const prompts = listPrompts();
  assert.deepEqual(prompts.map((p) => p.name), ['weekly_briefing', 'find_free_time']);
  for (const prompt of prompts) assert.equal('build' in prompt, false);
});

test('weekly_briefing defaults to this week on all calendars and reads only', () => {
  const text = getPrompt('weekly_briefing').messages[0].content.text;
  assert.match(text, /briefing of this week .* from all my calendars/);
  assert.match(text, /start_after one day before the week .* keep only events that overlap the week/);
  assert.match(text, /Do not create, change, or delete/);
  assert.match(getPrompt('weekly_briefing', { week: 'Next', calendar: 'Family' }).messages[0].content.text, /next week .* "Family"/);
});

test('find_free_time needs a duration and fills in defaults', () => {
  assert.throws(() => getPrompt('find_free_time'), /Missing required argument: duration/);
  assert.throws(() => getPrompt('find_free_time', { duration: ' ' }), /duration/);
  const text = getPrompt('find_free_time', { duration: '1 hour' }).messages[0].content.text;
  assert.match(text, /at least 1 hour in the next 7 days, within 09:00-18:00 on weekdays/);
  assert.throws(() => getPrompt('nope'), /Unknown prompt: nope/);
});
