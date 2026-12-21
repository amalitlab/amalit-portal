// The product name and the two public origins (#3543). Change them here.
// static/manifest.json cannot import this; src/lib/brand.test.ts holds it to BRAND.

/** The product name. `t()` fills `{brand}` in a message with it. */
export const BRAND = 'Amalit';

/** The hosted portal. */
export const PORTAL_ORIGIN = 'https://us.amalit.ai';

/** The documentation site. */
export const DOCS_ORIGIN = 'https://docs.amalit.ai';

/** The owner address in the plugin marketplace manifest a downloaded App zip carries. */
export const PLATFORM_EMAIL = 'platform@amalit.ai';
