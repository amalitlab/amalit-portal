import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildASTSchema, parse, visit } from 'graphql';
import { describe, expect, it } from 'vitest';
import { ROOT, collectPortalDocuments, findInvalid } from './validate-graphql.mjs';

/**
 * portal#3562 (amalit-server#4574, stage 2): the server removes the App's own role. `App.role` is gone and `createApp`,
 * `createAppWithGrantReport` and `updateApp` lose their `role` argument. The portal must not select or send either, so
 * every document is validated against the committed schema with exactly those removed. Roles of App MEMBERS are other
 * fields and stay (`ensureAppMember`, `addOrgMember`, ...), so they are left in.
 */
const APP_MUTATIONS = new Set(['createApp', 'createAppWithGrantReport', 'updateApp']);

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

describe('the portal without the App\'s own role (portal#3562)', () => {
  const { schema, removedField, removedArgs } = schemaWithoutTheAppsOwnRole();

  it('the schema edit removed what it means to remove, so a pass is not an empty pass', () => {
    // Fails loudly if the committed snapshot stops carrying the fields (a schema refresh after stage 2): this file is then done.
    expect(removedField).toBe(1);
    expect(removedArgs).toBe(3);
  });

  it('every portal document is valid against a schema with no App.role and no role argument on the three mutations', () => {
    const failures = findInvalid(schema, collectPortalDocuments());
    expect(failures.map((f: { name: string; errors: string[] }) => `${f.name}: ${f.errors.join('; ')}`)).toEqual([]);
  });

  it('the settings form no longer has an App role field', () => {
    const settings = readFileSync(join(ROOT, 'src/routes/app/apps/[appId]/schema.ts'), 'utf8');
    const page = readFileSync(join(ROOT, 'src/routes/app/apps/[appId]/+page.svelte'), 'utf8');
    const block = settings.slice(settings.indexOf('export const appSettingsSchema'), settings.indexOf('\n});', settings.indexOf('export const appSettingsSchema')));
    expect(block).toContain('appType:'); // the right block was cut
    expect(block).not.toMatch(/\n {2}role:/);
    expect(page).not.toContain('id="editRole"');
  });
});
