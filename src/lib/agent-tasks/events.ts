import { t } from '$lib/i18n/t';
import { formatPortalDateTime } from '$lib/format-portal-date';
import { parseUrnV2 } from '$lib/urn/parse-urn';
import { HAND_BACK_CODES, handBackLabel } from './hand-back';
import { DISPOSITION_CODES, dispositionLabel } from './dispositions';
import { partyName } from './status';
import type { AgentTaskParty, AgentTeamEvent } from './types';

/**
 * portal#1052 — how one task's history reads (design §5.3); portal#1711 — what
 * a value an event names may be.
 *
 * Each entry is an actor plus a sentence built from `type` and `payload`.
 * The type strings are hadron-server 4c55560a's (`src/lib/agentTasks/events.ts`:
 * TASK_EVENT_TYPES, ASSIGNMENT_EVENT_TYPES, ALARM_EVENT_TYPES, and
 * `task.session-end-requested`). Those closed platform events carry facts the
 * platform defines — ids, short heads, slot ids, outcome words, family and
 * verdict words, links, and a `supersedes` sibling seat task id — never prose,
 * so names come from the event's own parties (`actor`, `subjectWorker`), not
 * from the payload. An App action's own payload (`app.<slug>.<name>…` types,
 * hadron-server#3449) is the App's: opaque, readable by every participant, and
 * shown as text only — never markup, never interpreted, never fetched.
 *
 * A type the portal doesn't describe gets no guessed sentence: it shows the
 * raw type and says so.
 */

/** Who an entry names as its actor: a party, a run, or the platform. */
export type EventActorView =
  | { kind: 'party'; party: AgentTaskParty }
  | { kind: 'run'; runId: string }
  | { kind: 'platform' };

export function eventActor(e: Pick<AgentTeamEvent, 'actor' | 'actorRunId'>): EventActorView {
  if (e.actor) return { kind: 'party', party: e.actor };
  if (e.actorRunId) return { kind: 'run', runId: e.actorRunId };
  return { kind: 'platform' };
}

/**
 * One value an event names — a pull request, a review node, a receipt, or a
 * superseded sibling seat task. The url check comes first and no value can be
 * two kinds: an https URL's protocol is never `hrn:`, and a v2 URN's is never
 * `https:`. Anything a value is not — malformed, other protocol, relative,
 * non-node URN, non-id — is `text`: no fabricated href, chip or name.
 */
export type EventLink =
  | { label: string; kind: 'url'; value: string }
  | { label: string; kind: 'nodeUrn'; value: string }
  | { label: string; kind: 'task'; value: string; id: string }
  | { label: string; kind: 'text'; value: string };

export type EventSentence =
  | { known: true; text: string; links?: EventLink[]; detail?: string }
  | { known: false; type: string };

/**
 * portal#1711: a value is a web link only when it is in the absolute `https://`
 * form (case-insensitive, so `HTTPS://` stays valid) and parses as a URL whose
 * protocol is exactly `https:`. The raw value is the href, verbatim — the label
 * never lies about the target. Scheme-only spellings a URL parser still accepts
 * (`https:example.com/…`, `https:/example.com/…`) fail the form check and stay
 * text: on an https page the browser would resolve those hrefs against the
 * portal itself, so the rendered target would not be what the value says (QA
 * F2, portal#1922). Malformed values, `https://` with no host, `http:`,
 * `javascript:`, `data:` and relative paths also fail and stay text.
 */
