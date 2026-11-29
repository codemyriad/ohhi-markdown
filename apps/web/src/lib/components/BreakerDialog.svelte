<script lang="ts">
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import Dialog from '../ui/Dialog.svelte'
  import type { HeldBatch } from '../workspace.svelte.js'

  interface Props {
    batch: HeldBatch
    /** The folder's name as the person knows it (the vault's own for the root). */
    where: string
    /** How many other rooms hold a batch and will ask after this one. */
    queued?: number
    onConfirm: () => void
    onDismiss: () => void
  }

  let { batch, where, queued = 0, onConfirm, onDismiss }: Props = $props()

  const t = $derived($LL.web.breaker)
  const SHOWN = 10
  const shown = $derived(batch.paths.slice(0, SHOWN))
  const summary = $derived(
    [
      batch.added > 0 ? t.summary.added({ count: batch.added }) : '',
      batch.changed > 0 ? t.summary.changed({ count: batch.changed }) : '',
      batch.removed > 0 ? t.summary.removed({ count: batch.removed }) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  )
</script>

<!-- Mass-change breaker (golden rule / D2): a git-branch-switch-shaped batch
     is HELD until applied — nothing is ingested or enrolled meanwhile.
     Escape = "Not now", and "Not now" lets go of nothing: the batch stays
     held and listed in the Shared view. The scrim is inert, and focus rests
     on the title (the dialog can open while the person is typing). -->
<Dialog
  role="alertdialog"
  title={t.title({ count: batch.paths.length, where })}
  description={t.description()}
  closeOnOutsideClick={false}
  focusTitle
  align="top"
  testid="breaker-dialog"
  onClose={onDismiss}
>
  {#if summary}
    <p data-testid="breaker-summary" class="mb-2 text-xs font-medium text-base-content">{summary}</p>
  {/if}
  <ul class="max-h-40 overflow-y-auto rounded bg-base-200 p-2 font-ed-mono text-[11px] text-base-content/80">
    {#each shown as p (p)}
      <li class="truncate">{p}</li>
    {/each}
    {#if batch.paths.length > SHOWN}
      <li class="text-base-content/70">{t.more({ count: batch.paths.length - SHOWN })}</li>
    {/if}
  </ul>
  <p class="mt-3 text-xs text-base-content/70">{t.choices()}</p>
  {#if queued > 0}
    <p data-testid="breaker-queue" class="mt-1 text-xs text-base-content/70">{t.queue({ count: queued })}</p>
  {/if}
  <div class="mt-4 flex justify-end gap-2">
    <button
      type="button"
      data-testid="breaker-dismiss"
      onclick={onDismiss}
      class="rounded border border-base-300 px-3 py-1.5 text-sm text-base-content/70 hover:bg-base-200"
    >
      {t.dismiss()}
    </button>
    <button
      type="button"
      data-testid="breaker-confirm"
      onclick={onConfirm}
      class="rounded bg-warning px-3 py-1.5 text-sm font-medium text-warning-content hover:bg-warning/90"
    >
      {t.apply()}
    </button>
  </div>
</Dialog>
