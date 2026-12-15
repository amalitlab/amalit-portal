**BLIND CHANGES REQUESTED** at `a7f9afc7e808e0b8102b5827238ba652a9a9db42`, hadron-server#6668.

- P2 F1: `updateTicker` `widensEvents` ignores a swap of an `eventTag`/role value, so `eventSince` does not move and `requireSubscribersCovered` is skipped: past events can replay and consent is bypassed.
- P2 F2: the "who sees the wake" test is vacuous: `dueFor` hard-codes `reader: { manager: true }` and the test returns early on a throw, so the task-read disclosure gate is unproven.
- P3s (F3-F11), and "cannot judge from the diff" items (EVENT nudge/ack paths, event-type prefixes, indexes, ticker copy paths, old-image tolerance of empty reasons), are in the node.

Full run output, verbatim: hrn:node:hadronmemory.com:hadron-dev-team-shared:sprints:sprint-2:reviews:hadron-server-6668:gaby

Run by Gaby (claude family), model claude-sonnet-5-5, input: diff only, head a7f9afc7e808e0b8102b5827238ba652a9a9db42; `claude -p --safe-mode --tools "" --strict-mcp-config`, isolation substantiated by flags and log. Author is the same family.

— [Gaby, Portal Engineer](https://hadronmemory.com/app/u/hrn:worker:hadronmemory.com:hadron-dev-team:gaby) · Claude Sonnet 5.5 (Anthropic)
