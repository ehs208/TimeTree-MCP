import test from 'node:test';
import assert from 'node:assert/strict';
import { isInputRequiredResult } from '@modelcontextprotocol/server';
import { confirmBeforeRunning, markConfirmed, supportsFormElicitation } from '../.test-dist/tools/confirmation.js';

const FORM = { elicitation: { form: {}, url: {} } };
const ARGS = { calendar_id: '123', event_uuid: 'event-1' };
const api = {
  getEvent: async () => ({ title: 'Dentist', all_day: false, start_at: Date.parse('2026-12-05T01:00:00Z'), start_timezone: 'Asia/Seoul' }),
  getCalendarVirtualUsers: async () => [{ uuid: 'vm-1', name: 'Grandma' }],
};
const answer = (action, content) => ({ confirm: { action, ...(content && { content }) } });

test('form elicitation is detected from the declared capability', () => {
  assert.equal(supportsFormElicitation(undefined), false);
  assert.equal(supportsFormElicitation({}), false);
  assert.equal(supportsFormElicitation({ elicitation: {} }), true);
  assert.equal(supportsFormElicitation({ elicitation: { url: {} } }), false);
  assert.equal(supportsFormElicitation(FORM), true);
});

test('tools run directly without elicitation, for safe tools, and when switched off', async (t) => {
  assert.equal(await confirmBeforeRunning(api, 'delete_event', ARGS, {}, undefined), undefined);
  assert.equal(await confirmBeforeRunning(api, 'get_events', ARGS, FORM, undefined), undefined);
  process.env.TIMETREE_CONFIRM_DESTRUCTIVE = 'false';
  t.after(() => delete process.env.TIMETREE_CONFIRM_DESTRUCTIVE);
  assert.equal(await confirmBeforeRunning(api, 'delete_event', ARGS, FORM, undefined), undefined);
});

test('the first call asks the user, naming the event in its own time zone', async () => {
  const result = await confirmBeforeRunning(api, 'delete_event', ARGS, FORM, undefined);
  assert.ok(isInputRequiredResult(result));
  const request = result.inputRequests.confirm;
  assert.equal(request.method, 'elicitation/create');
  assert.match(request.params.message, /^Delete the event "Dentist" \(2026-12-05 10:00\)\?/);
  assert.deepEqual(request.params.requestedSchema.required, ['confirm']);
});

test('every destructive tool has a prompt', async () => {
  const cases = {
    delete_event_occurrence: [{ ...ARGS, occurrence_start_at: '2026-12-05T01:00:00Z', scope: 'this_and_following' }, /and every later occurrence/],
    delete_memo: [{ calendar_id: '123', memo_uuid: 'm' }, /^Delete the memo "Dentist"/],
    delete_event_comment: [{ ...ARGS, comment_id: '9' }, /^Delete a comment on "Dentist"/],
    delete_virtual_member: [{ calendar_id: '123', virtual_member_uuid: 'vm-1' }, /"Grandma"/],
    update_calendar_labels: [{ calendar_id: '123', labels: [{ id: 3, name: 'Work' }] }, /label 3: name "Work"/],
  };
  for (const [name, [args, pattern]] of Object.entries(cases)) {
    const result = await confirmBeforeRunning(api, name, args, FORM, undefined);
    assert.match(result.inputRequests.confirm.params.message, pattern, name);
  }
});

test('only an accepted, ticked answer lets the tool run', async () => {
  assert.equal(await confirmBeforeRunning(api, 'delete_event', ARGS, FORM, answer('accept', { confirm: true })), 'confirmed');
  for (const responses of [answer('accept', { confirm: false }), answer('accept'), answer('decline'), answer('cancel')]) {
    const result = await confirmBeforeRunning(api, 'delete_event', ARGS, FORM, responses);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /nothing was changed/);
  }
});

test('a failed lookup still asks, and invalid arguments are left to the tool', async () => {
  const failing = { getEvent: async () => { throw new Error('offline'); } };
  const result = await confirmBeforeRunning(failing, 'delete_event', ARGS, FORM, undefined);
  assert.match(result.inputRequests.confirm.params.message, /^Delete the event this item\?/);
  assert.equal(await confirmBeforeRunning(api, 'delete_event', { calendar_id: '123' }, FORM, undefined), undefined);
});

test('a confirmed result says so inside its JSON, and errors are left alone', () => {
  const ok = { content: [{ type: 'text', text: JSON.stringify({ success: true, deleted_memo_uuid: 'm' }) }] };
  assert.deepEqual(JSON.parse(markConfirmed(ok).content[0].text), { success: true, deleted_memo_uuid: 'm', user_confirmed: true });
  const failed = { content: [{ type: 'text', text: '{"error":"x"}' }], isError: true };
  assert.equal(markConfirmed(failed), failed);
  const plain = { content: [{ type: 'text', text: 'not json' }] };
  assert.equal(markConfirmed(plain), plain);
});
