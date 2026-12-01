<script lang="ts">
  /**
   * What a shared folder's row says about the share, wherever folders are
   * rows — the tree and the navigator's one-folder list (`navigation-shaping`
   * N8): its people and its sync state while the share is live, the missing
   * link when this device holds no key for it, and a quiet word while it is
   * attaching or folding back.
   *
   * The pill is the host's rollup, drawn as it is (golden rule 4): nothing
   * here decides or restyles a status.
   */
  import { KeyRound } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import type { PillStatus } from '../pill-status.js'
  import { onlinePeers, stackFor, uniquePeers, type PresenceByPath } from '../presence.js'
  import { mountTone } from '../share-status.js'
  import type { MountInfo } from '../workspace.svelte.js'
  import PresenceChip from './PresenceChip.svelte'
  import SyncPill from './SyncPill.svelte'

  interface Props {
    mount: MountInfo
    /** The share's rollup (`tree-status.ts` › `mountRollup`); absent reads as offline. */
    status?: PillStatus
    /** Who is in each note (`ui.presenceByPath`). */
    presence?: PresenceByPath
    /** Names online per room. */
    presenceByRoom?: Record<string, string[]>
    /** Your own announced name: never on a chip. */
    self?: string
    class?: string
  }

  let { mount, status, presence = {}, presenceByRoom = {}, self = '', class: klass = '' }: Props = $props()

  const t = $derived($LL.web.tree)
  const m = $derived($LL.web.mounts)
  const tone = $derived(mountTone(mount.provenance, mount.foreign))
  const state = $derived(mount.status ?? 'active')
</script>

<span class="flex shrink-0 items-center gap-1.5 {klass}">
  {#if state === 'active'}
    <!-- One chip for the folder's people (P7): whoever is in a note under it
         or online in its room. Whose share it is stays in words for assistive
         tech; in the tree the extent line carries the tint. -->
    <PresenceChip
      peers={uniquePeers([
        ...stackFor(presence, mount).all,
        ...onlinePeers({ [mount.room]: presenceByRoom[mount.room] ?? [] }, self),
      ])}
      testid="mount-presence:{mount.path}"
    />
    <SyncPill status={status ?? 'offline'} testid="sync-pill:{mount.path}" />
    <span data-testid="mount-badge:{mount.path}" data-state="active" class="sr-only">
      {tone === 'yours' ? t.shared_by_you() : t.shared_with_you()}
    </span>
  {:else if state === 'needs-token'}
    <!-- No pill, by design: this mount has no relay to be in sync with, so it
         is not offline — this device has no key for it (spike S10 Q2).
         Provenance-tinted like the badge it replaces, with its own icon so
         the two never read alike. -->
    <span
      data-testid="mount-badge:{mount.path}"
      data-state="needs-token"
      title={m.link_needed_title()}
      class="inline-flex items-center gap-0.5 rounded border border-dashed px-1 py-0.5 text-[10px] font-medium text-base-content
        {tone === 'yours' ? 'border-primary bg-primary/10' : 'border-secondary bg-secondary/10'}"
    >
      <KeyRound size={12} aria-hidden="true" />
      <span aria-hidden="true">{m.link_needed()}</span>
      <span class="sr-only">{m.link_needed_sr()}</span>
    </span>
  {:else}
    <!-- Transient, and quiet with it: the adopt/absorb machines finish on
         their own and there is nothing to act on. -->
    <span
      data-testid="mount-badge:{mount.path}"
      data-state={state}
      title={state === 'adopting' ? m.attaching_title() : m.folding_back_title()}
      class="inline-flex items-center gap-0.5 rounded border border-base-300 px-1 py-0.5 text-[10px] text-base-content/70 italic"
    >
      {state === 'adopting' ? m.attaching() : m.folding_back()}
    </span>
  {/if}
</span>
