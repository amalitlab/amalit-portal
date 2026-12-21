/**
 * portal#3560: how the server's disabled-tool switch has moved since plan rev 2, the ruled list that
 * `disabled-team-tools.ts` copies. These are facts read from the server's source, not a change to that ruling.
 * The parity test (hosted-mcp-tools.test.ts) holds the refreshed asset equal to the ruled list, less
 * `REMOVED_SINCE_PLAN`, plus `SWITCHED_OFF_SINCE_PLAN`, so a refresh that drifts further fails there until it is recorded here.
 *
 * Names are written out in full, as in the ruled list, so a search for any one of them finds it.
 */

/** Team tools the switch disables that the plan does not list. Shipped text must not name these either. */
export const SWITCHED_OFF_SINCE_PLAN: ReadonlySet<string> = new Set([
  'hadron_external_tasks_report',
  'amalit_external_tasks_report',
  'hadron_external_tasks_report_set',
  'amalit_external_tasks_report_set',
  'hadron_role_list_set',
  'amalit_role_list_set',
  'hadron_role_lists',
  'amalit_role_lists',
  'hadron_saturation_wake_roles',
  'amalit_saturation_wake_roles',
  'hadron_saturation_wake_roles_set',
  'amalit_saturation_wake_roles_set',
]);

/** Tools on the ruled list that the server no longer registers at all. They stay banned from shipped text. */
export const REMOVED_SINCE_PLAN: ReadonlySet<string> = new Set([
  'hadron_team_attention',
  'amalit_team_attention',
  'hadron_team_attention_page',
  'amalit_team_attention_page',
  'hadron_team_attention_switchover',
  'amalit_team_attention_switchover',
  'hadron_isolate_worker',
  'amalit_isolate_worker',
  'hadron_clear_worker_isolation',
  'amalit_clear_worker_isolation',
]);
