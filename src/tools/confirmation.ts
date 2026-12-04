/**
 * User confirmation for destructive tools, asked through MCP elicitation.
 * Clients that do not declare form elicitation get the old behavior: the tool runs directly.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createRequestStateCodec, inputRequired, inputResponse } from '@modelcontextprotocol/server';
import type { InputResponses } from '@modelcontextprotocol/server';
import type { TimeTreeAPIClient } from '../client/api.js';
import { logger } from '../utils/logger.js';
import { DeleteVirtualMemberInputSchema, UpdateCalendarLabelsInputSchema } from './calendar-metadata-tools.js';
import { DeleteEventCommentInputSchema } from './comment-tools.js';
import { DeleteEventInputSchema } from './event-crud-tools.js';
import { DeleteMemoInputSchema } from './memo-tools.js';
import { DeleteEventOccurrenceInputSchema } from './recurring-event-tools.js';

const CONFIRM_KEY = 'confirm';

const CONFIRM_SCHEMA = {
  type: 'object' as const,
  properties: { confirm: { type: 'boolean' as const, title: 'Yes, go ahead' } },
  required: ['confirm'],
};

/** Shorter than the roughly 180 s clients allow a tool call, so a missed prompt ends in our clear refusal. */
export const CONFIRM_TIMEOUT_MS = 120_000;

/**
 * Seals a fingerprint of the prompted call into requestState, so an answer only counts for the call
 * the user was shown, and only until the timeout. One stdio process serves every round, so a
 * per-process key works. Pass `verify` as ServerOptions.requestState.verify.
 */
export const confirmationState = createRequestStateCodec<string>({
  key: randomBytes(32),
  ttlSeconds: CONFIRM_TIMEOUT_MS / 1000,
});

const fingerprint = (toolName: string, args: unknown) =>
  createHash('sha256').update(JSON.stringify([toolName, args])).digest('base64url');

/** Upstream text is written by any calendar member: keep it to one short line inside the quotes. */
const quote = (text: string) => `"${text.replace(/[\s"]+/g, ' ').trim().slice(0, 80)}"`;

const NOT_CONFIRMED = {
  content: [{
    type: 'text' as const,
    text: 'The user did not confirm this change, so nothing was changed. Do not retry unless the user asks again.',
  }],
  isError: true,
};

/** undefined when the item is not a memo but the caller asked for one: the tool reports that itself. */
async function eventLabel(api: TimeTreeAPIClient, calendarId: string, uuid: string, at?: number, memo = false) {
  try {
    const event = await api.getEvent(calendarId, uuid);
    if (memo && event.category !== 2) return undefined;
    // All-day start_at is UTC midnight, so show it as a UTC date.
    const when = new Date(at ?? event.start_at).toLocaleString('sv-SE', {
      timeZone: event.all_day ? 'UTC' : event.start_timezone || 'UTC',
      dateStyle: 'short',
      ...(event.all_day ? {} : { timeStyle: 'short' }),
    });
    return `${quote(event.title)} (${when})`;
  } catch (error) {
    logger.warn('Could not load the event for the confirmation prompt', { error });
    return 'this item';
  }
}

type Describe = (api: TimeTreeAPIClient, args: unknown) => Promise<string | undefined>;

