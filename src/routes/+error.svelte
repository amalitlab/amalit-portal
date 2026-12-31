<script lang="ts">
  import ErrorPage from '$lib/components/ErrorPage.svelte';
  import SuspendedAccount from '$lib/components/SuspendedAccount.svelte';
  import { page } from '$app/stores';
  import { ACCOUNT_SUSPENDED } from '$lib/suspension-code';
  import ApproveRefusalNote from '$lib/components/ApproveRefusalNote.svelte';
  import ApplyRefreshFailedNote from '$lib/components/tickers/ApplyRefreshFailedNote.svelte';
  import TickerRefreshFailedNote from '$lib/components/tickers/TickerRefreshFailedNote.svelte';
  import { t } from '$lib/i18n/t';
</script>

<!-- portal#1462: a worker page's failed refresh (its data request failing) lands HERE, not on a nested boundary
     (Cedar's QA on b3fa8201, #1471). The note reads the worker from the URL, since this boundary gets no params.
     portal#1497: same for a TICKER page's failed refresh — a boundary above the ticker route
     catches a failed layout load, so the ticker note rides here too and no-ops off ticker routes. -->
{#if $page.error?.code === ACCOUNT_SUSPENDED}
  <!-- portal#3746: the server refused this credential's request as ACCOUNT_SUSPENDED: one page, not an error card. -->
  <SuspendedAccount />
{:else}
  <ErrorPage homeHref="/" homeLabel={t('app.error.home', 'Go home')}>
    <ApproveRefusalNote />
    <ApplyRefreshFailedNote />
    <TickerRefreshFailedNote />
  </ErrorPage>
{/if}
