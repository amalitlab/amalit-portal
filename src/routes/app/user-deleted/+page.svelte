<script lang="ts">
  import { BRAND } from '$lib/brand';
  import { adminDeleteStrings } from '$lib/i18n/admin-delete-user-strings';
</script>

<!-- portal#3690 — where a plain form post lands after an admin deleted another account. No load reads the account, and
     nothing about it is in the URL or on the page: the account is gone and a read by its reference would 404. -->
<svelte:head><title>{adminDeleteStrings.doneHeading()} · {BRAND}</title></svelte:head>

<section class="max-w-lg space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" data-testid="admin-delete-done-page">
  <h1 class="font-medium text-zinc-900 dark:text-white">{adminDeleteStrings.doneHeading()}</h1>
  <p class="text-sm text-zinc-600 dark:text-zinc-400">{adminDeleteStrings.doneBody()}</p>
  <p><a href="/app/dashboard" class="text-sm font-medium text-indigo-700 underline dark:text-indigo-300">{adminDeleteStrings.doneLink()}</a></p>
</section>
