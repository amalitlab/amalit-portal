<script lang="ts">
  import { onMount } from 'svelte';
  import { suspendedAccountStrings as s } from '$lib/i18n/suspended-account-strings';

  // portal#3746: shown instead of the app when the server answers ACCOUNT_SUSPENDED. It replaces the page it is
  // mounted over (an error boundary), so the heading takes focus: a screen-reader user hears that the page changed.
  let heading: HTMLHeadingElement | undefined = $state();
  onMount(() => heading?.focus());
</script>

<svelte:head><title>{s.pageTitle()}</title></svelte:head>

<div data-testid="suspended-account" class="mx-auto max-w-xl px-4 py-16 text-center">
  <h1 bind:this={heading} tabindex="-1" class="mb-6 text-3xl font-bold text-zinc-900 outline-none dark:text-white">{s.heading()}</h1>

  <div class="space-y-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
    <p>{s.nothingDeleted()}</p>
    <p>{s.comesBack()}</p>
    <p>{s.askSupport()}</p>
  </div>

  <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
    <!-- A full-page load, as the account page's own Sign out: the route clears the cookies and redirects. -->
    <a
      href="/auth/signout"
      data-sveltekit-reload
      class="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
    >{s.signOut()}</a>
    <!-- The public contact form: it sends no credential, so it works while the account is suspended. -->
    <a
      href="/contact"
      class="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
    >{s.contactSupport()}</a>
  </div>
</div>
