<script lang="ts">
  /**
   * Changed by someone else lately (sharing E3), on a note's or a shared
   * folder's row. A neutral dot — never a sync colour, which is the pill's
   * alone (golden rule 4).
   */
  import { LL } from '@ohhi/i18n/i18n-svelte'

  let { path }: { path: string } = $props()
</script>

<span data-testid="change-tick:{path}" title={$LL.web.shared.tick()} class="relative inline-flex shrink-0">
  <span aria-hidden="true" class="size-1.5 rounded-full bg-base-content/70"></span>
  <span class="sr-only">{$LL.web.shared.tick()}</span>
</span>
