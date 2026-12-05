/**
 * MCP prompts: ready-made requests a user can pick in the client. Each one only reads the calendar.
 */

import { ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server';
import type { GetPromptResult, Prompt } from '@modelcontextprotocol/server';

type Args = Record<string, string | undefined>;

interface PromptDefinition extends Prompt {
  build: (args: Args) => string;
}

const scope = (calendar: string | undefined) =>
  calendar ? `the calendar named "${calendar}"` : 'all my calendars';

// get_events filters by start time with an exclusive lower bound, so fetch from a day earlier and keep overlaps.
const fetchStep = (period: string) =>
  `2. For each calendar, call get_events with start_after one day before ${period} and start_before at its end, as Unix milliseconds, so recurring events are expanded and events that began earlier are included. Then keep only events that overlap ${period}.`;

const READ_ONLY = 'Only read the calendar. Do not create, change, or delete anything unless I ask afterwards.';

const PROMPTS: PromptDefinition[] = [
  {
    name: 'weekly_briefing',
    title: 'Weekly briefing',
    description: 'Summarize the events of this week or next week, day by day.',
    arguments: [
      { name: 'week', description: '"this" (default) or "next"' },
      { name: 'calendar', description: 'Calendar name. Leave empty for all calendars.' },
    ],
    build: ({ week, calendar }) => {
      const which = week?.trim().toLowerCase() === 'next' ? 'next week' : 'this week';
      return [
        `Give me a briefing of ${which} (Monday to Sunday in my local time zone) from ${scope(calendar)} in TimeTree.`,
        '',
        '1. Call list_calendars to find the calendar IDs.',
        fetchStep('the week'),
        '3. Group the events by day. List all-day events first, then timed events with start and end time, title, calendar, and location.',
        '4. Point out overlapping events and busy days, then end with one line on what to prepare.',
        '',
        READ_ONLY,
      ].join('\n');
    },
  },
  {
    name: 'find_free_time',
    title: 'Find free time',
    description: 'Find free slots of a given length in the coming days.',
    arguments: [
      { name: 'duration', description: 'How long the slot must be, e.g. "1 hour" or "30 minutes"', required: true },
      { name: 'range', description: 'When to look, e.g. "next 7 days" (default) or "this Friday"' },
      { name: 'hours', description: 'Hours to search, e.g. "09:00-18:00 on weekdays" (default)' },
      { name: 'calendar', description: 'Calendar name. Leave empty to check all calendars.' },
    ],
    build: ({ duration, range, hours, calendar }) =>
      [
        `Find free time slots of at least ${duration} in ${range || 'the next 7 days'}, within ${hours || '09:00-18:00 on weekdays'} in my local time zone, checking ${scope(calendar)} in TimeTree.`,
        '',
        '1. Call list_calendars to find the calendar IDs.',
        fetchStep('the range'),
        '3. Treat timed events as busy. Do not treat all-day events as busy, but mention any that look like a day off or a trip.',
        '4. If you know my country, call get_holidays for the range and skip public holidays.',
        '5. List up to 5 free slots with date, start, and end, earliest first. If there are none, say which day comes closest.',
        '',
        READ_ONLY,
      ].join('\n'),
  },
];

export function listPrompts(): Prompt[] {
  return PROMPTS.map(({ build: _build, ...prompt }) => prompt);
}

/** Throws invalid params (-32602) for an unknown prompt or a missing required argument. */
export function getPrompt(name: string, args: Args = {}): GetPromptResult {
  const prompt = PROMPTS.find((p) => p.name === name);
  if (!prompt) throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown prompt: ${name}`);
  const missing = prompt.arguments?.filter((a) => a.required && !args[a.name]?.trim()).map((a) => a.name) ?? [];
  if (missing.length > 0) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Missing required argument: ${missing.join(', ')}`);
  }
  return {
    description: prompt.description,
    messages: [{ role: 'user', content: { type: 'text', text: prompt.build(args) } }],
  };
}
