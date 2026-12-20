// Regression tests for calendar members, session recovery, path-safe IDs,
// memo/event separation, deleted events in get_updated_events, and the update notice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeTreeAPIClient } from '../.test-dist/client/api.js';
import { createDeleteEventTool } from '../.test-dist/tools/event-crud-tools.js';
import { createUpdateMemoTool, createDeleteMemoTool } from '../.test-dist/tools/memo-tools.js';
import { createGetEventsTool, createGetUpdatedEventsTool } from '../.test-dist/tools/event-tools.js';
import { createGetCalendarLabelsTool } from '../.test-dist/tools/calendar-metadata-tools.js';
import { SERVER_VERSION } from '../.test-dist/config/config.js';
import { isNewerVersion, fetchNewerVersion, formatUpdateNotice } from '../.test-dist/utils/update-check.js';
import { registerTools, toolResult } from '../.test-dist/tools/index.js';
import { readFileSync } from 'node:fs';

function makeEvent(overrides = {}) {
  return {
    id: overrides.uuid ?? 'event-1',
    uuid: overrides.uuid ?? 'event-1',
    calendar_id: 123,
    title: 'event',
    all_day: false,
    start_at: 1,
    end_at: 2,
    start_timezone: 'UTC',
    end_timezone: 'UTC',
    category: 1,
    label_id: 1,
    alerts: [],
    recurrences: [],
    attendees: [],
    attachment: null,
    created_at: 1,
    updated_at: 2,
    ...overrides,
  };
}

function httpError(status) {
  const error = new Error(`HTTP ${status}`);
  error.statusCode = status;
  return error;
}

function timeTreeError(status, code) {
  const error = httpError(status);
  error.response = JSON.stringify({ error: { code, message: 'failed to api request', params: {} } });
  return error;
}

function makeClient(http, auth = {}) {
  return new TimeTreeAPIClient({
    isAuthenticated: () => true,
    authenticate: async () => {},
    getHttpClient: () => http,
    ...auth,
  });
}

async function callTool(client, name, args = {}) {
  const tool = registerTools(client).find((candidate) => candidate.name === name);
  const result = toolResult(tool, await tool.handler(args));
  assert.notEqual(result.isError, true, result.content[0].text);
  return result.structuredContent;
}

test('list_calendars keeps active calendars when member names are null or missing', async () => {
  const client = makeClient({
    get: async () => ({
      calendars: [
        { id: 1, name: 'Work', calendar_users: [{ id: 10, user_id: 20, name: 'Alex', role: 1 }] },
        { id: 2, name: 'Team', calendar_users: [
          { id: 11, user_id: 21, name: null, role: 1 },
          { id: 12, user_id: 22 },
          { id: 13, user_id: 23, name: null, deactivated_at: 1 },
        ] },
        { id: 3, name: 'Old', deactivated_at: 1, calendar_users: [{ id: 14, user_id: 24, name: null }] },
      ],
    }),
  });

  const result = await callTool(client, 'list_calendars');
  assert.equal(result.total, 2);
  assert.deepEqual(result.calendars.map(({ id, users }) => ({ id, users })), [
    { id: '1', users: [{ name: 'Alex', role: 'owner' }] },
    { id: '2', users: [{ name: '', role: 'owner' }, { name: '', role: 'member' }] },
  ]);
});

test('get_calendar_members preserves IDs and roles for unnamed members and respects include_deactivated', async () => {
  const client = makeClient({
    get: async () => ({ calendar_users: [
      { id: 10, user_id: 20, name: null, role: 1 },
      { id: 11, user_id: 21, deactivated_at: 1 },
    ] }),
  });
  const active = { id: 10, user_id: 20, name: '', role: 'owner', is_active: true };
  const result = await callTool(client, 'get_calendar_members', { calendar_id: '1' });
  assert.deepEqual(result.members, [active]);

  const all = await callTool(client, 'get_calendar_members', { calendar_id: '1', include_deactivated: true });
  assert.deepEqual(all.members, [active, { id: 11, user_id: 21, name: '', role: 'member', is_active: false }]);
});

test('get_recent_activity keeps known names when another member has no name', async () => {
  const client = makeClient({
    get: async (url) => url.endsWith('/users')
      ? { calendar_users: [{ id: 10, user_id: 20, name: 'Alex' }, { id: 11, user_id: 21, name: null }] }
      : { events: [{ id: 'event-1', calendar_id: 1, activities: [
        { user_id: 20, updated_at: 2 }, { user_id: 21, updated_at: 1 },
      ] }] },
  });

  const result = await callTool(client, 'get_recent_activity', { calendar_id: '1' });
  assert.deepEqual(result.events[0].activities.map((activity) => activity.user_name), ['Alex', null]);
});

