Server source text for `scripts/refresh-hosted-mcp-tools.test.ts` (portal#3556), never compiled or imported.

Three trees of the same 55 hosted and 5 switched-off tools, in the three spellings a server can be in while amalit-server#4534 lands:

- `old-host/`: every tool registered as `hadron_*`.
- `renamed/`: every tool registered as `amalit_*`.
- `mixed/`: each name under one prefix only, alternating between the two.

The refresh script must produce the same list from all three.
