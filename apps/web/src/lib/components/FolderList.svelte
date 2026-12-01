<script lang="ts">
  /**
   * The navigator's Files section, one folder at a time (`navigation-shaping`
   * N8): the second view of the vault beside the tree. One folder's
   * sub-folders, then its files — what the folder browser shows of it, from
   * the same lister (`folder-browse.ts`) — in the navigator's own column. A
   * folder's row lists that folder in place; a note's row opens it the way a
   * tree row does.
   *
   * **The list stays where the person left it (D10).** It does not follow the
   * focused note: only a press here moves it — a folder's row, *Up*, a level
   * of the path line, or the target button, which goes to the open note's
   * folder. The folder is the device's, per vault (`navigator-view.svelte.ts`),
   * so a reload comes back to it; one that is no longer there shows the
   * nearest folder above it that is (`navigator-list.ts`).
   *
   * Everything a row can DO is the tree's: the same menu over the same model
   * (`tree-menu.svelte.ts`), asking the host for the same `TreeOp`s. Not here,
   * on purpose: drag and drop, and a filter.
   */
  import { tick, untrack, type Snippet } from 'svelte'
  import { ArrowUp, ChevronRight, FilePlus, FolderPlus, LayoutGrid, LocateFixed } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { folderContents } from '../folder-browse.js'
  import { ancestorLevels, listedFolder } from '../navigator-list.js'
  import { filesView } from '../navigator-view.svelte.js'
  import { parentFolder, splitPath } from '../path-names.js'
  import { presenceFor, type PresenceByPath } from '../presence.js'
  import type { SyncRecord } from '../sync-record.svelte.js'
  import { createTreeMenu } from '../tree-menu.svelte.js'
  import { buildTree, type TreeMenuTarget, type TreeOp } from '../tree-model.js'
  import { mountAround, mountRollups, noteRowStatus, rowMountRoots } from '../tree-status.js'
  import IconButton from '../ui/IconButton.svelte'
  import type { FileRow, MountInfo } from '../workspace.svelte.js'
  import ChangeTick from './ChangeTick.svelte'
  import FavouriteStar from './FavouriteStar.svelte'
  import MountMarks from './MountMarks.svelte'
  import NoteMarks from './NoteMarks.svelte'
  import TreeContextMenu from './TreeContextMenu.svelte'

  interface Props {
    files: FileRow[]
    records: Record<string, SyncRecord>
    /** The focused note: its row is marked current, and the target button goes to its folder. */
    selected: string | null
    /** The vault the listed folder is remembered under, on this device. */
    vaultKey: string
    /** What the top of the vault is called. */
    vaultName: string
    /** Shared subtrees (mount roots): a shared folder's row carries the tree's marks. */
    mounts: MountInfo[]
    /** The whole vault is shared. */
    rootShared: boolean
    presenceByRoom?: Record<string, string[]>
    self?: string
    presence?: PresenceByPath
    /** Notes someone else changed lately, and the mount roots that hold one. */
    changed?: ReadonlySet<string>
    /** Given, a folder's and a note's row carry a star and their menu the favourites item. */
    isFavourite?: (path: string) => boolean
    /** The layout offers the folder browser: the header and a folder's menu get their door to it. */
    browse?: boolean
    /** Drawn at the end of the header: the navigator's switch between the tree and this list. */
    switcher?: Snippet
    /** Open a note; `background` = Mod+click, as in the tree. */
    onSelect: (path: string, opts?: { background?: boolean }) => void
    onOp: (op: TreeOp) => void
    onNotice: (level: 'warn' | 'error', text: string, path?: string) => void
  }

  let {
    files,
    records,
    selected,
    vaultKey,
    vaultName,
    mounts,
    rootShared,
    presenceByRoom = {},
    self = '',
    presence = {},
    changed = new Set<string>(),
    isFavourite,
    browse = false,
    switcher,
    onSelect,
    onOp,
    onNotice,
  }: Props = $props()

  const t = $derived($LL.web.tree)
  const b = $derived($LL.web.browse)

  const tree = $derived(buildTree(files))
  /** The folder on show: the remembered one, or the nearest above it that is still there. */
  const listed = $derived(listedFolder(tree, filesView.folder(vaultKey)))
  const contents = $derived(folderContents(tree, listed))
  const ancestors = $derived(ancestorLevels(listed, vaultName))
  const nameOf = (path: string): string => (path ? splitPath(path).base : vaultName)
  const guids = $derived(new Map(files.map((f) => [f.path, f.guid])))
  const mountByPath = $derived(new Map(mounts.map((mo) => [mo.path, mo])))
  /** Per relay-attached mount root: the worst of its docs and its folder doc, as in the tree. */
  const rollups = $derived(mountRollups(files, records, mounts))
  /** The mount roots a note row's pill is decided against, sorted out once for every row. */
  const rowRoots = $derived(rowMountRoots(mounts))
  /** The shared folder the list is in — the listed folder itself, or one above it — if any. */
  const around = $derived(mountAround(listed, mounts))

  let host = $state<HTMLElement | null>(null)
  let scroller = $state<HTMLElement | null>(null)
  let heading = $state<HTMLElement | null>(null)

  /**
   * A move the person made HERE: the list goes to `to`, and the keyboard has
   * somewhere to be once the row or button that was pressed is gone with the
   * folder it belonged to. Into a folder (a row, a level of the path line)
   * that is the folder's name; *Up* keeps the focus while there is still an
   * Up to press again, so a run of them needs no hunting; the target button
   * stays where it is. Nothing else moves the focus: a list that changes on
   * its own — the files arriving after launch, a folder renamed, a command
   * run from the editor — leaves the keyboard where it was.
   */
  async function go(to: string, after: 'heading' | 'up' | 'stay' = 'heading'): Promise<void> {
    filesView.setFolder(vaultKey, to)
    if (after === 'stay') return
    await tick()
    const up = after === 'up' ? host?.querySelector<HTMLElement>('[data-testid="folder-list-up"]') : null
    ;(up ?? heading)?.focus({ preventScroll: true })
  }
  /** The target button: the one thing that moves the list to the open note (D10). */
  const showNoteFolder = (): void => {
    if (selected) void go(splitPath(selected).folder, 'stay')
  }
  const open = (path: string, e: MouseEvent): void => onSelect(path, { background: e.metaKey || e.ctrlKey })

  /** Another folder is a new place in the same column: start at its top. */
  let shown: string | null = null
  $effect(() => {
    const next = listed
    const moved = shown !== null && shown !== next
    shown = next
    if (!moved) return
    untrack(() => {
      if (scroller) scroller.scrollTop = 0
    })
  })

  const menu = createTreeMenu({
    mounts: () => mounts,
    rootShared: () => rootShared,
    isFavourite: () => isFavourite,
    browse: () => browse,
    onOp: (op) => onOp(op),
    onNotice: (level, text, path) => onNotice(level, text, path),
  })
  /** The list's empty space is the listed folder itself, as the tree's is the vault. */
  function spaceMenu(e: MouseEvent): void {
    if (e.target !== e.currentTarget) return
    // The space cannot hold the focus, so the menu gives it to the folder's name when it closes.
    menu.open(e, listed === '' ? { kind: 'root' } : { kind: 'dir', path: listed }, undefined, heading)
  }

  const star = (path: string, kind: 'dir' | 'text'): void =>
    onOp({ type: 'favourite', path, kind, on: !isFavourite?.(path) })

  const row = 'group/card flex h-ed-row items-center pr-1'
  const press =
    'flex h-full min-w-0 flex-1 items-center gap-2 pr-1 pl-3 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
  const crumb =
    'min-w-0 truncate rounded px-1 py-[calc((var(--ed-size-control)-1rem)/2)] hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
