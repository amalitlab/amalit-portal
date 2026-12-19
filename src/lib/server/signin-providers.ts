import { deploymentCapabilitiesRead } from '$lib/server/signing-capability';

/**
 * portal#3457 — which sign-in buttons a page offers.
 *
 * `GET /capabilities` lists a provider as `signin-google`, `signin-apple` or
 * `signin-github` exactly when the server's `/auth/<provider>` route will serve
 * it (hadron-server#7190); an unconfigured provider is absent, never `false`.
 * A server that has only Google (micromentor.org) therefore shows one button.
 *
 * Read through the shared cached `/capabilities` read: no second fetch.
 *
 * A FAILED read shows all three, which is what the page showed before this gate.
 * `deploymentCapabilities()` fails closed to "every switch off", right for node
 * signing, but here it would hide every button and could leave a user no way in.
 * The server's 503 on an unconfigured provider still guards the click. An
 * ANSWERED list that names none is the server saying none, and shows none.
 */
import type { SignInProviders } from '$lib/signin-providers';
export type { SignInProviders };

export async function signInProviders(): Promise<SignInProviders> {
  const { capabilities, ok } = await deploymentCapabilitiesRead();
  if (!ok) return { google: true, apple: true, github: true };
  return {
    google: capabilities.has('signin-google'),
    apple: capabilities.has('signin-apple'),
    github: capabilities.has('signin-github'),
  };
}