/** One prompt per destructive tool. undefined means the arguments are invalid: the tool reports that itself. */
const DESCRIBE: Record<string, Describe> = {
  delete_event: async (api, args) => {
    const input = DeleteEventInputSchema.safeParse(args);
    if (!input.success) return undefined;
    const label = await eventLabel(api, String(input.data.calendar_id), input.data.event_uuid);
    return `Delete the event ${label}? If it repeats, every occurrence is deleted. This cannot be undone.`;
  },
  delete_event_occurrence: async (api, args) => {
    const input = DeleteEventOccurrenceInputSchema.safeParse(args);
    if (!input.success) return undefined;
    const { calendar_id, event_uuid, occurrence_start_at, scope } = input.data;
    const label = await eventLabel(api, String(calendar_id), event_uuid, occurrence_start_at);
    const later = scope === 'this_and_following' ? ' and every later occurrence' : '';
    return `Delete the occurrence ${label}${later}? This cannot be undone.`;
  },
  delete_memo: async (api, args) => {
    const input = DeleteMemoInputSchema.safeParse(args);
    if (!input.success) return undefined;
    const label = await eventLabel(api, String(input.data.calendar_id), input.data.memo_uuid, undefined, true);
    return label && `Delete the memo ${label}? This cannot be undone.`;
  },
  delete_event_comment: async (api, args) => {
    const input = DeleteEventCommentInputSchema.safeParse(args);
    if (!input.success) return undefined;
    const label = await eventLabel(api, String(input.data.calendar_id), input.data.event_uuid);
    return `Delete a comment on ${label}? This cannot be undone.`;
  },
  delete_virtual_member: async (api, args) => {
    const input = DeleteVirtualMemberInputSchema.safeParse(args);
    if (!input.success) return undefined;
    let name = 'this virtual member';
    try {
      const members = await api.getCalendarVirtualUsers(String(input.data.calendar_id));
      const member = members.find((m) => m.uuid === input.data.virtual_member_uuid);
      if (member?.name) name = quote(member.name);
    } catch (error) {
      logger.warn('Could not load virtual members for the confirmation prompt', { error });
    }
    return `Remove the virtual member ${name} from the calendar? This cannot be undone.`;
  },
  update_calendar_labels: async (_api, args) => {
    const input = UpdateCalendarLabelsInputSchema.safeParse(args);
    if (!input.success) return undefined;
    const changes = input.data.labels.map((label) => {
      const parts = [
        label.name !== undefined ? `name ${quote(label.name)}` : '',
        label.color !== undefined ? `color ${label.color}` : '',
      ].filter(Boolean);
      return `label ${label.id}: ${parts.join(', ') || 'no change'}`;
    });
    return `Change these labels for everyone in the calendar? ${changes.join('; ')}.`;
  },
};

type ClientCapabilities = { elicitation?: { form?: object; url?: object } } | undefined;

/** An empty elicitation capability means form mode (2025-06-18 and later). */
export function supportsFormElicitation(capabilities: ClientCapabilities): boolean {
  const elicitation = capabilities?.elicitation;
  return elicitation !== undefined && (elicitation.form !== undefined || elicitation.url === undefined);
}

/**
 * Marks a successful result as confirmed, inside its JSON so it also reaches clients that show the
 * model only structuredContent: the model then knows not to ask the user again.
 */
export function markConfirmed<T extends { content: Array<{ type: string; text?: string }>; isError?: boolean }>(output: T): T {
  const [first, ...rest] = output.content;
  if (output.isError || first?.type !== 'text' || typeof first.text !== 'string') return output;
  try {
    const json = JSON.parse(first.text);
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return output;
    return { ...output, content: [{ ...first, text: JSON.stringify({ ...json, user_confirmed: true }, null, 2) }, ...rest] };
  } catch {
    return output;
  }
}

/**
 * Returns undefined when the tool may run without asking, 'confirmed' when the user accepted the
 * form, an input_required result asking the user, or a refusal when the user declined, cancelled,
 * or did not tick the box.
 */
export async function confirmBeforeRunning(
  api: TimeTreeAPIClient,
  toolName: string,
  args: unknown,
  capabilities: ClientCapabilities,
  responses: InputResponses | Record<string, unknown> | undefined,
  /** The verified requestState payload echoed by the client, if any. */
  echoedState: unknown
) {
  const describe = DESCRIBE[toolName];
  if (!describe) return undefined;
  if (process.env.TIMETREE_CONFIRM_DESTRUCTIVE === 'false' || !supportsFormElicitation(capabilities)) {
    logger.info('Running without confirmation', {
      tool: toolName,
      client_supports_form: supportsFormElicitation(capabilities),
      client_elicitation: capabilities?.elicitation ?? null,
      client_capability_keys: Object.keys(capabilities ?? {}),
    });
    return undefined;
  }

  const answer = inputResponse(responses, CONFIRM_KEY);
  if (answer.kind === 'elicit') {
    const confirmed =
      answer.action === 'accept' &&
      answer.content?.[CONFIRM_KEY] === true &&
      echoedState === fingerprint(toolName, args);
    logger.info('Confirmation answered', { tool: toolName, action: answer.action, confirmed });
    return confirmed ? 'confirmed' as const : NOT_CONFIRMED;
  }

  const message = await describe(api, args);
  if (message === undefined) return undefined;
  return inputRequired({
    inputRequests: { [CONFIRM_KEY]: inputRequired.elicit({ message, requestedSchema: CONFIRM_SCHEMA }) },
    requestState: await confirmationState.mint(fingerprint(toolName, args)),
  });
}