test('rejected session (400, code -493) triggers re-authentication and the call succeeds', async () => {
  let authCount = 0;
  let getCount = 0;
  const client = makeClient(
    {
      get: async () => {
        getCount += 1;
        // Server dropped the session: first call 401, after re-login it works.
        // TimeTree reports this as HTTP 400 with error code -493.
        if (authCount === 0) {
          const error = httpError(400);
          error.response = JSON.stringify({ error: { code: -493, message: 'failed to api request' } });
          throw error;
        }
        return { calendars: [{ id: 1, name: 'cal', deactivated_at: null }], chunk: false, since: 0 };
      },
    },
    {
      // Cookie is still in memory, so the local check keeps saying "authenticated".
      isAuthenticated: () => true,
      authenticate: async () => {
        authCount += 1;
      },
    }
  );

  const calendars = await client.getCalendars();
  assert.equal(calendars.length, 1);
  assert.ok(authCount >= 1, 'should have re-authenticated after 401');
  assert.ok(getCount >= 2);
});

test('other 400 errors do not trigger re-authentication', async () => {
  let authCount = 0;
  const client = makeClient(
    {
      get: async () => {
        const error = httpError(400);
        error.response = JSON.stringify({ error: { code: -425 } });
        throw error;
      },
    },
    { authenticate: async () => { authCount += 1; } }
  );

  await assert.rejects(client.getCalendars());
  assert.equal(authCount, 0);
});

// The events endpoint returns deleted events with deactivated_at (verified live);
// the full sync used by get_events omits them.
test('get_updated_events marks deleted events instead of showing them as live', async () => {
  const tool = createGetUpdatedEventsTool({
    getUpdatedEvents: async () => [
      makeEvent({ uuid: 'deleted', title: 'deleted', updated_at: 10, deactivated_at: 10 }),
    ],
  });

  const result = await tool.handler({ calendar_id: '123', updated_after: 1 });
  const [event] = JSON.parse(result.content[0].text).events;
  assert.equal(event.deleted, true);
  assert.equal(event.deleted_at, new Date(10).toISOString());
});

test('delete_event rejects path-traversal event_uuid', async () => {
  const requested = [];
  const client = makeClient({
    delete: async (url) => {
      requested.push(new URL(url).pathname);
      return {};
    },
    get: async () => ({}),
  });
  const tool = createDeleteEventTool(client);

  const result = await tool.handler({
    calendar_id: '123',
    event_uuid: '../../../v2/calendars/999/users/1',
  });

  assert.deepEqual(requested, [], `request escaped to: ${requested.join(', ')}`);
  assert.equal(result.isError, true);
  assert.match(JSON.parse(result.content[0].text).message, /Invalid identifier/);
});

test('update_memo refuses to convert a regular event into a memo', async () => {
  const puts = [];
  const regularEvent = makeEvent({ uuid: 'evt-1', category: 1 });
  const client = makeClient({
    get: async () => ({ event: regularEvent }),
    put: async (url, body) => {
      puts.push(body);
      return { event: { ...regularEvent, ...body } };
    },
  });
  const tool = createUpdateMemoTool(client);

  const result = await tool.handler({ calendar_id: '123', memo_uuid: 'evt-1', title: 'renamed' });

  assert.deepEqual(puts, [], `sent PUT with category=${puts[0]?.category}`);
  assert.match(JSON.parse(result.content[0].text).message, /not a memo/);
});

test('delete_memo refuses to delete a regular event', async () => {
  const deletes = [];
  const regularEvent = makeEvent({ uuid: 'evt-1', category: 1 });
  const client = makeClient({
    get: async () => ({ event: regularEvent }),
    delete: async (url) => {
      deletes.push(url);
      return {};
    },
  });
  const tool = createDeleteMemoTool(client);

  await tool.handler({ calendar_id: '123', memo_uuid: 'evt-1' });

  assert.deepEqual(deletes, [], 'regular event was deleted through delete_memo');
});

test('update_memo still updates real memos', async () => {
  const puts = [];
  const memo = makeEvent({ uuid: 'memo-1', category: 2 });
  const client = makeClient({
    get: async () => ({ event: memo }),
    put: async (url, body) => {
      puts.push(body);
      return { event: { ...memo, ...body } };
    },
  });

  const result = await createUpdateMemoTool(client).handler({ calendar_id: '123', memo_uuid: 'memo-1', title: 'renamed' });

  assert.equal(puts.length, 1);
  assert.equal(JSON.parse(result.content[0].text).success, true);
});