</script>

<nav
  bind:this={host}
  data-testid="folder-list"
  data-folder={listed}
  aria-label={t.files()}
  class="flex h-full min-h-0 flex-col"
>
  <!-- The same header as the tree's, less what only a tree has (collapse, the
       filter): New note and New folder create in the folder on show. -->
  <div class="flex shrink-0 flex-wrap items-center gap-x-1 border-b border-base-300 bg-base-100 px-2 py-1">
    <h2 data-testid="files-heading" class="shrink-0 pl-1 text-xs font-semibold tracking-wide text-base-content/70 uppercase">{t.files()}</h2>
    <div data-testid="files-controls" class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-0.5">
    <IconButton
      label={listed ? t.new_note_in({ dir: listed }) : t.new_note()}
      icon={FilePlus}
      testid="new-file"
      onclick={() => onOp({ type: 'new-file', dir: listed })}
    />
    <IconButton
      label={listed ? t.new_folder_in({ dir: listed }) : t.new_folder()}
      icon={FolderPlus}
      testid="new-folder"
      onclick={() => onOp({ type: 'new-folder', dir: listed })}
    />
    {#if browse}
      <IconButton
        label={listed ? t.browse_in({ dir: listed }) : t.browse()}
        icon={LayoutGrid}
        testid="tree-browse"
        onclick={() => onOp({ type: 'browse', path: listed })}
      />
    {/if}
    {@render switcher?.()}
    </div>
  </div>

  <div data-testid="folder-list-head" class="flex shrink-0 items-center gap-0.5 px-2 pt-1">
    {#if listed !== ''}
      <IconButton
        label={b.up({ name: nameOf(parentFolder(listed)) })}
        icon={ArrowUp}
        testid="folder-list-up"
        onclick={() => go(parentFolder(listed), 'up')}
      />
    {/if}
    <h3
      bind:this={heading}
      tabindex="-1"
      data-testid="folder-list-title"
      class="m-0 mr-auto min-w-0 truncate rounded pl-1 text-sm font-semibold text-base-content focus-visible:outline-2 focus-visible:outline-primary"
    >
      {nameOf(listed)}
    </h3>
    {#if around}
      <!-- Inside a shared folder: that share's state, as its row in the tree
           says it — its people and its pill, or the link this device lacks. -->
      <MountMarks mount={around} status={rollups.get(around.path)} {presence} {presenceByRoom} {self} />
    {/if}
    <IconButton
      label={t.list.note_folder()}
      icon={LocateFixed}
      testid="folder-list-locate"
      disabled={!selected}
      onclick={showNoteFolder}
    />
  </div>

  {#if ancestors.length > 0}
    <!-- The way back up, one quiet line: every level above this folder, the vault's first. -->
    <ol
      data-testid="folder-list-path"
      aria-label={t.list.path({ name: nameOf(listed) })}
      class="m-0 flex shrink-0 list-none flex-wrap items-center gap-x-0.5 px-2 text-xs text-base-content/70 [--ed-size-control:var(--ed-size-status-control)]"
    >
      {#each ancestors as level, i (level.path)}
        <li class="flex min-w-0 items-center gap-0.5">
          {#if i > 0}<span aria-hidden="true">/</span>{/if}
          <button type="button" data-testid="folder-list-level:{level.path}" onclick={() => go(level.path)} class={crumb}>
            {level.name}
          </button>
        </li>
      {/each}
    </ol>
  {/if}

  <!-- A plain list of buttons, not a tree: nothing in it folds. Its empty
       space is the folder on show — right-click it to create here. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <ul
    bind:this={scroller}
    data-testid="folder-list-rows"
    aria-label={t.list.contents({ name: nameOf(listed) })}
    oncontextmenu={spaceMenu}
    class="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0 pt-1 pb-8"
  >
    {#each contents.folders as entry (entry.path)}
      {@const target: TreeMenuTarget = { kind: 'dir', path: entry.path }}
      {@const mount = mountByPath.get(entry.path)}
      <li class="{row} text-base-content/80 hover:bg-base-200">
        <button
          type="button"
          data-testid="list-folder:{entry.path}"
          onclick={() => go(entry.path)}
          oncontextmenu={(e) => menu.open(e, target)}
          onkeydown={(e) => menu.key(e, target)}
          class={press}
        >
          <span class="truncate font-medium">{entry.name}</span>
          {#if changed.has(entry.path)}<ChangeTick path={entry.path} />{/if}
          <span class="ml-auto flex shrink-0 items-center gap-1.5">
            {#if mount}
              <MountMarks {mount} status={rollups.get(entry.path)} {presence} {presenceByRoom} {self} />
            {/if}
            <span data-testid="list-count:{entry.path}" class="text-xs text-base-content/70">
              <span aria-hidden="true">{entry.notes}</span>
              <span class="sr-only">{b.note_count({ count: entry.notes })}</span>
            </span>
            <ChevronRight size={14} aria-hidden="true" class="shrink-0 text-base-content/70" />
          </span>
        </button>
        {#if isFavourite}
          <FavouriteStar
            name={entry.name}
            on={isFavourite(entry.path)}
            testid="list-favourite:{entry.path}"
            onToggle={() => star(entry.path, 'dir')}
            class="flex shrink-0"
          />
        {/if}
      </li>
    {/each}
    {#each contents.files as entry (entry.path)}
      {#if entry.kind === 'text'}
        {@const target: TreeMenuTarget = { kind: 'text', path: entry.path }}
        {@const current = selected === entry.path}
        <li class="{row} text-base-content {current ? 'bg-primary/10 font-medium' : 'hover:bg-base-200'}">
          <button
            type="button"
            data-testid="list-note:{entry.path}"
            aria-current={current ? 'true' : undefined}
            onclick={(e) => open(entry.path, e)}
            oncontextmenu={(e) => menu.open(e, target)}
            onkeydown={(e) => menu.key(e, target)}
            class="{press} justify-between"
          >
            <span class="truncate">{entry.name}</span>
            <NoteMarks
              path={entry.path}
              changed={changed.has(entry.path)}
              peers={presenceFor(presence, entry.path)}
              status={noteRowStatus(records[guids.get(entry.path) ?? ''], entry.path, rowRoots, rootShared)}
            />
          </button>
          {#if isFavourite}
            <FavouriteStar
              name={entry.name}
              on={isFavourite(entry.path)}
              testid="list-favourite:{entry.path}"
              onToggle={() => star(entry.path, 'text')}
              class="flex shrink-0"
            />
          {/if}
        </li>
      {:else}
        {@const target: TreeMenuTarget = { kind: 'binary', path: entry.path }}
        <li class="{row} text-base-content/70">
          <!-- A binary, as the tree shows one: there and named, outside sync,
               not openable — and still a file, so it renames, moves and
               deletes from its menu. -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
          <div
            tabindex="0"
            data-testid="list-file:{entry.path}"
            oncontextmenu={(e) => menu.open(e, target)}
            onkeydown={(e) => menu.key(e, target)}
            class="{press} justify-between"
          >
            <span class="truncate">{entry.name}</span>
            <span
              data-testid="binary-badge:{entry.path}"
              class="shrink-0 rounded border border-base-300 px-1.5 py-0.5 text-[10px] tracking-wide uppercase"
            >
              {t.not_synced()}
            </span>
          </div>
        </li>
      {/if}
    {/each}
    {#if contents.folders.length === 0 && contents.files.length === 0}
      <li data-testid="folder-list-empty" class="px-3 py-1 text-sm text-base-content/80">{b.empty()}</li>
    {/if}
  </ul>
</nav>

{#if menu.current}
  <TreeContextMenu
    x={menu.current.x}
    y={menu.current.y}
    label={menu.current.label}
    items={menu.current.items}
    onPick={menu.run}
    onClose={menu.close}
  />
{/if}
