import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildASTSchema, parse, visit } from 'graphql';
import { describe, expect, it } from 'vitest';
import { appSettingsSchema } from '../src/routes/app/apps/[appId]/schema';
import { ROOT, collectPortalDocuments, findInvalid } from './validate-graphql.mjs';

/**
 * portal#3562 (amalit-server#4574, stage 2): the server removes the App's own role. `App.role` is gone and `createApp`,
 * `createAppWithGrantReport` and `updateApp` lose their `role` argument. The portal must not select or send either, so
 * every document is validated against the committed schema with exactly those removed. Roles of App MEMBERS are other
 * fields and stay (`ensureAppMember`, `addOrgMember`, ...), so they are left in.
 */
const APP_MUTATIONS = new Set(['createApp', 'createAppWithGrantReport', 'updateApp']);
/** `App.role` is one field; the snapshot either still carries it or a refresh has dropped it. */
const APP_ROLE_FIELDS = 1;

/** What `findInvalid` reports for a document that fails validation. */
type Failure = { name: string; errors: string[] };

function schemaWithoutTheAppsOwnRole() {
  const sdl = parse(readFileSync(join(ROOT, 'schema', 'schema.graphql'), 'utf8'));
  let removedField = 0;
  let removedArgs = 0;
  const stripped = visit(sdl, {
    ObjectTypeDefinition: {
      enter(node) {
        if (node.name.value === 'App') {
          const fields = (node.fields ?? []).filter((f) => f.name.value !== 'role');
          removedField += (node.fields?.length ?? 0) - fields.length;
          return { ...node, fields };
        }
        if (node.name.value === 'Mutation') {
          const fields = (node.fields ?? []).map((f) => {
            if (!APP_MUTATIONS.has(f.name.value)) return f;
            const args = (f.arguments ?? []).filter((a) => a.name.value !== 'role');
            removedArgs += (f.arguments?.length ?? 0) - args.length;
            return { ...f, arguments: args };
          });
          return { ...node, fields };
        }
        return undefined;
      },
    },
  });
  return { schema: buildASTSchema(stripped), removedField, removedArgs };
}

describe("the portal without the App's own role (portal#3562)", () => {
  const { schema, removedField, removedArgs } = schemaWithoutTheAppsOwnRole();

  it('strips the role while the snapshot carries it, and is a no-op after a refresh', () => {
    // Both states are valid: before the refresh the edit models stage 2; after it there is nothing left to strip and the
    // documents are validated against the real schema. Anything between (some fields gone, some not) is a half-refresh.
    expect([0, APP_ROLE_FIELDS]).toContain(removedField);
    expect([0, APP_MUTATIONS.size]).toContain(removedArgs);
    expect(removedField === 0).toBe(removedArgs === 0);
  });

  it('every portal document is valid against a schema with no App.role and no role argument on the three mutations', () => {
    const failures: Failure[] = findInvalid(schema, collectPortalDocuments());
    expect(failures.map((f) => `${f.name}: ${f.errors.join('; ')}`)).toEqual([]);
  });

  it('the settings form no longer has an App role field', () => {
    const page = readFileSync(join(ROOT, 'src/routes/app/apps/[appId]/+page.svelte'), 'utf8');
    expect(Object.keys(appSettingsSchema.shape)).toContain('appType'); // the right schema
    expect(Object.keys(appSettingsSchema.shape)).not.toContain('role');
    expect(page).not.toContain('appSettingsForm.role');
    expect(page).not.toContain('id="editRole"');
  });
});