test('concurrent first calls share a single sign-in', async () => {
  let signedIn = false;
  let authCount = 0;
  const client = makeClient(
    { get: async () => ({ calendars: [], chunk: false, since: 0 }) },
    {
      isAuthenticated: () => signedIn,
      authenticate: async () => {
        authCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        signedIn = true;
      },
    }
  );

  await Promise.all([client.getCalendars(), client.getCalendars()]);
  assert.equal(authCount, 1);
});

test('SERVER_VERSION matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(SERVER_VERSION, pkg.version);
});

test('mcpb manifest version and tool list match the server', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('../mcpb/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.version, pkg.version);
  const serverTools = registerTools({}).map((tool) => tool.name).sort();
  assert.deepEqual(manifest.tools.map((tool) => tool.name).sort(), serverTools);
});

test('update notice points .mcpb installs at the release download', () => {
  const mcpb = formatUpdateNotice('0.3.0', '0.4.0', 'mcpb');
  assert.match(mcpb, /releases\/latest/);
  assert.doesNotMatch(mcpb, /git pull/);

  const git = formatUpdateNotice('0.3.0', '0.4.0', undefined);
  assert.match(git, /git pull origin main/);
  assert.doesNotMatch(git, /releases/);
});

test('isNewerVersion compares x.y.z numerically', () => {
  assert.equal(isNewerVersion('0.10.0', '0.9.9'), true);
  assert.equal(isNewerVersion('0.3.0', '0.3.0'), false);
  assert.equal(isNewerVersion('0.2.9', '0.3.0'), false);
  assert.equal(isNewerVersion('1.0.0', '0.9.0'), true);
});

test('fetchNewerVersion returns the newer version and ignores failures', async () => {
  const respond = (body, ok = true) => async () => ({ ok, json: async () => body });

  assert.equal(await fetchNewerVersion('0.3.0', respond({ version: '0.4.0' })), '0.4.0');
  assert.equal(await fetchNewerVersion('0.3.0', respond({ version: '0.3.0' })), null);
  assert.equal(await fetchNewerVersion('0.3.0', respond({}, false)), null);
  assert.equal(
    await fetchNewerVersion('0.3.0', async () => {
      throw new Error('offline');
    }),
    null
  );
});

test('rejected CSRF token (422, code -1) triggers re-authentication and a retry', async () => {
  let authCount = 0;
  const posts = [];
  const client = makeClient(
    {
      post: async (url, body) => {
        posts.push(body);
        if (authCount === 0) throw timeTreeError(422, -1);
        return { event: makeEvent({ uuid: 'created', title: body.title }) };
      },
    },
    { authenticate: async () => { authCount += 1; } }
  );

  const event = await client.createEvent('123', {
    title: 'retry me', all_day: false, start_at: 1, end_at: 2, start_timezone: 'UTC', end_timezone: 'UTC',
  });
  assert.equal(event.uuid, 'created');
  assert.equal(authCount, 1);
  assert.equal(posts.length, 2);
});

test('unknown calendar (400, code -425) is reported as an invalid calendar', async () => {
  const client = makeClient({ get: async () => { throw timeTreeError(400, -425); } });
  const result = await createGetCalendarLabelsTool(client).handler({ calendar_id: '1' });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /Invalid calendar|Calendar not found/);
});

test('delete_event reports a missing event (400, code -403) without sending DELETE', async () => {
  const deletes = [];
  const client = makeClient({
    get: async () => { throw timeTreeError(400, -403); },
    delete: async (url) => { deletes.push(url); return {}; },
  });

  const result = await createDeleteEventTool(client).handler({ calendar_id: '123', event_uuid: 'gone' });
  assert.equal(result.isError, true);
  assert.deepEqual(deletes, []);
  assert.match(result.content[0].text, /not found/i);
});

for (const [label, failure] of [
  ['server error', () => httpError(500)],
  ['timeout', () => new Error('Request timeout after 60000ms')],
  ['unknown calendar', () => timeTreeError(400, -425)],
]) {
  test(`deleteEvent does not resend the DELETE after a ${label}`, async () => {
    let deleteCount = 0;
    const client = makeClient({
      get: async () => ({ event: makeEvent({ uuid: 'event-1' }) }),
      delete: async () => { deleteCount += 1; throw failure(); },
    });

    await assert.rejects(client.deleteEvent('123', 'event-1'));
    assert.equal(deleteCount, 1);
  });
}

