import { t } from '$lib/i18n/t';

/** The identity fields a member row can show. A blank string is absent, as it would render nothing. */
export interface MemberIdentity {
  userId: string;
  user: { name: string | null; githubUsername: string | null; email?: string | null };
}

const MIN_TAIL = 6;
const present = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim() !== '';

/**
 * portal#3331: the one label a member goes by on the page, for the row text, the avatar alt and the role select's
 * name. A member with no name, username or email is "Unknown user {id}", where {id} is the shortest tail of userId,
 * at least 6 characters, that no other identity-less member shares (Uma's ruling, amended): the group lengthens by
 * one character at a time, and stops at the whole id, which ids being unique makes distinct. Members who share a
 * real label keep it as chosen: no suffix is added there.
 */
export function memberLabels(members: readonly MemberIdentity[]): Map<string, string> {
  const labels = new Map<string, string>();
  const anonymous: string[] = [];
  for (const m of members) {
    const u = m.user;
    const real = [u.name, u.githubUsername, u.email ?? null].find(present);
    if (real !== undefined) labels.set(m.userId, real);
    else anonymous.push(m.userId);
  }
  const widest = Math.max(MIN_TAIL, ...anonymous.map((id) => id.length));
  let width = MIN_TAIL;
  while (width < widest && new Set(anonymous.map((id) => id.slice(-width))).size < anonymous.length) width += 1;
  for (const id of anonymous) {
    labels.set(id, t('app.members.unknown-user', 'Unknown user {id}', { id: id.slice(-width) }));
  }
  return labels;
}
