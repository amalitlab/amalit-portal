import { mount } from 'svelte';
import { avatarColorOf } from '$lib/components/team-chat-thread';
import Harness from './TeamChatAvatarsHarness.svelte';

/** Mounts the real thread with one author per fill the hash can pick; returns those fills. */
export function mountTeamChatAvatars(target: HTMLElement) {
  const byFill = new Map<string, string>();
  for (let i = 0; byFill.size < 6 && i < 500; i++) {
    const name = `${String.fromCharCode(65 + (i % 26))}uthor ${i}`;
    if (!byFill.has(avatarColorOf(name))) byFill.set(avatarColorOf(name), name);
  }
  mount(Harness, { target, props: { authors: [...byFill.values()] } });
  return [...byFill.keys()].sort();
}
