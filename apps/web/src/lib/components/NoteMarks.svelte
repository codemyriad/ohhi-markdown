<script lang="ts">
  /**
   * What a note's row says beside its name, wherever notes are rows — the
   * tree and the navigator's one-folder list (`navigation-shaping` N8): a
   * tick when someone else changed it lately, who is in it, and its pill when
   * the row policy gives it one (`tree-status.ts` › `noteRowStatus`).
   */
  import type { PillStatus } from '../pill-status.js'
  import type { Peer } from '../presence.js'
  import ChangeTick from './ChangeTick.svelte'
  import PresenceChip from './PresenceChip.svelte'
  import SyncPill from './SyncPill.svelte'

  interface Props {
    path: string
    changed?: boolean
    peers?: readonly Peer[]
    /** The row's pill, already decided; null draws none. */
    status?: PillStatus | null
  }

  let { path, changed = false, peers = [], status = null }: Props = $props()
</script>

<span class="flex shrink-0 items-center gap-1.5">
  {#if changed}<ChangeTick {path} />{/if}
  <PresenceChip {peers} testid="tree-presence:{path}" />
  {#if status}
    <SyncPill {status} testid="sync-pill:{path}" />
  {/if}
</span>
