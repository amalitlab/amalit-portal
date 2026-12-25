/**
 * portal#3662 (companion to amalit-server#8429): the server's /passkeys/register page takes `?return=account` or `?return=action`
 * from a FIXED list and never a URL. The portal passes one of those two values and nothing else, so no open redirect is
 * introduced (hrn:node:hadronmemory.com:specs:cor:aut:040:02 keeps registration on the page the platform server hosts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { env } from '$env/dynamic/public';
import { passkeyRegisterUrl } from './passkey-register-url';

describe('passkeyRegisterUrl', () => {
  it('names the account page as the return target', () => {
    expect(passkeyRegisterUrl('account')).toMatch(/\/passkeys\/register\?return=account$/);
  });
  it('names a new-tab action as the return target', () => {
    expect(passkeyRegisterUrl('action')).toMatch(/\/passkeys\/register\?return=action$/);
  });
  it('never carries a URL, a path or any other value as the target: such a value is dropped, the page still works', () => {
    for (const v of ['https://evil.example/', '//evil.example', '/app/account', 'account&x=1', 'ACCOUNT', '', undefined, null, 42]) {
      const url = passkeyRegisterUrl(v as never);
      expect(url, String(v)).toMatch(/\/passkeys\/register$/);
      expect(url, String(v)).not.toContain('?');
      expect(url, String(v)).not.toContain('evil');
    }
  });
  describe('the configured base ends in a slash (portal#3673: this used to be asserted without ever setting one)', () => {
    const before = env.PUBLIC_SERVER_URL;
    afterEach(() => { if (before === undefined) Reflect.deleteProperty(env, 'PUBLIC_SERVER_URL'); else env.PUBLIC_SERVER_URL = before; });
    it.each(['https://srv.example/', 'https://srv.example///'])('%s: exactly one separator before the path', (base) => {
      env.PUBLIC_SERVER_URL = base;
      expect(passkeyRegisterUrl('account')).toBe('https://srv.example/passkeys/register?return=account');
      expect(passkeyRegisterUrl('action')).toBe('https://srv.example/passkeys/register?return=action');
    });
    it('a base with no slash gives the same address', () => {
      env.PUBLIC_SERVER_URL = 'https://srv.example';
      expect(passkeyRegisterUrl('account')).toBe('https://srv.example/passkeys/register?return=account');
    });
  });
});
