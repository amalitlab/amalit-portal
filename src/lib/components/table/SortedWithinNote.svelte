<script lang="ts">
  // portal#3633: a grid that holds one window of a longer list (a page, a capped read) and is sorted in the browser by a
  // column only the portal can compute orders that window, not the list. One line says so; the grids render it only while
  // that is true (`!serverSort.manualSorting` on a windowed list).
  import { t } from '$lib/i18n/t';
</script>

<p class="text-xs text-zinc-500 dark:text-zinc-400" data-sorted-within>{t('app.tasks.pager.sort-note', 'Sorted within this page')}</p>
