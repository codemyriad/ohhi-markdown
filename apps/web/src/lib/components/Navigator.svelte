<script lang="ts">
  /**
   * The navigator column (chrome U2, U3, shell-polish P3): a header row
   * carrying pin / unpin (the tab strip's height: both read `--ed-size-strip`), the
   * actions cluster, the person's favourites while there are any
   * (`navigation-shaping` N3), the file tree, and the vault row — switcher, settings —
   * with a resize handle on its edge. The vault's sync rollup
   * left the row (Round 2, P7): the toolbar's `sync` readout is the one
   * door to Shared now. Pin and unpin are icons (P7): in the drawer, *Pin
   * as a column*; in a column this device pinned, *Unpin* back to the
   * layout's own setting. Layout state is `shell-layout`'s; every action is
   * a callback, so this stays a view.
   */
  import { Pin, PinOff, Settings } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { rootShareKind, type VaultEntry } from '../config.js'
  import { TREE_WIDTH } from '../layout.js'
  import type { Navigation } from '../navigation.svelte.js'
  import { changeTicks } from '../changes.js'
  import type { Favourites } from '../favourites.svelte.js'
  import { realClock } from '../real-clock.js'
  import { clockTick } from '../relative-time.js'
  import { getViewShell } from '../views.js'
  import type { ShellLayout } from '../shell-layout.svelte.js'
  import type { TreeOp } from '../tree-model.js'
  import IconButton from '../ui/IconButton.svelte'
  import ResizeHandle from '../ui/ResizeHandle.svelte'
  import type { Workspace } from '../workspace.svelte.js'
  import ActionsCluster from './ActionsCluster.svelte'
  import FavouritesList from './FavouritesList.svelte'
  import FileTree from './FileTree.svelte'
  import PinWideOnly from './PinWideOnly.svelte'
  import VaultSwitcher from './VaultSwitcher.svelte'

  interface Props {
    workspace: Workspace
    nav: Navigation
    layout: ShellLayout
    vaults: VaultEntry[]
    vaultName: string
    onOpen: (path: string, opts?: { background?: boolean }) => void
    onOp: (op: TreeOp) => void
    onSwitch: (entry: VaultEntry) => void
    onManage: () => void
    onSettings: () => void
    /** Set by the drawer: *Pin as a column* is offered (an icon in the header row). */
    onPin?: () => void
    /** Bumped when the vault's stored tree folds were rewritten (a rename followed). */
    foldsEpoch?: number
    /**
     * The person's favourites (N3): listed above the tree while there are
     * any, and what the tree's menu adds to and removes from. Absent, the
     * navigator has neither.
     */
    favourites?: Favourites
  }

  let {
    workspace,
    nav,
    layout,
    vaults,
    vaultName,
    onOpen,
    onOp,
    onSwitch,
    onManage,
    onSettings,
    onPin,
    foldsEpoch = 0,
    favourites,
  }: Props = $props()

  let host = $state<HTMLElement>()
  /**
   * The last favourite was removed and its list left the page: the focus goes
   * to the first row of the tree, or — an empty vault — to the tree's New note.
   */
  function focusTree(): void {
    const target =
      host?.querySelector<HTMLElement>('[data-testid="file-tree"] [role="treeitem"]') ??
      host?.querySelector<HTMLElement>('[data-testid="new-file"]')
    target?.focus()
  }

  /**
   * The tree's ops, the favourites' own kept here: they are this column's
   * list, not a file operation. Nor is *Browse* (N5): it opens a view.
   */
  function handleOp(op: TreeOp): void {
    if (op.type === 'browse') return void viewShell?.browse(op.path)
    if (op.type !== 'favourite') return onOp(op)
    if (op.on) favourites?.add({ path: op.path, kind: op.kind === 'dir' ? 'folder' : 'note' })
    else favourites?.remove(op.path)
  }

  const selectedPath = $derived(workspace.ui.selectedPath ?? null)
  /** A column this device pinned over a layout that does not have one: it can be unpinned. */
  const unpinnable = $derived(
    !onPin && layout.pinned('navigator') && layout.ownSpec.regions.navigator !== 'column'
  )
  const viewShell = getViewShell()
  /** The layout offers the folder browser: the tree gets its two doors to it (N5). */
  const browse = $derived(viewShell?.offersView('browse') ?? false)
  // svelte-ignore state_referenced_locally -- the clock is fixed at mount
  const now = clockTick(viewShell?.clock ?? realClock)
  /** Change ticks (sharing E3): notes others changed in the last hour, ageing out on the clock. */
  const ticks = $derived(
    changeTicks(
      workspace.ui.events,
      $now,
      workspace.ui.mounts.map((m) => m.path)
    )
  )
