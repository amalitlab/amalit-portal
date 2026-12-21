<script lang="ts">
  import { t } from '$lib/i18n/t';
  import type { SentByAppMark } from '$lib/types';

  // portal#3533: the line under a message an App sent for a person. "for someone", never "for a member": the record
  // does not say the person belongs to the App (hrn:node:hadronmemory.com:specs:cor:acl:010:01). No App id and no person's name, ever.
  let { mark }: { mark: SentByAppMark | null | undefined } = $props();

  // Four whole sentences, not a sentence built from a translated fragment: a translator orders each one.
  const text = $derived.by(() => {
    if (!mark) return null;
    if (mark.appName) {
      const app = mark.appName;
      return mark.forYou
        ? t('chat.sent-by-app.named-for-you', 'Sent by {app} for you', { app })
        : t('chat.sent-by-app.named-for-someone', 'Sent by {app} for someone', { app });
    }
    return mark.forYou
      ? t('chat.sent-by-app.unnamed-for-you', 'Sent by an App for you')
      : t('chat.sent-by-app.unnamed-for-someone', 'Sent by an App for someone');
  });
</script>

{#if text}
  <p data-testid="sent-by-app" class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{text}</p>
{/if}
