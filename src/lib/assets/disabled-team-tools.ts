import { SWITCHED_OFF_SINCE_PLAN } from './team-tools-since-plan';

/**
 * portal#1496 (MCP cut P1, hadron-server#2937): the 71 agent-team MCP tools
 * that phase 3 (S1) switches off. Text the portal ships to people and agents
 * must not send them to any of these.
 *
 * Source: plan rev 2,
 * hrn:node:hadronmemory.com:hadron-dev-team-shared:plans:mcp-team-cut
 * ("The tool list"), from inventory rev 1,
 * hrn:node:hadronmemory.com:hadron-dev-team-petra:drafts:mcp-team-inventory.
 *
 * A pinned copy of the ruled list: a change to it is a new plan revision or a
 * Holger ruling, and the header above names the one this copy follows. Slice P2
 * (portal#1550) holds the server's switched-off set equal to this list, less
 * `REMOVED_SINCE_PLAN`, plus `SWITCHED_OFF_SINCE_PLAN`, in hosted-mcp-tools.test.ts.
 * It was equal to what S1's switch disabled at hadron-server 99246d46.
 *
 * The server's switch has moved since: `team-tools-since-plan.ts` records how (portal#3560).
 *
 * Names are written out in full, never built from a prefix, so a search for any
 * one of them finds it.
 *
 * portal#3556: each tool is listed under both prefixes, `hadron_*` and the
 * `amalit_*` the server registers from amalit-server#4534 step 4, so the list
 * is right before and after that merge. 71 tools, 142 names.
 */
export const DISABLED_TEAM_TOOLS: ReadonlySet<string> = new Set([
  // Sessions and workers
  'hadron_resume_session',
  'amalit_resume_session',
  'hadron_create_resume_claim',
  'amalit_create_resume_claim',
  'hadron_record_work',
  'amalit_record_work',
  'hadron_team_work_items',
  'amalit_team_work_items',
  'hadron_cast_worker',
  'amalit_cast_worker',
  'hadron_list_workers',
  'amalit_list_workers',
  'hadron_get_worker',
  'amalit_get_worker',
  'hadron_update_worker',
  'amalit_update_worker',
  'hadron_delete_worker',
  'amalit_delete_worker',
  'hadron_change_worker_agent',
  'amalit_change_worker_agent',
  'hadron_set_worker_reports_to',
  'amalit_set_worker_reports_to',
  // Channels and chat
  'hadron_list_channels',
  'amalit_list_channels',
  'hadron_create_channel',
  'amalit_create_channel',
  'hadron_register_list',
  'amalit_register_list',
  'hadron_register_add',
  'amalit_register_add',
  'hadron_register_remove',
  'amalit_register_remove',
  'hadron_channel_post',
  'amalit_channel_post',
  'hadron_channel_read',
  'amalit_channel_read',
  'hadron_team_chat_post',
  'amalit_team_chat_post',
  'hadron_team_chat_read',
  'amalit_team_chat_read',
  'hadron_team_chat_search',
  'amalit_team_chat_search',
  'hadron_team_chat_mark_read',
  'amalit_team_chat_mark_read',
  'hadron_team_chat_inbox',
  'amalit_team_chat_inbox',
  'hadron_team_chat_inbox_ack',
  'amalit_team_chat_inbox_ack',
  // Attention
  'hadron_team_attention',
  'amalit_team_attention',
  'hadron_team_attention_page',
  'amalit_team_attention_page',
  'hadron_team_attention_switchover',
  'amalit_team_attention_switchover',
  // Tasks
  'hadron_task_create',
  'amalit_task_create',
  'hadron_task_update',
  'amalit_task_update',
  'hadron_task_assign',
  'amalit_task_assign',
  'hadron_task_reassign',
  'amalit_task_reassign',
  'hadron_task_blocker_add',
  'amalit_task_blocker_add',
  'hadron_task_blocker_remove',
  'amalit_task_blocker_remove',
  'hadron_task_priority_set',
  'amalit_task_priority_set',
  'hadron_task_start',
  'amalit_task_start',
  'hadron_task_progress',
  'amalit_task_progress',
  'hadron_task_finish',
  'amalit_task_finish',
  'hadron_task_cancel',
  'amalit_task_cancel',
  'hadron_task_park',
  'amalit_task_park',
  'hadron_task_make_ready',
  'amalit_task_make_ready',
  'hadron_task_get',
  'amalit_task_get',
  'hadron_task_list',
  'amalit_task_list',
  // Roster, events, alarms and availability
  'hadron_team_events',
  'amalit_team_events',
  'hadron_alarm_ack',
  'amalit_alarm_ack',
  'hadron_team_roster',
  'amalit_team_roster',
  'hadron_team_availability',
  'amalit_team_availability',
  'hadron_worker_availability_set',
  'amalit_worker_availability_set',
  'hadron_model_family_availability_set',
  'amalit_model_family_availability_set',
  'hadron_stall_schedule_get',
  'amalit_stall_schedule_get',
  'hadron_stall_schedule_set',
  'amalit_stall_schedule_set',
  // Stop signals, pause and isolation
  'hadron_stop_signal_set',
  'amalit_stop_signal_set',
  'hadron_stop_signal_lift',
  'amalit_stop_signal_lift',
  'hadron_stop_signal_list',
  'amalit_stop_signal_list',
  'hadron_set_team_pause',
  'amalit_set_team_pause',
  'hadron_isolate_worker',
  'amalit_isolate_worker',
  'hadron_clear_worker_isolation',
  'amalit_clear_worker_isolation',
  // Tickers and wakes
  'hadron_ticker_list',
  'amalit_ticker_list',
  'hadron_ticker_create',
  'amalit_ticker_create',
  'hadron_ticker_update',
  'amalit_ticker_update',
  'hadron_ticker_delete',
  'amalit_ticker_delete',
  'hadron_ticker_subscribe',
  'amalit_ticker_subscribe',
  'hadron_ticker_unsubscribe',
  'amalit_ticker_unsubscribe',
  'hadron_worker_wake_settings',
  'amalit_worker_wake_settings',
  'hadron_due_wakes',
  'amalit_due_wakes',
  'hadron_ack_wakes',
  'amalit_ack_wakes',
  'hadron_delivery_settings_get',
  'amalit_delivery_settings_get',
  'hadron_delivery_settings_set',
  'amalit_delivery_settings_set',
  'hadron_agent_ticker_template_list',
  'amalit_agent_ticker_template_list',
  'hadron_agent_ticker_template_create',
  'amalit_agent_ticker_template_create',
  'hadron_agent_ticker_template_update',
  'amalit_agent_ticker_template_update',
  'hadron_agent_ticker_template_delete',
  'amalit_agent_ticker_template_delete',
]);

/**
 * The disabled tools a text names, each once: those on the ruled list and those switched off since. A name counts wherever it
 * appears (a table, prose or a code span), because an agent reading the text
 * acts on all of them.
 */
export function disabledToolsIn(text: string): string[] {
  const named = new Set(text.match(/(?:hadron|amalit)_[a-z_]+/g) ?? []);
  return [...named].filter((n) => DISABLED_TEAM_TOOLS.has(n) || SWITCHED_OFF_SINCE_PLAN.has(n));
}
