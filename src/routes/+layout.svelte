<script lang="ts">
  import '../app.css';
  import NavigationFeedback from '$lib/components/NavigationFeedback.svelte';
  import { installSuspendedFetchGuard } from '$lib/suspended-fetch';
  import Nav from '$lib/components/Nav.svelte';
  import { onMount } from 'svelte';
  import { dropApproveRefusalOnLeave, settleApproveRefusalForDocument } from '$lib/approve-refusal-marker';
  import { afterNavigate } from '$app/navigation';
  import { browser } from '$app/environment';
  import { readStoredTheme, resolveDark, writeStoredTheme, type ThemePreference } from '$lib/theme';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  // portal#3176: in the script, not `onMount`, so it runs before any page or error page below reads the copy.
  if (browser) settleApproveRefusalForDocument();
  // Here, because a node page is destroyed before anything it registered could hear that it was left.
  // After, not before, the navigation: another guard may cancel it.
  afterNavigate(dropApproveRefusalOnLeave);

  // #419: Light, Dark or System. Until the stored choice is read on mount the
  // page is dark, as it always was.
  let theme = $state<ThemePreference>('dark');
  let systemDark = $state(true);
  const dark = $derived(resolveDark(theme, systemDark));

  onMount(() => {
    // portal#3755: a fetch the server answers as a suspended person's refusal goes to the suspended page, once.
    const uninstallSuspendedGuard = installSuspendedFetchGuard(window);
    theme = readStoredTheme(localStorage);
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    systemDark = query.matches;
    const follow = (e: MediaQueryListEvent) => (systemDark = e.matches);
    query.addEventListener('change', follow);
    return () => {
      query.removeEventListener('change', follow);
      uninstallSuspendedGuard();
    };
  });

  $effect(() => {
    document.documentElement.classList.toggle('dark', dark);
  });

  function setTheme(next: ThemePreference) {
    theme = next;
    writeStoredTheme(localStorage, next);
  }
</script>

<NavigationFeedback />

<div class="min-h-screen {dark ? 'bg-zinc-950 text-zinc-100' : 'bg-zinc-50 text-zinc-900'}">
  <Nav user={data.user} suspended={'suspended' in data && data.suspended === true} {dark} {theme} onSetTheme={setTheme} />
  <main>
    {@render children()}
  </main>
</div>
