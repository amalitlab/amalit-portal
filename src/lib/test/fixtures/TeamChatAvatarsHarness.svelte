<script lang="ts">
  import { setContext } from 'svelte';
  import { writable } from 'svelte/store';
  import TeamChatThread from '$lib/components/TeamChatThread.svelte';
  // A component-only browser fixture: no auth, server reads or mutation transport.
  setContext('__svelte__', {
    page: writable({ url: new URL('http://localhost/__blank'), params: {}, route: { id: null }, status: 200, error: null, data: {}, form: null }),
    navigating: writable(null), updated: { subscribe: writable(false).subscribe, check: async () => false },
  });
  // One author per avatar fill, each once linked (a user id) and once unlinked (a name only).
  let { authors }: { authors: string[] } = $props();
  const postForm = { id: 'avatar-contrast', valid: false, posted: false, errors: {}, constraints: {}, data: { _kind: 'postTeamChatMessage', body: '' } };
  let messages = $derived([true, false].flatMap((linked, half) => authors.map((name, i) => {
    const seq = half * authors.length + i + 1;
    return { nodeId: `message-${seq}`, seq, body: 'Fixture message.', at: '2026-11-02T00:00:00Z', authorUserId: linked ? `fixture-user-${i}` : null, authorWorkerId: null, authorName: name, sessionId: null, replyToSeq: null, mentions: [], urn: null, teamTags: [] };
  })));
</script>
<TeamChatThread {messages} total={messages.length} filter={{ kind: 'none' }} postForm={postForm as never} draft={{ body: '' }} heightClass="h-[2400px]" pollMs={0} />
