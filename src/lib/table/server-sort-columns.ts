// portal#3340: for each list that sorts on the server, the columns the server can sort, by column id, and the
// params a page keeps the sort in. A column not listed here is computed or joined in the portal and stays sorted
// in the browser, within the page the server sent.
import type { SortColumns, SortParams } from './server-sort';

/** Memory Usage tab: `UsageEventSortField`. Node and Tokens are not server fields. */
export const USAGE_SORT_COLUMNS: SortColumns = { createdAt: 'createdAt', type: 'type', model: 'model' };

/** Org Sessions: `SessionSortField`. Summary, Worker, Model, Duration and Tokens are not server fields. */
export const SESSION_SORT_COLUMNS: SortColumns = { startedAt: 'startedAt', type: 'type', turnCount: 'turnCount', errorCount: 'errorCount' };

/** Worklog: `TeamWorkItemSortField`. Worker, Artifact and Worker session are not server fields. */
export const WORKLOG_SORT_COLUMNS: SortColumns = { at: 'at', action: 'action', kind: 'kind', tool: 'tool', model: 'model' };
/** The App page holds several lists, so the worklog's params are namespaced like `worklogOffset`. */
export const WORKLOG_SORT_PARAMS: SortParams = { sort: 'worklogSort', dir: 'worklogDir' };

/** Files, both the cross-memory section and a memory's tab: `AssetSortField`. Memory and Uploader are not server fields. */
export const ASSET_SORT_COLUMNS: SortColumns = { filename: 'filename', mimeType: 'mimeType', size: 'sizeBytes', scanStatus: 'scanStatus', uploaded: 'uploadedAt' };

/** The task picker: `AgentTaskSortField`. Handle is not a server field. */
export const TASK_PICKER_SORT_COLUMNS: SortColumns = { title: 'title', status: 'status' };