test('getUpdatedEvents reads the feed from cursor 0, follows chunks, and filters by updated_at', async () => {
  const urls = [];
  const client = makeClient({
    get: async (url) => {
      urls.push(url);
      if (url.endsWith('since=0')) {
        return {
          chunk: true,
          since: 200,
          events: [makeEvent({ uuid: 'old', updated_at: 50 }), makeEvent({ uuid: 'a', updated_at: 150 })],
        };
      }
      return { chunk: false, since: 300, events: [makeEvent({ uuid: 'b', updated_at: 250 })] };
    },
  });

  const events = await client.getUpdatedEvents('123', 100);
  assert.deepEqual(events.map((event) => event.uuid), ['a', 'b']);
  // `since` is a sync cursor, not a date: start from 0 and filter by updated_at.
  assert.ok(urls[0].endsWith('/calendar/123/events?since=0'));
  assert.ok(urls[1].endsWith('/calendar/123/events?since=200'));
});

test('event output reads the URL TimeTree stores in the attachment', async () => {
  const tool = createGetEventsTool({
    getEventsByCalendar: async () => [makeEvent({ attachment: { url: 'https://example.com/doc', checklist: [] } })],
  });
  const [event] = JSON.parse((await tool.handler({ calendar_id: '123' })).content[0].text).events;
  assert.equal(event.url, 'https://example.com/doc');
});

test('sign-in goes through the rate limiter', async () => {
  let limited = 0;
  const client = makeClient(
    { get: async () => ({ calendars: [], chunk: false, since: 0 }) },
    { isAuthenticated: () => false, authenticate: async () => {} }
  );
  const original = client.rateLimiter.executeWithRetry.bind(client.rateLimiter);
  client.rateLimiter.executeWithRetry = (fn) => {
    limited += 1;
    return original(fn);
  };

  await client.getCalendars();
  assert.equal(limited, 2, 'expected one limited call for sign-in and one for the request');
});

function pagedClient(pages) {
  const cursors = [];
  const client = makeClient({
    get: async (url) => {
      const since = Number(new URL(url).searchParams.get('since'));
      cursors.push(since);
      const page = pages[since];
      if (!page) throw new Error(`unexpected since=${since}`);
      return page;
    },
  });
  return { client, cursors };
}

test('event sync follows a decreasing cursor (newest chunk first)', async () => {
  const { client, cursors } = pagedClient({
    0: { chunk: true, since: 800, events: [makeEvent({ uuid: 'a', updated_at: 900 }), makeEvent({ uuid: 'b', updated_at: 800 })] },
    800: { chunk: true, since: 600, events: [makeEvent({ uuid: 'c', updated_at: 700 }), makeEvent({ uuid: 'd', updated_at: 600 })] },
    600: { chunk: false, since: 500, events: [makeEvent({ uuid: 'e', updated_at: 500 })] },
  });

  const events = await client.getEventsByCalendar('123');

  assert.deepEqual(cursors, [0, 800, 600]);
  assert.deepEqual(events.map((event) => event.uuid), ['a', 'b', 'c', 'd', 'e']);
});

test('event paging keeps one entry per uuid when chunks overlap', async () => {
  const { client } = pagedClient({
    0: { chunk: true, since: 800, events: [makeEvent({ uuid: 'a', updated_at: 900 }), makeEvent({ uuid: 'b', updated_at: 800 })] },
    800: { chunk: false, since: 700, events: [makeEvent({ uuid: 'b', updated_at: 800 }), makeEvent({ uuid: 'c', updated_at: 700 })] },
  });

  const events = await client.getEventsByCalendar('123');

  assert.deepEqual(events.map((event) => event.uuid), ['a', 'b', 'c']);
});

test('event paging fails instead of returning a partial list when the cursor repeats', async () => {
  const { client, cursors } = pagedClient({
    0: { chunk: true, since: 800, events: [makeEvent({ uuid: 'a', updated_at: 900 })] },
    800: { chunk: true, since: 700, events: [makeEvent({ uuid: 'b', updated_at: 800 })] },
    700: { chunk: true, since: 800, events: [makeEvent({ uuid: 'c', updated_at: 700 })] },
  });

  await assert.rejects(client.getEventsByCalendar('123'), /cursor 800 repeated/);
  assert.deepEqual(cursors, [0, 800, 700]);
});

test('event paging fails instead of returning a partial list after the page limit', async () => {
  let calls = 0;
  const client = makeClient({
    get: async (url) => {
      calls += 1;
      const since = Number(new URL(url).searchParams.get('since'));
      return { chunk: true, since: since + 1, events: [makeEvent({ uuid: `e${since}` })] };
    },
  });

  await assert.rejects(client.getEventsByCalendar('123'), /no last chunk after 200 pages/);
  assert.equal(calls, 200);
});