</script>

<aside
  bind:this={host}
  data-testid="navigator"
  aria-label={$LL.web.shell.navigator_label()}
  style="width: {layout.treeWidth}px"
  class="relative flex shrink-0 flex-col border-r border-base-300 bg-base-100"
>
  <!-- The header row (Chris, 2026-10-06): the tab strip's height
       (`--ed-size-strip`, as the dock panel's tab row), so the two sidebars'
       tops line up with the panes'; pin (the drawer) or unpin (a column this
       device pinned) at its right end, at the strip's control size. -->
  <div data-testid="navigator-header" class="flex h-ed-strip shrink-0 items-center justify-end border-b border-base-300 px-1 [--ed-size-control:var(--ed-size-strip-control)]">
    {#if onPin && !layout.pinsHonoured}
      <!-- A small screen (QA round 1): pins apply on wider screens only. -->
      <PinWideOnly
        pinned={layout.pinned('navigator')}
        testid="navigator-pin"
        onExplain={(text) => workspace.flash({ level: 'info', text })}
      />
    {:else if onPin}
      <IconButton label={$LL.web.shell.pin_navigator()} icon={Pin} placement="bottom" testid="navigator-pin" onclick={onPin} />
    {:else if unpinnable}
      <IconButton
        label={$LL.web.shell.unpin_navigator()}
        icon={PinOff}
        placement="bottom"
        testid="navigator-unpin"
        onclick={() => layout.unpin('navigator')}
      />
    {/if}
  </div>
  <ActionsCluster
    bindings={{
      quickOpen: nav.registry.binding('nav.quick-open'),
      search: nav.registry.binding('nav.search'),
      commands: nav.registry.binding('nav.command-palette'),
    }}
    onQuickOpen={() => nav.open('quick-open')}
    onSearch={() => nav.open('search')}
    onCommands={() => nav.open('command')}
  />
  {#if favourites && favourites.items.length > 0}
    <FavouritesList
      {favourites}
      files={workspace.ui.files}
      selected={selectedPath}
      {onOpen}
      onReveal={(path) => (layout.revealDir = { path })}
      onNotice={(text) => workspace.flash({ level: 'info', text })}
      onEmptied={focusTree}
    />
  {/if}
  <div class="min-h-0 flex-1">
    <FileTree
      files={workspace.ui.files}
      records={workspace.ui.records}
      selected={selectedPath}
      vaultKey={workspace.room}
      {foldsEpoch}
      mounts={workspace.ui.mounts}
      rootShared={workspace.ui.linked}
      presenceByRoom={workspace.ui.presenceByRoom}
      self={workspace.user.name}
      presence={workspace.ui.presenceByPath}
      changed={ticks}
      reveal={layout.revealDir}
      isFavourite={favourites ? (path) => favourites.has(path) : undefined}
      {browse}
      onSelect={onOpen}
      onOp={handleOp}
      onNotice={(level, text, path) => workspace.flash({ level, text, path })}
    />
  </div>
  <div class="flex min-w-0 items-center gap-1 border-t border-base-300 px-2 py-1">
    <VaultSwitcher current={{ room: workspace.room, name: vaultName }} {vaults} {onSwitch} {onManage} />
    {#if rootShareKind(workspace.room, workspace.ui.linked) === 'joined'}
      <!-- A share opened as a vault (join-share-brief P2): the badge a nested
           mount's row carries, on the vault itself — nothing in here is private. -->
      <span
        data-testid="vault-badge"
        data-state="joined"
        title={$LL.web.tree.root_shared_title()}
        class="inline-flex shrink-0 items-center rounded border border-secondary bg-secondary/10 px-1 py-0.5 text-[10px] font-medium text-base-content"
      >
        {$LL.web.tree.shared_with_you()}
      </span>
    {/if}
    <div class="ml-auto flex items-center gap-0.5">
      <IconButton
        label={$LL.web.shell.settings_with_binding({ binding: nav.registry.binding('app.settings') })}
        icon={Settings}
        placement="top"
        testid="open-settings"
        onclick={onSettings}
      />
    </div>
  </div>
  <ResizeHandle
    value={layout.treeWidth}
    min={TREE_WIDTH.min}
    max={TREE_WIDTH.max}
    step={TREE_WIDTH.step}
    label={$LL.web.shell.resize_navigator()}
    testid="tree-resize"
    collapseBelow={TREE_WIDTH.collapseBelow}
    onCollapse={() => (layout.treeOpen = false)}
    onChange={(px) => (layout.treeWidth = px)}
    onCommit={() => layout.commitTreeWidth()}
  />
</aside>
