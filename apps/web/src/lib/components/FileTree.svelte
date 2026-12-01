<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { ChevronDown, ChevronRight, ChevronsDownUp, FilePlus, FolderPlus, KeyRound, LayoutGrid, ListFilter } from '@lucide/svelte'
  import { melt } from '@melt-ui/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { pillStatus, type PillStatus, type SyncRecord } from '../sync-record.svelte.js'
  import type { FileRow, MountInfo } from '../workspace.svelte.js'
  import {
    buildTree,
    containingDir,
    dirPaths,
    filterRows,
    mountRoots,
    planDrop,
    treeMenuItems,
    type TreeFilter,
    type TreeMenuItem,
    type TreeMenuTarget,
    type TreeNode,
    type TreeOp,
  } from '../tree-model.js'
  import {
    defaultFolds,
    foldAll,
    isFolded,
    loadFolds,
    revealNote,
    saveFolds,
    toggleFold,
    unfoldTo,
    type FoldState,
  } from '../tree-folds.js'
  import { inRelayMount, mountRollup, rowStatus } from '../tree-status.js'
  import { inQuietMount, mountHasRelay, mountTone } from '../share-status.js'
  import { onlinePeers, presenceFor, stackFor, uniquePeers, type PresenceByPath } from '../presence.js'
  import DropdownMenu from '../ui/DropdownMenu.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import MenuItem from '../ui/MenuItem.svelte'
  import PresenceChip from './PresenceChip.svelte'
  import SyncPill from './SyncPill.svelte'
  import TreeContextMenu from './TreeContextMenu.svelte'

  interface Props {
    files: FileRow[]
    records: Record<string, SyncRecord>
    selected: string | null
    /**
     * The vault the folds are remembered under, on this device
     * (`navigation-shaping` N1, `tree-folds.ts`). Without one the folds live
     * only as long as this tree does.
     */
    vaultKey?: string
    /**
     * Bumped by the host when it rewrote this vault's stored folds — a rename
     * followed (`renameStoredFolds`) — so the tree reads them again.
     */
    foldsEpoch?: number
    /** Shared subtrees (mount roots) — badges, rollups and the provenance filter (R3.2). */
    mounts: MountInfo[]
    /** The whole vault is shared (badge/filter treat everything as shared). */
    rootShared: boolean
    /** Names online per room — the people on a shared folder's chip (chrome U4, P7). */
    presenceByRoom?: Record<string, string[]>
    /** Your own announced name: never on a chip (the room's awareness counts you too). */
    self?: string
    /**
     * Who is in each note (sharing E1, `ui.presenceByPath`): a `PresenceChip`
     * on the note's row, and on a mount root with whoever is online in its
     * room (P7). The cap and the order are `presence.ts`'s; `{}` when alone
     * draws nothing (R6).
     */
    presence?: PresenceByPath
    /**
     * Notes someone else changed in the last hour, and the mount roots that
     * hold one (sharing E3, `changes.ts` › `changeTicks`): a small tick on
     * the row. The host re-reads it on its clock, so a tick ages out.
     */
    changed?: ReadonlySet<string>
    /** A folder to expand, focus as the context and scroll to (a NEW object each time). */
    reveal?: { path: string } | null
    /**
     * Whether a path is one of the person's favourites (`navigation-shaping`
     * N3). Given, a note's and a folder's menu offer to add or remove it;
     * absent, the menu has no such item.
     */
    isFavourite?: (path: string) => boolean
    /**
     * The layout offers the folder browser (`navigation-shaping` N5): the
     * header gets a *Browse* button — at the New-note folder, or the top of
     * the vault when there is none — and a folder's menu *Browse this
     * folder*. Both ask the host with a `browse` op. Absent: neither.
     */
    browse?: boolean
    /**
     * Open a note. `background` = Mod+click, the browser gesture for "a tab,
     * but stay here" (tab-groups B5).
     */
    onSelect: (path: string, opts?: { background?: boolean }) => void
    onOp: (op: TreeOp) => void
    /**
     * Feedback to a refused gesture (drop rejected, F2/Delete on a mount
     * root): the host flashes it — a toast, not a log entry (spike S22 Q1).
     */
    onNotice: (level: 'warn' | 'error', text: string, path?: string) => void
  }

  let {
    files,
    records,
    selected,
    vaultKey,
    foldsEpoch = 0,
    mounts,
    rootShared,
    presenceByRoom = {},
    self = '',
    presence = {},
    changed = new Set<string>(),
    reveal = null,
    isFavourite,
    browse = false,
    onSelect,
    onOp,
    onNotice,
  }: Props = $props()

  let host = $state<HTMLElement>()

  const t = $derived($LL.web.tree)
  const m = $derived($LL.web.mounts)
  const FILTER_VALUES: TreeFilter[] = ['all', 'local', 'shared']
  let filter = $state<TreeFilter>('all')

  const mountByPath = $derived(new Map(mounts.map((mo) => [mo.path, mo])))
  /**
   * Two lists on purpose. The provenance filter counts EVERY mount — a
   * needs-token mount's files are shared, not local (spike S10 Q2) — while
   * only a mount with a relay may carry a pill or feed a rollup.
   */
  const relayPaths = $derived(mounts.filter(mountHasRelay).map((mo) => mo.path))
  /** The rows the provenance filter lets through. */
  const filteredRows = (): FileRow[] => filterRows(files, filter, mounts, rootShared) as FileRow[]
  const tree = $derived(buildTree(filteredRows()))
  /** Per RELAY-attached mount root: the worst of its docs + its folder doc (Fork 3 B1). */
  const rollups = $derived(
    new Map(
      mounts
        .filter(mountHasRelay)
        .map((mo) => [mo.path, mountRollup(files, records, mo.path, mo.room)])
    )
  )
  /**
   * Which folders are folded (`tree-folds.ts`): one immutable state, replaced
   * through `setFolds` so every change is also written for this vault.
   */
  let folds = $state.raw<FoldState>(defaultFolds())
  /** True until the open note has been looked at once since this tree (or vault) came up. */
  let firstSelection = true
  /**
   * The folder New note / New folder create in, when the person chose one:
   * the last folder clicked, `''` for the vault root (a click on the tree's
   * empty space), or null — nothing chosen, so the open note's folder.
   */
  let contextDir = $state<string | null>(null)
  /** What `folds` was read for; null before the first read. */
  let foldsOf: { key: string | undefined; epoch: number } | null = null
  // Before the first render; again when the vault under the tree really
  // changes — that is another vault's tree, so the chosen folder goes too —
  // and when the host says the stored folds were rewritten under it.
  $effect.pre(() => {
    const key = vaultKey
    const epoch = foldsEpoch
    const switched = !foldsOf || foldsOf.key !== key
    if (!switched && foldsOf?.epoch === epoch) return
    foldsOf = { key, epoch }
    if (switched) {
      folds = key ? loadFolds(key) : defaultFolds()
      firstSelection = true
      contextDir = null
    } else if (key) {
      // Every change here was written as it was made, so what is stored is
      // what this tree held, with the renames followed.
      folds = loadFolds(key)
    }
  })

  /** Never pruned against `files`: that list may still be filling (`tree-folds.ts`, *Pruning*). */
  function setFolds(next: FoldState): void {
    if (next === folds) return
    folds = next
    if (vaultKey) saveFolds(vaultKey, next)
  }

  /** Where New note / New folder create. */
  const targetDir = $derived(contextDir !== null ? contextDir : containingDir(selected, 'text'))

  /** The pill a file row shows, if any: quiet when good, loud when not (Fork 3 B2/B4). */
  function statusFor(node: TreeNode): PillStatus | null {
    const rec = records[node.guid]
    if (!rec) return null
    // Inside a mount with no relay there is nothing to be in sync with: those
    // records never connect, and an offline dot would blame the network for a
    // missing key (spike S10 Q2, golden rule 4).
    if (inQuietMount(node.path, mounts)) return null
    return rowStatus(pillStatus(rec), inRelayMount(node.path, relayPaths, rootShared))
  }

  /** One click folds or unfolds a folder, and makes it where New note creates (N1). */
  function clickDir(node: TreeNode): void {
    setFolds(toggleFold(folds, node.path))
    contextDir = node.path
  }

  /**
   * A click on the tree's empty space — not on a row — picks the vault root:
   * the way back out of a focused folder for New note / New folder.
   */
  function clickRoot(e: MouseEvent): void {
    if (e.target === e.currentTarget) contextDir = ''
  }

  function clickFile(path: string, e: MouseEvent): void {
    contextDir = null
    onSelect(path, { background: e.metaKey || e.ctrlKey })
  }

  function collapseAll(): void {
    setFolds(foldAll(folds, dirPaths(files)))
  }

  /**
   * Scroll a row into view AFTER Svelte has flushed: the ancestors just
   * expanded — and a row just created — are not in the DOM until it has.
   */
  function scrollToRow(testid: string): void {
    void tick().then(() => {
      host
        ?.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testid)}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    })
  }

  $effect(() => {
    if (!reveal) return
    const path = reveal.path
    // Untracked: this runs when a reveal is asked for, not whenever a fold changes.
    untrack(() => {
      // A folder the Local / Shared filter is hiding cannot be shown by
      // unfolding: without this the ask would reveal nothing and still move
      // the New-note target. It exists, so the filter gives way.
      if (filter !== 'all' && !dirPaths(filteredRows()).includes(path) && dirPaths(files).includes(path)) filter = 'all'
      setFolds(unfoldTo(folds, path))
    })
    contextDir = path
    scrollToRow(`dir-item:${path}`)
  })

  /**
   * Reveal the active file — Obsidian's behaviour, and the reason a note
   * opened from anywhere (the palette, a link, a new note made in a folded
   * folder) is visible in the tree rather than hidden somewhere in it.
   *
   * It unfolds that note's ancestors and nothing else, and only when the
   * selection CHANGES (N1): the folds are read untracked, so folding an
   * ancestor of the open note stays folded until another note is opened; and
   * a tree mounted again over the note it already revealed (the drawer
   * reopening, a relaunch) leaves the folds as the person left them.
   */
  $effect(() => {
    const path = selected
    if (!path) return
    untrack(() => {
      const already = firstSelection && folds.revealed === path
      firstSelection = false
      if (!already) setFolds(revealNote(folds, path))
    })
    scrollToRow(`file-item:${path}`)
  })

  // ---- context menu ----

  interface MenuState {
    x: number
    y: number
    label: string
    target: TreeMenuTarget
    items: TreeMenuItem[]
  }
  let menu = $state<MenuState | null>(null)
  /** The row that opened the menu — focus goes back to it on close. */
  let menuOrigin: HTMLElement | null = null

  function labelFor(target: TreeMenuTarget): string {
    return target.kind === 'root' ? t.root_actions() : t.actions_for({ path: target.path })
  }

  function openMenu(e: Event, target: TreeMenuTarget, at?: { x: number; y: number }): void {
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
    let point = at
    if (!point && e instanceof MouseEvent && (e.clientX || e.clientY)) {
      point = { x: e.clientX, y: e.clientY }
    }
    if (!point) {
      // Keyboard invocation: hang the menu off the row's bottom-left corner.
      const r = el?.getBoundingClientRect()
      point = { x: r ? r.left + 8 : 24, y: r ? r.bottom : 24 }
    }
    menuOrigin = el
    // Right-click focuses nothing on its own in Chromium, so take focus here:
    // the menu restores focus to this element when it closes.
    el?.focus?.()
    menu = {
      ...point,
      label: labelFor(target),
      target,
      items: treeMenuItems(target, {
        mounts,
        rootShared,
        ...(isFavourite && target.kind !== 'root' ? { favourite: isFavourite(target.path) } : {}),
        browse,
      }),
    }
  }

  /**
   * Row keys: Shift+F10 / Menu open the same menu; F2 renames and Delete
   * deletes (through the same dialogs the menu uses) — chrome U3.
   */
  function rowKey(e: KeyboardEvent, target: TreeMenuTarget): void {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      openMenu(e, target)
      return
    }
    if (target.kind === 'root') return
    // F2 / Delete bypass the menu, so they need the menu's refusal: a mount
    // root is owned by another mount session and cannot be renamed or deleted
    // from the tree. The reason is spoken, not swallowed.
    if (mountByPath.has(target.path) && (e.key === 'F2' || e.key === 'Delete')) {
      e.preventDefault()
      onNotice(
        'warn',
        e.key === 'F2'
          ? m.reason.mount_root_rename({ path: target.path })
          : m.reason.mount_root_delete({ path: target.path }),
        target.path
      )
      return
    }
    if (e.key === 'F2') {
      e.preventDefault()
      onOp({ type: 'rename', path: target.path, kind: target.kind })
    } else if (e.key === 'Delete') {
      e.preventDefault()
      onOp({ type: 'delete', path: target.path, kind: target.kind })
    }
  }

  function closeMenu(): void {
    menu = null
    menuOrigin?.focus()
    menuOrigin = null
  }

  function runMenu(item: TreeMenuItem): void {
    const target = menu?.target
    closeMenu()
    if (!target) return
    const path = target.kind === 'root' ? '' : target.path
    switch (item.action) {
      case 'new-file':
        onOp({ type: 'new-file', dir: path })
        break
      case 'new-folder':
        onOp({ type: 'new-folder', dir: path })
        break
      case 'new-collection':
        onOp({ type: 'new-collection', dir: path })
        break
      case 'add-share':
        onOp({ type: 'add-share', dir: path })
        break
      case 'add-link':
        onOp({ type: 'add-link', path })
        break
      case 'history':
        onOp({ type: 'history', path })
        break
      case 'rename':
      case 'move':
      case 'delete':
        if (target.kind !== 'root') onOp({ type: item.action, path, kind: target.kind })
        break
      // Sharing and managing an existing share are one dialog, keyed on
      // whether the folder already is a mount root.
      case 'share':
      case 'manage':
        onOp({ type: 'share-folder', path })
        break
      case 'unshare':
        onOp({ type: 'unshare', path })
        break
      case 'unmount':
        onOp({ type: 'unmount', path })
        break
      case 'favourite-add':
      case 'favourite-remove':
        if (target.kind === 'dir' || target.kind === 'text') {
          onOp({ type: 'favourite', path, kind: target.kind, on: item.action === 'favourite-add' })
        }
        break
      case 'browse':
        onOp({ type: 'browse', path })
        break
    }
  }

  // ---- drag-and-drop arrange ----

  let dragging = $state<string | null>(null)
  /** Highlighted drop directory; '' is the tree's root area, null is none. */
  let dropDir = $state<string | null>(null)
  /**
   * The refusal under the pointer, shown on the row itself while dragging
   * (browsers show no `title` mid-drag) and as a notice if the drag ends
   * there — the reason exists in `planDrop`; it used to be thrown away.
   */
  let refusal = $state<{ dir: string; reason: string } | null>(null)
  let dropped = false
  const allPaths = $derived(new Set(files.map((f) => f.path)))
  /** Mount roots: undraggable, for the same reason Move… is disabled on them. */
  const rootPaths = $derived(mountRoots(mounts))

  function dragStart(e: DragEvent, path: string, openable: boolean): void {
    dragging = path
    dropped = false
    e.dataTransfer?.setData('text/plain', path)
    // The discriminator a pane reads during `dragover`, where only the TYPES
    // are visible (P1.2). Notes only: a folder or a binary has no doc to open,
    // so its tab would sit there under its name showing the empty launcher.
    if (openable) e.dataTransfer?.setData('application/x-editor-path', path)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  /**
   * Only a refusing tree row sets `refusal`, and leaving the tree clears it
   * (`treeLeave`) — so a row dropped on a pane (P1.2) ends quietly: "Not
   * moved" would be a lie about a move that did happen, elsewhere.
   */
  function dragEnd(): void {
    if (!dropped && refusal) onNotice('warn', t.not_moved({ reason: refusal.reason }), dragging ?? undefined)
    dragging = null
    dropDir = null
    refusal = null
    dropped = false
  }

  /**
   * A drop target lights up only when the move is actually legal — the pointer
   * carries the refusal (no drop cursor), and the row says why.
   */
  function dragOver(e: DragEvent, dir: string): void {
    e.stopPropagation()
    if (dragging === null) return
    const plan = planDrop(dragging, dir, allPaths, rootPaths)
    if (!plan.ok) {
      dropDir = null
      if (refusal?.dir !== dir || refusal.reason !== plan.reason) {
        refusal = { dir, reason: plan.reason }
      }
      return
    }
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    dropDir = dir
    refusal = null
  }

  function drop(e: DragEvent, dir: string): void {
    e.preventDefault()
    e.stopPropagation()
    const from = dragging ?? e.dataTransfer?.getData('text/plain') ?? ''
    dropped = true
    dragging = null
    dropDir = null
    refusal = null
    const plan = planDrop(from, dir, allPaths, rootPaths)
    if (plan.ok) onOp({ type: 'move-to', from, to: plan.to })
  }

  /** Leaving the tree entirely clears the highlight; row-to-row does not. */
  function treeLeave(e: DragEvent): void {
    const to = e.relatedTarget
    if (to instanceof Node && e.currentTarget instanceof Node && e.currentTarget.contains(to)) return
    dropDir = null
    refusal = null
  }

  const indent = (depth: number): number => 8 + depth * 14
  /**
   * The chevron's box and the gap after it: a note's name starts this far in,
   * under the folder names of its own level.
   */
  const CHEVRON = 24
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav
  bind:this={host}
  data-testid="file-tree"
  aria-label={t.files()}
  class="flex h-full min-h-0 flex-col"
  ondragleave={treeLeave}
>
  <!-- The toolbar stays put: the TREE scrolls, not the nav (P3). -->
  <div class="flex shrink-0 items-center gap-0.5 border-b border-base-300 bg-base-100 px-2 py-1">
    <h2 class="mr-auto pl-1 text-xs font-semibold tracking-wide text-base-content/70 uppercase">{t.files()}</h2>
    <IconButton
      label={targetDir ? t.new_note_in({ dir: targetDir }) : t.new_note()}
      icon={FilePlus}
      testid="new-file"
      onclick={() => onOp({ type: 'new-file', dir: targetDir })}
    />
    <IconButton
      label={targetDir ? t.new_folder_in({ dir: targetDir }) : t.new_folder()}
      icon={FolderPlus}
      testid="new-folder"
      onclick={() => onOp({ type: 'new-folder', dir: targetDir })}
    />
    {#if browse}
      <IconButton
        label={targetDir ? t.browse_in({ dir: targetDir }) : t.browse()}
        icon={LayoutGrid}
        testid="tree-browse"
        onclick={() => onOp({ type: 'browse', path: targetDir })}
      />
    {/if}
    <IconButton
      label={t.collapse_all()}
      icon={ChevronsDownUp}
      testid="collapse-all"
      onclick={collapseAll}
    />
    <DropdownMenu placement="bottom-end" testid="tree-filter-menu">
      {#snippet trigger(attrs)}
        <button
          use:melt={attrs}
          data-testid="tree-filter"
          class="inline-flex min-h-ed-control items-center gap-1 rounded px-1.5 text-xs text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary
            {filter !== 'all' ? 'bg-base-200 text-base-content' : ''}"
        >
          <ListFilter size={14} aria-hidden="true" />
          <span class="sr-only">{t.filter_label()}</span>
          <span>{t.filter[filter]()}</span>
        </button>
      {/snippet}
      {#snippet children({ item })}
        {#each FILTER_VALUES as value (value)}
          <MenuItem
            {item}
            checked={filter === value}
            testid="tree-filter:{value}"
            onSelect={() => (filter = value)}
          >
            {t.filter_option[value]()}
          </MenuItem>
        {/each}
      {/snippet}
    </DropdownMenu>
  </div>

  {#snippet nodeView(node: TreeNode, depth: number)}
    {@const target = { kind: node.kind, path: node.path } as TreeMenuTarget}
    {@const mount = node.kind === 'dir' ? mountByPath.get(node.path) : undefined}
    {@const folded = node.kind === 'dir' && isFolded(folds, node.path)}
    <li role="none" class={mount ? 'relative' : ''}>
      {#if node.kind === 'dir'}
        {#if mount}
          <!-- The shared subtree's extent, without a dot on every row (Fork 3 B3). -->
          <span
            aria-hidden="true"
            class="pointer-events-none absolute top-8 bottom-0 w-0.5 {mountTone(
              mount.provenance,
              mount.foreign
            ) === 'yours'
              ? 'bg-primary/40'
              : 'bg-secondary/40'}"
            style="left: {indent(depth) + 9}px"
          ></span>
        {/if}
        <button
          role="treeitem"
          aria-expanded={!folded}
          aria-selected={contextDir === node.path}
          data-testid="dir-item:{node.path}"
          draggable="true"
          onclick={() => clickDir(node)}
          oncontextmenu={(e) => openMenu(e, target)}
          onkeydown={(e) => rowKey(e, target)}
          ondragstart={(e) => dragStart(e, node.path, false)}
          ondragend={dragEnd}
          ondragover={(e) => dragOver(e, node.path)}
          ondrop={(e) => drop(e, node.path)}
          style="padding-left: {indent(depth) - 2}px"
          class="group/row flex h-ed-row w-full items-center gap-1 border-l-2 pr-3 text-left text-sm
            {dropDir === node.path
            ? 'inset-ring-2 inset-ring-primary border-transparent bg-primary/10 text-base-content'
            : contextDir === node.path
              ? 'border-primary text-base-content'
              : 'border-transparent text-base-content/80 hover:bg-base-200'}"
        >
          <span
            data-testid="dir-chevron:{node.path}"
            aria-hidden="true"
            class="inline-flex size-5 shrink-0 items-center justify-center text-base-content/70"
          >
            {#if folded}<ChevronRight size={14} />{:else}<ChevronDown size={14} />{/if}
          </span>
          <span class="truncate font-medium">{node.name}</span>
          {#if changed.has(node.path)}{@render changeTick(node.path)}{/if}
          {#if refusal?.dir === node.path}
            <span
              data-testid="drop-refusal"
              class="ml-auto truncate text-[10px] text-base-content/70 italic"
            >
              {refusal.reason}
            </span>
          {:else if mount}
            {@const tone = mountTone(mount.provenance, mount.foreign)}
            {@const state = mount.status ?? 'active'}
            {@const whose = tone === 'yours' ? t.shared_by_you() : t.shared_with_you()}
            <span class="ml-auto flex shrink-0 items-center gap-1.5">
              {#if state === 'active'}
                <!-- One chip for the folder's people (P7): whoever is in a
                     note under it or online in its room — the `👥 N` badge's
                     count, now with faces. Whose share it is stays in words
                     for assistive tech; the extent line carries the tint. -->
                <PresenceChip
                  peers={uniquePeers([...stackFor(presence, mount).all, ...onlinePeers({ [mount.room]: presenceByRoom[mount.room] ?? [] }, self)])}
                  testid="mount-presence:{node.path}"
                />
                <SyncPill
                  status={rollups.get(node.path) ?? 'offline'}
                  testid="sync-pill:{node.path}"
                />
                <span data-testid="mount-badge:{node.path}" data-state="active" class="sr-only">{whose}</span>
              {:else if state === 'needs-token'}
                <!-- No pill, by design: this mount has no relay to be in sync
                     with, so it is not offline — this device has no key for it
                     (spike S10 Q2). Provenance-tinted like the badge it
                     replaces, with its own icon so the two never read alike. -->
                <span
                  data-testid="mount-badge:{node.path}"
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
                <!-- Transient, and quiet with it: the adopt/absorb machines
                     finish on their own and there is nothing to act on. -->
                <span
                  data-testid="mount-badge:{node.path}"
                  data-state={state}
                  title={state === 'adopting' ? m.attaching_title() : m.folding_back_title()}
                  class="inline-flex items-center gap-0.5 rounded border border-base-300 px-1 py-0.5 text-[10px] text-base-content/70 italic"
                >
                  {state === 'adopting' ? m.attaching() : m.folding_back()}
                </span>
              {/if}
            </span>
          {:else if browse}
            <!-- The pointer's short way to the folder browser (`navigation-shaping`
                 N5), shown while the row is under it. Not a control of its own:
                 a tree's rows hold no second button, and the keyboard and
                 assistive tech have the row's menu and `nav.browse-folder`. -->
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <span
              data-testid="dir-browse:{node.path}"
              aria-hidden="true"
              title={t.menu.browse()}
              onclick={(e) => {
                e.stopPropagation()
                onOp({ type: 'browse', path: node.path })
              }}
              class="invisible ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded text-base-content/70 group-hover/row:visible hover:bg-base-300 hover:text-base-content"
            >
              <LayoutGrid size={14} />
            </span>
          {/if}
        </button>
        {#if !folded}
          <ul role="group">
            {#each node.children as child (child.path)}
              {@render nodeView(child, depth + 1)}
            {/each}
          </ul>
        {/if}
      {:else if node.kind === 'text'}
        {@const status = statusFor(node)}
        <button
          role="treeitem"
          aria-selected={selected === node.path}
          data-testid="file-item:{node.path}"
          draggable="true"
          onclick={(e) => clickFile(node.path, e)}
          oncontextmenu={(e) => openMenu(e, target)}
          onkeydown={(e) => rowKey(e, target)}
          ondragstart={(e) => dragStart(e, node.path, true)}
          ondragend={dragEnd}
          ondragover={(e) => dragOver(e, containingDir(node.path, 'text'))}
          ondrop={(e) => drop(e, containingDir(node.path, 'text'))}
          aria-current={selected === node.path ? 'true' : undefined}
          style="padding-left: {indent(depth) + CHEVRON}px"
          class="flex h-ed-row w-full items-center justify-between gap-2 pr-3 text-left text-sm
            {selected === node.path
            ? 'bg-primary/10 font-medium text-base-content'
            : 'text-base-content hover:bg-base-200'}"
        >
          <span class="truncate">{node.name}</span>
          <span class="flex shrink-0 items-center gap-1.5">
            {#if changed.has(node.path)}{@render changeTick(node.path)}{/if}
            <PresenceChip peers={presenceFor(presence, node.path)} testid="tree-presence:{node.path}" />
            {#if status}
              <SyncPill {status} testid="sync-pill:{node.path}" />
            {/if}
          </span>
        </button>
      {:else}
        <!-- Binaries are excluded from sync; the pill never claims them (D2f).
             They are still files, so they rename, move and delete like one. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
          role="treeitem"
          aria-selected="false"
          tabindex="0"
          data-testid="file-item:{node.path}"
          draggable="true"
          oncontextmenu={(e) => openMenu(e, target)}
          onkeydown={(e) => rowKey(e, target)}
          ondragstart={(e) => dragStart(e, node.path, false)}
          ondragend={dragEnd}
          ondragover={(e) => dragOver(e, containingDir(node.path, 'binary'))}
          ondrop={(e) => drop(e, containingDir(node.path, 'binary'))}
          style="padding-left: {indent(depth) + CHEVRON}px"
          class="flex h-ed-row w-full items-center justify-between gap-2 pr-3 text-sm text-base-content/70"
        >
          <span class="truncate">{node.name}</span>
          <span
            data-testid="binary-badge:{node.path}"
            class="shrink-0 rounded border border-base-300 px-1.5 py-0.5 text-[10px] tracking-wide text-base-content/70 uppercase"
          >
            {t.not_synced()}
          </span>
        </div>
      {/if}
    </li>
  {/snippet}

  <!-- The tree's own body is the vault root: click its empty space to make
       the root where New note creates (the foot's padding keeps some empty
       space under the last row), right-click it to create at the top level,
       drop onto it to move something back out of a folder. The keyboard's
       route to the root is the `file.new` command. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
  <ul
    role="tree"
    aria-label={t.root_label()}
    data-testid="tree-root"
    onclick={clickRoot}
    oncontextmenu={(e) => openMenu(e, { kind: 'root' })}
    ondragover={(e) => dragOver(e, '')}
    ondrop={(e) => drop(e, '')}
    class="min-h-0 flex-1 overflow-y-auto pt-1 pb-8 {dropDir === ''
      ? 'inset-ring-2 inset-ring-primary'
      : ''}"
  >
    {#each tree as node (node.path)}
      {@render nodeView(node, 0)}
    {/each}
  </ul>
</nav>

{#if menu}
  <TreeContextMenu
    x={menu.x}
    y={menu.y}
    label={menu.label}
    items={menu.items}
    onPick={runMenu}
    onClose={closeMenu}
  />
{/if}

{#snippet changeTick(path: string)}
  <!-- sharing E3: changed by someone else lately. A neutral dot — never a
       sync colour, which is the pill's alone (golden rule 4). -->
  <span data-testid="change-tick:{path}" title={$LL.web.shared.tick()} class="relative inline-flex shrink-0">
    <span aria-hidden="true" class="size-1.5 rounded-full bg-base-content/70"></span>
    <span class="sr-only">{$LL.web.shared.tick()}</span>
  </span>
{/snippet}
