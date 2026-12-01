<script lang="ts">
  /**
   * The navigator column (chrome U2, U3, shell-polish P3): a header row
   * carrying pin / unpin (the tab strip's height: both read `--ed-size-strip`), the
   * actions cluster, the person's favourites while there are any
   * (`navigation-shaping` N3), the Files section — the tree, or one folder at
   * a time (N8), behind a switch in its header — and the vault row — switcher, settings —
   * with a resize handle on its edge. The vault's sync rollup
   * left the row (Round 2, P7): the toolbar's `sync` readout is the one
   * door to Shared now. Pin and unpin are icons (P7): in the drawer, *Pin
   * as a column*; in a column this device pinned, *Unpin* back to the
   * layout's own setting. Layout state is `shell-layout`'s; every action is
   * a callback, so this stays a view.
   */
  import { tick, untrack } from 'svelte'
  import { FolderOpen, ListTree, Pin, PinOff, Settings } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { rootShareKind, type VaultEntry } from '../config.js'
  import { TREE_WIDTH } from '../layout.js'
  import type { Navigation } from '../navigation.svelte.js'
  import { filesView, switchFilesView } from '../navigator-view.svelte.js'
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
  import FolderList from './FolderList.svelte'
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
   * to the first row of the Files section — the tree's, or the list's — or,
   * with nothing in it, to its New note.
   */
  function focusTree(): void {
    const target =
      host?.querySelector<HTMLElement>('[data-testid="file-tree"] [role="treeitem"]') ??
      host?.querySelector<HTMLElement>('[data-testid="folder-list-rows"] button') ??
      host?.querySelector<HTMLElement>('[data-testid="new-file"]')
    target?.focus()
  }

  /** Which view of Files is drawn: one value for every navigator on screen, kept on the device (N8). */
  const view = $derived(filesView.view)
  /**
   * A folder the navigator is asked about (`layout.revealDir`), answered ONCE
   * by whichever view is on show and then taken back, so neither view replays
   * it later — the tree drawn again by the switch does not unfold a folder
   * the person folded since. An ask made in another vault is dropped, never
   * written into this one's record.
   *
   * The tree answers its own (it unfolds, scrolls, and makes the folder the
   * New-note target) and says so through `onRevealed`. The list answers by
   * what was asked: a folder someone asked to SEE (a favourite folder's row,
   * the toolbar's path) is listed — a place the person asked for, which is
   * not the list following the open note (D10); a folder just MADE leaves the
   * list on the folder it was made in, with the new row brought into view.
   */
  const ask = (): typeof layout.revealDir => (layout.revealDir?.room === workspace.room ? layout.revealDir : null)
  const answered = (): void => void (layout.revealDir = null)
  $effect(() => {
    const raw = layout.revealDir
    if (!raw) return
    untrack(() => {
      if (raw.room !== workspace.room) return answered()
      if (filesView.view !== 'list') return
      answered()
      if (raw.kind === 'show') filesView.setFolder(workspace.room, raw.path)
      else void showCreated(raw.path)
    })
  })
  /** A folder just made, in the list: its row scrolled to, and focused unless the keyboard is elsewhere. */
  async function showCreated(path: string): Promise<void> {
    await tick()
    const row = [...(host?.querySelectorAll<HTMLElement>('[data-testid^="list-folder:"]') ?? [])].find(
      (el) => el.dataset.testid === `list-folder:${path}`
    )
    if (!row) return
    row.scrollIntoView?.({ block: 'nearest' })
    const active = document.activeElement
    if (!active || active === document.body || host?.contains(active)) row.focus({ preventScroll: true })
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
  <!-- The header row: the tab strip's height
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
      onReveal={(path) => layout.askReveal(path, 'show')}
      onNotice={(text) => workspace.flash({ level: 'info', text })}
      onEmptied={focusTree}
    />
  {/if}
  <!-- The two views of Files, as a toggle pair in whichever header is drawn. -->
  {#snippet switcher()}
    <div role="group" aria-label={$LL.web.tree.view.label()} class="flex shrink-0 items-center gap-0.5 [--ed-control-width:var(--ed-size-control-narrow)]">
      <IconButton
        label={$LL.web.tree.view.tree()}
        icon={ListTree}
        pressed={view === 'tree'}
        testid="files-view:tree"
        onclick={() => switchFilesView('tree')}
      />
      <IconButton
        label={$LL.web.tree.view.list()}
        icon={FolderOpen}
        pressed={view === 'list'}
        testid="files-view:list"
        onclick={() => switchFilesView('list')}
      />
    </div>
  {/snippet}
  <div data-testid="navigator-files" data-view={view} class="min-h-0 flex-1">
    {#if view === 'list'}
      <FolderList
        files={workspace.ui.files}
        records={workspace.ui.records}
        selected={selectedPath}
        vaultKey={workspace.room}
        {vaultName}
        mounts={workspace.ui.mounts}
        rootShared={workspace.ui.linked}
        presenceByRoom={workspace.ui.presenceByRoom}
        self={workspace.user.name}
        presence={workspace.ui.presenceByPath}
        changed={ticks}
        isFavourite={favourites ? (path) => favourites.has(path) : undefined}
        {browse}
        {switcher}
        onSelect={onOpen}
        onOp={handleOp}
        onNotice={(level, text, path) => workspace.flash({ level, text, path })}
      />
    {:else}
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
        reveal={ask()}
        onRevealed={answered}
        isFavourite={favourites ? (path) => favourites.has(path) : undefined}
        {browse}
        {switcher}
        onSelect={onOpen}
        onOp={handleOp}
        onNotice={(level, text, path) => workspace.flash({ level, text, path })}
      />
    {/if}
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