export function httpsHref(value: string): string | null {
  if (!/^https:\/\//i.test(value)) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/**
 * portal#1711: a value the v2 grammar parses as a type-`node` URN (a review
 * node); every other value, URN or not, is text. `parseUrnV2` throws only
 * `UrnParseError` for a string input (every throw in its grammar path is one),
 * but the catch is total anyway: `eventSentence` promises a sentence for a
 * malformed payload, never a throw, and that promise must not depend on the
 * library never growing another error.
 */
export function isNodeUrn(value: string): boolean {
  try {
    return parseUrnV2(value).type === 'node';
  } catch {
    return false;
  }
}

/**
 * portal#1711 5c — an App-defined action's type IS its code
 * (hadron-server#3449), shaped per hrn:node:hadronmemory.com:specs:cor:agt:110:01 (**Proposed**,
 * presentation-only — this matcher decides how a code is displayed, never
 * whether it is refused, and must not be cited as Decided event law):
 * the literal `app`, a slug, then one or more name parts, lowercase letters,
 * digits and hyphens; every part starts with a letter or digit; an
 * intermediate name part may end with a hyphen; the slug starts and ends
 * alphanumeric; the whole code ends with a letter or digit and is at most 64
 * characters. The two-atom platform types (`app.credential-act`,
 * `app.manager-act`) never match, and a code the grammar rejects keeps the
 * unknown/raw rendering (ruling 0060 tolerance).
 */
const APP_ACTION_CODE = /^app\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9][a-z0-9-]*)+$/;
// The whole-code end check is a separate step (not folded into the regex tail)
// so the matcher reads as the spec sentence does — "every part starts
// alphanumeric; an INTERMEDIATE name part may end with a hyphen; the whole
// code ends alphanumeric" — with the intermediate-hyphen allowance visible
// per part instead of buried in a longer tail group.
const isAppActionCode = (code: string): boolean => code.length <= 64 && APP_ACTION_CODE.test(code) && /[a-z0-9]$/.test(code);

/** A task id as the platform mints it: exactly 32 hex characters. */
const TASK_ID = /^[0-9a-f]{32}$/;

const shortHead = (v: unknown): string | null => (typeof v === 'string' && /^[0-9a-f]{7,40}$/i.test(v) ? v.slice(0, 7) : null);

function link(label: string, v: unknown): EventLink | null {
  const value = str(v);
  if (!value) return null;
  if (httpsHref(value)) return { label, kind: 'url', value };
  if (isNodeUrn(value)) return { label, kind: 'nodeUrn', value };
  return { label, kind: 'text', value };
}

/**
 * portal#1711: `supersedes` names a sibling seat TASK, never a person or
 * worker. Only an exact 32-hex task id becomes a link (the component builds
 * the `{basePath}/tasks/{id}` href); a handle or anything else stays text, and
 * nothing is fetched.
 */
function replacingLink(v: string | null): EventLink | null {
  if (!v) return null;
  const label = t('app.tasks.history.link.replacing', 'Replacing');
  return TASK_ID.test(v) ? { label, kind: 'task', value: v.slice(0, 8), id: v } : { label, kind: 'text', value: v };
}

/** The sentence plus the links it names; no `links` key at all when there are none. */
function withLinks(text: string, links: Array<EventLink | null>): EventSentence {
  const present = links.filter((l): l is EventLink => l !== null);
  return present.length ? { known: true, text, links: present } : { known: true, text };
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** People the page already knows by id (the task's own parties), to name a person a payload names by id only. */
export type KnownPeople = Record<string, string>;

/**
 * The subject's name. A worker comes from the event's `subjectWorker`; a
 * person is named only when the payload's user id is one the page already
 * knows. Otherwise a stand-in says what it is without guessing a name.
 */
function subject(e: Pick<AgentTeamEvent, 'subjectWorker' | 'payload'>, people: KnownPeople): string {
  if (e.subjectWorker) return partyName(e.subjectWorker);
  const p = e.payload ?? {};
  const party = (p.assignee ?? p.to) as { userId?: unknown } | undefined;
  const userId = typeof party?.userId === 'string' ? party.userId : null;
  return (userId && people[userId]) || t('app.tasks.history.a-person', 'a person');
}

/** The editable fields the platform names in a `task.edited` payload (hadron-server#2645), in its order. */
const TASK_EDIT_FIELD_ORDER = ['title', 'description', 'tags', 'requirements', 'startBy', 'closeSessionWhenDone', 'finishWithChild'] as const;

function taskEditFieldLabel(f: (typeof TASK_EDIT_FIELD_ORDER)[number]): string {
  switch (f) {
    case 'title': return t('app.tasks.edit.field.title', 'title');
    case 'description': return t('app.tasks.edit.field.description', 'description');
    case 'tags': return t('app.tasks.edit.field.tags', 'tags');
    case 'requirements': return t('app.tasks.edit.field.requirements', 'requirements');
    case 'startBy': return t('app.tasks.edit.field.start-by', 'start by');
    case 'closeSessionWhenDone': return t('app.tasks.edit.field.close-session', 'end-session choice');
    case 'finishWithChild': return t('app.tasks.edit.field.finish-with-child', 'finish-by-children choice');
  }
}

/** "a", "a and b", "a, b and c". */
function listWords(xs: string[]): string {
  if (xs.length < 2) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} ${t('app.tasks.edit.and', 'and')} ${xs[xs.length - 1]}`;
}

/**
 * portal#3375: the event stores the spec's lowercase code (`cannot_do`, hrn:node:hadronmemory.com:specs:cor:agt:050:29); the labels are
 * keyed on the uppercase GraphQL enum. A code outside the closed set has no label and no reason is guessed or shown raw.
 */
function handBackReason(code: unknown): string | null {
  const c = str(code);
  return (c && HAND_BACK_CODES.find((h) => h.code === c.toUpperCase())?.label) || null;
}

/** The words for a recorded task warning code (hadron-server RECORDED_TASK_WARNING_CODES); any other code gets none. */
function taskWarningLabel(code: unknown): string | null {
  switch (code) {
    case 'task.create.no-source': return t('app.tasks.history.warning-no-source', 'created without a source');
    case 'task.finish.open-children': return t('app.tasks.history.warning-open-children', 'finished with open subtasks');
    default: return null;
  }
}

/**
 * portal#3395: the verdicts of REVIEW_VERDICTS (hadron-server prProtocol.ts, a closed list) and the three review slots
 * the team's schedules use, as words for a reader. A slot is a free-form id the coordinator records, so any other slot
 * and any verdict the server adds later shows as sent: never hidden, never guessed.
 */
function verdictWord(raw: string): string {
  switch (raw) {
    case 'APPROVE': return t('app.tasks.history.verdict-approve', 'approval');
    case 'CHANGES_REQUESTED': return t('app.tasks.history.verdict-changes-requested', 'changes requested');
    case 'PASS': return t('app.tasks.history.verdict-pass', 'pass');
    case 'FAIL': return t('app.tasks.history.verdict-fail', 'fail');
    case 'CARRY': return t('app.tasks.history.verdict-carry', 'carry');
    case 'REFUSED': return t('app.tasks.history.verdict-refused', 'refusal');
    default: return raw;
  }
}
function slotWord(raw: string): string {
  switch (raw) {
    case 'local': return t('app.tasks.history.slot-local', 'local review');
    case 'blind': return t('app.tasks.history.slot-blind', 'blind review');
    case 'qa': return t('app.tasks.history.slot-qa', 'QA');
    default: return raw;
  }
}

/**
 * Why a waiting mark ended (hadron-server WAITING_END_CAUSES), one whole message per cause so each can be translated as a
 * sentence. `cleared` is the caller's own clear. History prints the actor first, so each is a verb phrase.
 */
function waitingEndSentence(cause: unknown): string | null {
  switch (cause) {
    case 'cleared': return t('app.tasks.history.waiting-cleared', 'cleared the waiting mark');
    case 'finished': return t('app.tasks.history.waiting-ended-finished', 'ended the waiting mark: the task was finished');
    case 'cancelled': return t('app.tasks.history.waiting-ended-cancelled', 'ended the waiting mark: the task was cancelled');
    case 'handed-back': return t('app.tasks.history.waiting-ended-handed-back', 'ended the waiting mark: the task was handed back');
    case 'reassigned': return t('app.tasks.history.waiting-ended-reassigned', 'ended the waiting mark: the task was reassigned');
    case 'rejected': return t('app.tasks.history.waiting-ended-rejected', 'ended the waiting mark: the task was rejected');
    default: return null;
  }
}

export function eventSentence(
  e: Pick<AgentTeamEvent, 'type' | 'payload' | 'subjectWorker'>,
  people: KnownPeople = {},
): EventSentence {
  const p = e.payload ?? {};
  switch (e.type) {
    // server#2644 S1: fixed event vocabulary; never recover a blocker identity from payload ids.
    case 'task.blocker-added':
      return { known: true, text: t('app.tasks.history.blocker-added', 'added a blocker') };
    case 'task.blocker-removed':
      return { known: true, text: t('app.tasks.history.blocker-removed', 'removed a blocker') };
    case 'task.priority':
      return { known: true, text: typeof p.priority === 'number' && Number.isInteger(p.priority) && p.priority >= 1 && p.priority <= 5
        ? t('app.tasks.history.priority', 'set priority to {priority}', { priority: p.priority })
        : t('app.tasks.history.priority-unknown', 'changed the priority') };
    case 'task.released':
      return { known: true, text: t('app.tasks.history.released', 'released this task after its last open blocker ended or was removed') };
    case 'task.created':
      return { known: true, text: t('app.tasks.history.created', 'created this task') };
    case 'task.assigned':
      return { known: true, text: t('app.tasks.history.assigned', 'assigned it to {who}', { who: subject(e, people) }) };
    case 'task.reassigned':
      return { known: true, text: t('app.tasks.history.reassigned', 'reassigned it to {who}', { who: subject(e, people) }) };
    case 'assignment.queued':
      return { known: true, text: t('app.tasks.history.queued', 'queued it: waiting for a matching worker') };
    case 'assignment.matched': {
      const family = str(p.family);
      return {
        known: true,
        text: family
          ? t('app.tasks.history.matched-family', 'matched it to {who} as {family}', { who: subject(e, people), family })
          : t('app.tasks.history.matched', 'matched it to {who}', { who: subject(e, people) }),
      };
    }
    case 'task.started':
      return { known: true, text: t('app.tasks.history.started', 'started it') };
    case 'task.progress':
      return { known: true, text: t('app.tasks.history.progress', 'recorded progress') };
    case 'task.finished': {
      const outcome = str(p.outcome);
      return {
        known: true,
        text: outcome
          ? t('app.tasks.history.finished-outcome', 'finished it: {outcome}', { outcome })
          : t('app.tasks.history.finished', 'finished it'),
      };
    }
    case 'task.cancelled': {
      const open = typeof p.openChildCount === 'number' ? p.openChildCount : 0;
      return {
        known: true,
        text:
          open > 0
            ? t('app.tasks.history.cancelled-children', 'cancelled it, with {n} open subtask(s)', { n: open })
            : t('app.tasks.history.cancelled', 'cancelled it'),
      };
    }
    case 'task.parked':
      return { known: true, text: t('app.tasks.history.parked', 'moved it to backlog') };
    case 'task.rejected': {
      // portal#3004 (hadron-server#6054): the event carries the reason code only; the text is read from AgentTask.rejection.
      // The event stores the spec's lowercase spelling (cannot_do); the GraphQL enum and the labels are uppercase (Gabriel's P2 on #3368).
      const code = str(p.code);
      const label = code ? handBackLabel(code.toUpperCase()) : null;
      // A code the portal does not know shows as the server wrote it.
      const reason = code && label !== code.toUpperCase() ? label : code;
      return {
        known: true,
        text: reason ? t('app.tasks.history.rejected-code', 'rejected it: {reason}', { reason }) : t('app.tasks.history.rejected', 'rejected it'),
      };
    }
    // portal#3375: sentences for the task events History showed raw. Each shows what the event's specs allow and nothing the
    // event does not carry: no hand-back text, no waiting reason, no question option, text or reason, no property value
    // (hrn:node:hadronmemory.com:specs:cor:agt:050:11, hrn:node:hadronmemory.com:specs:cor:agt:050:15,
    // hrn:node:hadronmemory.com:specs:cor:agt:050:29).
    case 'task.handed-back': {
      const reason = handBackReason(p.code);
      return { known: true, text: reason
        ? t('app.tasks.history.handed-back-code', 'handed it back: {reason}', { reason })
        : t('app.tasks.history.handed-back', 'handed it back') };
    }
    case 'task.warning': {
      const label = taskWarningLabel(p.code);
      return { known: true, text: label
        ? t('app.tasks.history.warning', 'recorded a warning: {label}', { label })
        : t('app.tasks.history.warning-bare', 'recorded a warning') };
    }
    case 'task.finding-disposed': {
      const disposition = typeof p.disposition === 'string' && (DISPOSITION_CODES as readonly string[]).includes(p.disposition) ? p.disposition : null;
      return { known: true, text: disposition
        ? t('app.tasks.history.finding-disposed', 'disposed of a finding: {disposition}', { disposition: dispositionLabel(disposition) })
        : t('app.tasks.history.finding-disposed-bare', 'disposed of a finding') };
    }
    case 'task.external-id-released': {
      const id = str(p.externalId);
      return { known: true, text: id
        ? t('app.tasks.history.external-id-released', 'released the external id {id}', { id })
        : t('app.tasks.history.external-id-released-bare', 'released the external id') };
    }
    case 'task.properties-changed':
      return { known: true, text: t('app.tasks.history.properties-changed', 'changed the task properties') };
    case 'task.waiting.set': {
      const until = typeof p.until === 'string' && !Number.isNaN(new Date(p.until).getTime()) ? formatPortalDateTime(p.until) : null;
      const renewed = p.renewed === true;
      if (!until) {
        return { known: true, text: renewed
          ? t('app.tasks.history.waiting-renewed-bare', 'renewed the waiting mark')
          : t('app.tasks.history.waiting-set-bare', 'marked it as waiting') };
      }
      return { known: true, text: renewed
        ? t('app.tasks.history.waiting-renewed', 'renewed the waiting mark, now until {until}', { until })
        : t('app.tasks.history.waiting-set', 'marked it as waiting until {until}', { until }) };
    }
    case 'task.waiting.cleared':
      return { known: true, text: waitingEndSentence(p.cause) ?? t('app.tasks.history.waiting-ended-bare', 'ended the waiting mark') };
    case 'question.answered': {
      const code = str(p.code);
      return { known: true, text: code
        ? t('app.tasks.history.question-answered', 'answered question {code}', { code })
        : t('app.tasks.history.question-answered-bare', 'answered a question that blocked it') };
    }
    case 'question.answer-retracted': {
      const code = str(p.code);
      return { known: true, text: code
        ? t('app.tasks.history.question-retracted', 'took back the answer to question {code}', { code })
        : t('app.tasks.history.question-retracted-bare', 'took back the answer to a question') };
    }
    case 'review.verdict.withdrawn': {
      const verdict = str(p.verdict);
      const slot = str(p.slot);
      const head = shortHead(p.head);
      const text = verdict && slot && head
        ? t('app.tasks.history.verdict-withdrawn', 'withdrew the {verdict} verdict for the {slot} seat at {head}', { verdict: verdictWord(verdict), slot: slotWord(slot), head })
        : t('app.tasks.history.verdict-withdrawn-bare', 'withdrew a review verdict');
      return withLinks(text, [link(t('app.tasks.history.link.receipt', 'Receipt'), p.receipt)]);
    }
    case 'review.defect-linked': {
      const head = shortHead(p.introducedAtHead);
      return withLinks(head
        ? t('app.tasks.history.defect-linked-head', 'linked a defect introduced at {head}', { head })
        : t('app.tasks.history.defect-linked', 'linked a defect'), [link(t('app.tasks.history.link.defect', 'Defect'), p.defect)]);
    }
    case 'task.ready':
      return { known: true, text: t('app.tasks.history.ready', 'made it ready to be worked') };
    case 'task.edited': {
      // portal#1357 (hadron-server#2645): the payload names the changed fields and never a value.
      const names = TASK_EDIT_FIELD_ORDER.filter((f) => Array.isArray(p.fields) && p.fields.includes(f)).map(taskEditFieldLabel);
      return {
        known: true,
        text: names.length
          ? t('app.tasks.history.edited-fields', 'edited the {fields}', { fields: listWords(names) })
          : t('app.tasks.history.edited', 'edited the task'),
      };
    }
    case 'task.session-end-requested':
      return {
        known: true,
        text: t('app.tasks.history.session-end', 'asked {who} to end its session when done', { who: subject(e, people) }),
      };
    // hadron-server#3448: closed protocol facts; the head is shown short, the rest verbatim.
    case 'review.scheduled': {
      const slots = Array.isArray(p.slots) ? p.slots.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
      return { known: true, text: slots.length
        ? t('app.tasks.history.review-scheduled', 'scheduled the reviews: {slots}', { slots: listWords(slots) })
        : t('app.tasks.history.review-scheduled-bare', 'scheduled the reviews') };
    }
    case 'pr.frozen': {
      const head = shortHead(p.head);
      return withLinks(head
        ? t('app.tasks.history.pr-frozen', 'froze the pull request at {head}', { head })
        : t('app.tasks.history.pr-frozen-bare', 'froze the pull request'), [link(t('app.tasks.history.link.pr', 'Pull request'), p.pullRequest)]);
    }
    case 'review.seat.assigned': {
      const slot = str(p.slot);
      const head = shortHead(p.head);
      const base = slot && head
        ? t('app.tasks.history.seat-assigned', 'assigned the {slot} seat at {head}', { slot, head })
        : t('app.tasks.history.seat-assigned-bare', 'assigned a review seat');
      return withLinks(base, [replacingLink(str(p.supersedes))]);
    }
    case 'review.verdict': {
      const verdict = str(p.verdict);
      const slot = str(p.slot);
      const head = shortHead(p.head);
      const text = verdict && slot && head
        ? t('app.tasks.history.verdict', 'recorded {verdict} for the {slot} seat at {head}', { verdict: verdictWord(verdict), slot: slotWord(slot), head })
        : t('app.tasks.history.verdict-bare', 'recorded a review verdict');
      return withLinks(text, [link(t('app.tasks.history.link.node', 'Review node'), p.node), link(t('app.tasks.history.link.receipt', 'Receipt'), p.receipt)]);
    }
    case 'pr.ready': {
      const head = shortHead(p.head);
      return { known: true, text: head
        ? t('app.tasks.history.pr-ready', 'called it ready at {head}', { head })
        : t('app.tasks.history.pr-ready-bare', 'called it ready') };
    }
    default: {
      // hadron-server#3449: an App-defined action's type IS its code; the App's own payload sits under `payload`.
      // portal#1711 5e: a payload object with no keys gets no disclosure at all.
      if (isAppActionCode(e.type)) {
        const text = t('app.tasks.history.app-action', 'recorded {code}', { code: e.type });
        const own = p.payload;
        const hasKeys = !!own && typeof own === 'object' && !Array.isArray(own) && Object.keys(own).length > 0;
        return hasKeys ? { known: true, text, detail: JSON.stringify(own, null, 2) } : { known: true, text };
      }
      return { known: false, type: e.type };
    }
  }
}

/** An alarm is told apart by `severity`, never by the type's prefix. */
export function isAlarm(e: Pick<AgentTeamEvent, 'severity'>): boolean {
  return e.severity === 'ALARM';
}

/**
 * The rule an alarm stands for (hrn:node:hadronmemory.com:specs:cor:agt:050:14
 * to :17). `assignment.unassignable` is "Couldn't be assigned": confirmed
 * against hadron-server 4c55560a's
 * ALARM_EVENT_TYPES (design §11.4). Its payload carries only `windowMinutes`,
 * so no reason is shown.
 */
// hadron-server names this event in its start-failure emitter:
// https://github.com/amalitlab/hadron-server/blob/5fd87a80/src/lib/desiredState/desiredStart.ts#L44
// It is task-less and concerns a subject worker; see
// hrn:node:hadronmemory.com:specs:cor:agt:050:11 and hrn:node:hadronmemory.com:specs:cor:agt:070:08.
export const START_FAILING_ALARM_TYPE = 'alarm.start-failing';

// hadron-server#5826 (hrn:node:hadronmemory.com:specs:cor:agt:070:01): a host has reported for longer
// than the App's limit that it cannot bring a worker back. Task-less, with a subject worker, like
// start-failing.
export const RELAUNCH_STUCK_ALARM_TYPE = 'alarm.relaunch-stuck';

/** Alarm kinds that name a worker and have no task, so the worker is shown with its URN. */
export function isSubjectWorkerAlarm(type: string): boolean {
  return type === START_FAILING_ALARM_TYPE || type === RELAUNCH_STUCK_ALARM_TYPE;
}

export function alarmRuleName(type: string): string {
  switch (type) {
    case 'stall.not-started':
      return t('app.tasks.alarm.not-started', 'Not started');
    case 'stall.no-progress':
      return t('app.tasks.alarm.no-progress', 'No progress');
    case 'stall.owner-unreactive':
      return t('app.tasks.alarm.owner-unreactive', 'Owner didn’t react');
    case 'assignment.unassignable':
      return t('app.tasks.alarm.unassignable', 'Couldn’t be assigned');
    case START_FAILING_ALARM_TYPE:
      return t('app.tasks.alarm.start-failing', 'Worker starts failing');
    case RELAUNCH_STUCK_ALARM_TYPE:
      return t('app.tasks.alarm.relaunch-stuck', 'Relaunch stuck');
    default:
      return type;
  }
}

/** Every alarm type the portal names; anything else renders its raw type. */
export const KNOWN_ALARM_TYPES = ['stall.not-started', 'stall.no-progress', 'stall.owner-unreactive', 'assignment.unassignable', START_FAILING_ALARM_TYPE, RELAUNCH_STUCK_ALARM_TYPE] as const;

/**
 * The repair a relaunch-stuck alarm reports and, for the two repairs that carry one, why
 * (hadron-server `STAY_DOWN_REPAIRS`, `RELAUNCH_REFUSED_REASONS`, `RELAUNCH_FAILED_REASONS`).
 * Only these closed sets are printed, each as a fixed string: a code outside them, a reason sent
 * with another repair, and every other payload key print nothing, so nothing a host sent reaches
 * the page. PAUSED, HALTED and LEAVE_ALONE never open an episode, so they are not here.
 */
export function relaunchRepairText(payload: unknown): { repair: string | null; reason: string | null } {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const repairs: Record<string, string> = {
    RELAUNCH_REFUSED: t('app.tasks.alarm.relaunch.repair.RELAUNCH_REFUSED', 'Relaunch refused'),
    RELAUNCH_FAILED: t('app.tasks.alarm.relaunch.repair.RELAUNCH_FAILED', 'Relaunch failed'),
    CAP_REACHED: t('app.tasks.alarm.relaunch.repair.CAP_REACHED', 'Relaunch attempt cap reached'),
    NO_SNAPSHOT: t('app.tasks.alarm.relaunch.repair.NO_SNAPSHOT', 'No launch snapshot'),
  };
  const reasons: Record<string, Record<string, string>> = {
    RELAUNCH_REFUSED: {
      IDENTITY_MISMATCH: t('app.tasks.alarm.relaunch.reason.IDENTITY_MISMATCH', 'Identity does not match its launch snapshot'),
      DUPLICATE_AGENT: t('app.tasks.alarm.relaunch.reason.DUPLICATE_AGENT', 'Another agent is already running there'),
      NO_LAUNCHER_PROFILE: t('app.tasks.alarm.relaunch.reason.NO_LAUNCHER_PROFILE', 'No launcher profile'),
    },
    RELAUNCH_FAILED: {
      LAUNCH_EXIT_NONZERO: t('app.tasks.alarm.relaunch.reason.LAUNCH_EXIT_NONZERO', 'The launcher exited with an error'),
      TERMINAL_CREATE_REFUSED: t('app.tasks.alarm.relaunch.reason.TERMINAL_CREATE_REFUSED', 'Orca refused to create the terminal'),
      TIMEOUT: t('app.tasks.alarm.relaunch.reason.TIMEOUT', 'The relaunch timed out'),
      SETUP_FAILED: t('app.tasks.alarm.relaunch.reason.SETUP_FAILED', 'The host could not prepare the launch'),
      VERIFY_FAILED: t('app.tasks.alarm.relaunch.reason.VERIFY_FAILED', 'The host could not confirm the agent came up'),
    },
  };
  const code = typeof p.repair === 'string' && Object.hasOwn(repairs, p.repair) ? p.repair : null;
  if (!code) return { repair: null, reason: null };
  const why = typeof p.repairReason === 'string' && reasons[code] && Object.hasOwn(reasons[code], p.repairReason) ? reasons[code][p.repairReason] : null;
  return { repair: repairs[code], reason: why };
}
