<script lang="ts">
  /**
   * Home (`navigation-shaping` N5, D5–D8): what a tab with no note and no
   * view in it shows — a new tab, and a pane in which nothing is open. It is
   * the top of the vault, not a screen in front of it: launch restores the
   * tabs as they were, and Home is only ever a tab's own content (D6).
   *
   * Top to bottom (D7):
   *
   * 1. **One field**: find a note, or name a new one. The rows come from the
   *    SAME provider the `Mod+O` palette uses (`index.quickOpen`,
   *    recency-seeded, fuzzy-scored) — there is one matcher in this app, and
   *    this is not a second one — over the whole vault (D9). While there is
   *    a query the results replace everything below. It is a combobox: the
   *    arrows move through a listbox the field controls, Enter takes the row
   *    the cursor is on (the top result, untouched), Escape clears. The last
   *    row makes a note of the name typed — always there, because a fuzzy
   *    matcher finds something for nearly any name — unless a note already
   *    has exactly that name, which then goes first (`home-field.ts`, decided
   *    from the file list, never from the index's answer). Enter waits while
   *    the rows still answer an older query. Picking and creating FILL this
   *    tab: a tab on Home is a slot waiting for a note. *New note* beside
   *    the field is the same thing without a name, for a click. The field
   *    takes the keyboard only when the person asked for Home or a new tab
   *    (`PaneShell.takeHomeFocus`), never because Home merely appeared.
   * 2. **A shelf of the vault's top folders**, the most used first
   *    (`folder-usage.ts`; the tree's order with nothing counted yet), one
   *    row that never wraps. A wide pane draws as many tiles as fit and no
   *    more; a narrow one draws them all in the same row, scrolling sideways,
   *    each tile a share of the row so the next one is visibly cut off. A
   *    tile opens the folder browser there, *Browse all N* at the top. Drawn
   *    only where the layout offers the browser.
   * 3. **Favourites and tab groups**, side by side in a wide pane and stacked
   *    in a narrow one — by the PANE's measured width in rem, the one value
   *    the shelf reads too, so a split pane on a wide screen stacks. Six rows
   *    each, then *All N* in place. The
   *    favourites are the navigator's own list (`FavouritesList`); a group's
   *    row is the strip-end list's (`GroupShell.rows` / `openRow`): a saved
   *    group reopens here, an open one says so and is gone to. A section
   *    with nothing in it is not drawn; with neither, one quiet line.
   * 4. **Recent**, folded: a wall of notes was the complaint the launcher
   *    before this one answered, and it still is.
   *
   * Under it, two quiet doors out (settings-shaping ST6): *Customise the
   * app* and, where an agent can reach the vault, *Connect an agent*. Each is
   * drawn only when the host hands its action in.
   *
   * Every testid here hangs off the root's, which is per pane
   * (`empty-tab:<pane>`, the launcher's, with its `-input`, `-row`, `-new`,
   * `-recent` and door suffixes kept): two panes can both be on Home.
   *
   * The host keys this component on the vault and the tab (`Pane.svelte`):
   * the usage counts are read once as it is drawn, and a query belongs to
   * one tab.
   */
  import { Bot, ChevronDown, FilePlus, Folder, Plus, Search, SlidersHorizontal } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { untrack } from 'svelte'
  import { getFavouritesContext } from '../favourites.svelte.js'
  import { folderContents } from '../folder-browse.js'
  import { SHELF_GAP_PX, SHELF_TILE_PX, loadUsage, mostUsedFirst, tilesThatFit } from '../folder-usage.js'
  import { groupLabel, type GroupShell } from '../group-ui.svelte.js'
  import { segments, within, type Span } from '../highlight.js'
  import { fieldList, fieldQuery, optionKey, type FieldOption, type FieldRow } from '../home-field.js'
  import { displayName, pickerName } from '../path-names.js'
  import { buildTree } from '../tree-model.js'
  import { CARD, HEADING } from '../ui/styles.js'
  import { getViewShell, shellClock } from '../views.js'
  import type { PaneShell } from '../workspace-panes.svelte.js'
  import { textPaths, type Workspace } from '../workspace.svelte.js'
  import FavouritesList from './FavouritesList.svelte'
  import GroupDot from './GroupDot.svelte'

  export type PickerRow = FieldRow

  interface Props {
    workspace: Workspace
    panes: PaneShell
    /** The pane this Home is in: its groups are listed first, and a group or a folder opens here. */
    paneId: string
    /** The tab groups' shell; absent → no groups section. */
    groups?: GroupShell
    /** The quick-open provider; the shell hands it in so this stays a view. */
    search: (query: string) => Promise<PickerRow[]>
    /** Recently opened notes in this vault, newest first, already filtered to what exists. */
    recent: () => string[]
    onPick: (path: string) => void
    /** Create an untitled note and fill THIS tab with it. */
    onNew: () => void
    /** Create a note of this name and fill THIS tab with it (the host refuses a name no file may carry). */
    onCreate: (name: string) => void
    /** *New note*'s binding, when the host knows it. */
    bindings?: { newNote: string }
    /** Settings › Customise; absent → the row is not drawn. */
    onCustomise?: () => void
    /** Settings › AI (Outside agents); absent (the browser, where no agent reaches the vault) → not drawn. */
    onAgents?: () => void
    /** The root's testid, per pane; every other testid here is this plus a suffix. */
    testid: string
  }

  let {
    workspace,
    panes,
    paneId,
    groups,
    search,
    recent,
    onPick,
    onNew,
    onCreate,
    bindings,
    onCustomise,
    onAgents,
    testid,
  }: Props = $props()

  /** Rows a list shows before its *All N*. */
  const LIST_LIMIT = 6
  /** The pane width, in rem, from which Home is laid out wide: the shell's small-screen breakpoint, applied to the pane. */
  const WIDE_REM = 40
  /** The most tiles a narrow shelf scrolls through; the rest are behind *Browse all*. */
  const SHELF_SCROLL_MAX = 12
  /** The first notes a group's row names. */
  const GROUP_NOTES = 3

  const shell = getViewShell()
  const clock = shellClock()
  const favourites = getFavouritesContext()
  /** Unique per instance, so per pane: the combobox's ids. */
  const uid = $props.id()
  const t = $derived($LL.web.home)

  // ---- the field: a combobox over a listbox ----

  let input = $state<HTMLInputElement>()
  let query = $state('')
  let rows = $state.raw<PickerRow[]>([])
  /** The query `rows` answers (trimmed); null before any answer. */
  let answered = $state<string | null>(null)
  let active = $state(0)
  /** Folded by default: a wall of notes was the complaint the launcher answered. */
  let recentOpen = $state(false)

  /** What is searched for, and the name a new note would get: the text without the spaces around it. */
  const q = $derived(fieldQuery(query))
  const list = $derived(fieldList(query, rows, answered, workspace.ui.files))
  const options = $derived(list.options)
  const recentRows = $derived(recent().slice(0, 8))
  const listId = `${uid}-list`
  const optionId = (i: number): string => `${uid}-option-${i}`

  $effect(() => {
    const asked = q
    // An empty query is not the index's to answer.
    if (!asked) {
      rows = []
      answered = null
      return
    }
    void (async () => {
      const next = await search(asked)
      // A slower query resolving late must not overwrite the current list.
      if (asked !== q) return
      rows = next.slice(0, 20)
      answered = asked
    })()
  })

  // Any change to what is listed puts the cursor back on the first row —
  // otherwise typing one more character silently moves the selection.
  const listed = $derived(options.map(optionKey).join('\n'))
  $effect(() => {
    listed
    active = 0
  })

  // The cursor's row stays in view as the arrows move it.
  $effect(() => {
    const at = active
    if (options.length > 0) document.getElementById(optionId(at))?.scrollIntoView({ block: 'nearest' })
  })

  function take(option: FieldOption | undefined): void {
    if (!option) return
    if (option.kind === 'create') onCreate(option.name)
    else onPick(option.path)
  }

  function onKeydown(e: KeyboardEvent): void {
    // A key that belongs to an input method composing a character is not ours.
    if (e.isComposing || e.keyCode === 229) return
    const count = options.length
    if (e.key === 'ArrowDown') active = count ? (active + 1) % count : 0
    else if (e.key === 'ArrowUp') active = count ? (active - 1 + count) % count : 0
    else if (e.key === 'Enter') {
      // While the rows still answer an older query, Enter waits: the top
      // result is not known yet, and creating instead would be a guess.
      if (!list.pending) take(options[active])
    } else if (e.key === 'Escape' && query !== '') {
      query = ''
      // Escape was the field's: it does not also leave Focus mode.
      e.stopPropagation()
    } else return
    e.preventDefault()
  }

  // The person asked for Home or a new tab in this pane: the field takes the
  // keyboard. A Home that merely appears (launch, the last tab closed) does not.
  $effect(() => {
    void panes.homeFocusTick
    if (untrack(() => panes.takeHomeFocus(paneId))) input?.focus()
  })

  // ---- the folder shelf (D8) ----

  /** Whether the layout offers the folder browser: without it the shelf has nowhere to go and is not drawn. */
  const browsing = $derived(shell !== null && shell.offersView('browse'))
  /**
   * Read once, as Home is drawn (the host keys it on the vault and the tab):
   * the shelf does not reorder under the pointer while its tiles are in use.
   */
  const usage = untrack(() => loadUsage(workspace.room, clock.now()))
  const topFolders = $derived(folderContents(buildTree(workspace.ui.files), '').folders)
  const ranked = $derived(mostUsedFirst(topFolders, usage, clock.now()))

  /** The pane's width and the shelf row's, measured; 0 before the first measure (and where nothing lays out). */
  let paneWidth = $state(0)
  let shelfWidth = $state(0)
  /** One rem in px, read where it is set, so `wide` means the same at any root font size. */
  const remPx = (): number => {
    const px = typeof document === 'undefined' ? NaN : parseFloat(getComputedStyle(document.documentElement).fontSize)
    return px > 0 ? px : 16
  }
  /** The ONE answer to "is this pane wide": the shelf's tiles and the two lists' columns both read it. */
  const wide = $derived(paneWidth / remPx() >= WIDE_REM)
  const tiles = $derived(wide ? ranked.slice(0, tilesThatFit(shelfWidth)) : ranked.slice(0, SHELF_SCROLL_MAX))
  /** A tile's box: a fixed width in a wide pane (what `tilesThatFit` counted with), a share of the row in a narrow one. */
  const tileStyle = $derived(wide ? `width: ${SHELF_TILE_PX}px` : 'width: 42%; min-width: 7.5rem; max-width: 11rem')

  const browse = (folder: string): void => shell?.browse(folder, { paneId })

  // ---- tab groups ----

  let groupsOpen = $state(false)
  const groupRows = $derived.by(() => {
    if (!groups) return []
    const saved = new Map(panes.savedGroups.map((g) => [g.id, g]))
    /**
     * Only the notes that are in the vault are counted and named. The saved
     * group itself is left alone: the file list can be partial while a shared
     * folder is still arriving, and a note that is back tomorrow is back in
     * its group.
     */
    const present = new Set(textPaths(workspace.ui.files))
    return groups.rows(paneId).map((row) => {
      const held = row.savedId
        ? (saved.get(row.savedId)?.tabs ?? []).map((w) => w.path)
        : row.groupId
          ? panes.groupPaths(row.groupId)
          : []
      const paths = held.filter((p) => present.has(p))
      return { row, count: paths.length, first: paths.slice(0, GROUP_NOTES).map(displayName), more: paths.length > GROUP_NOTES }
    })
  })
  const shownGroups = $derived(groupsOpen ? groupRows : groupRows.slice(0, LIST_LIMIT))

  const hasFavourites = $derived((favourites?.items.length ?? 0) > 0)
  const hasGroups = $derived(groupRows.length > 0)

  const row = 'flex w-full items-baseline gap-2 rounded px-2 py-[calc((var(--ed-size-row)-1.25rem)/2)] text-left'
  const pressable = 'hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary'
</script>

<!-- A row's matched characters. `text-primary` on the row's `bg-primary/15`
     measures 3.8:1, so a tint keeps body ink — as `Palette.svelte`'s own hit
     marks do (docs/theming.md). One line: a newline inside a snippet renders
     as whitespace between a mark and the text beside it. -->
{#snippet marks(text: string, spans: Span[])}{#each segments(text, spans) as seg}{#if seg.hit}<mark class="rounded-sm bg-primary/25 text-base-content">{seg.text}</mark>{:else}{seg.text}{/if}{/each}{/snippet}

<!-- A note's name, then its folder: a result row and a Recent row alike. -->
{#snippet noteLabel(path: string, spans: Span[] | undefined)}
  {@const cut = path.lastIndexOf('/')}
  {@const label = pickerName(path)}
  <span class="shrink-0 truncate text-sm text-base-content">{@render marks(label, within(spans, cut + 1, cut + 1 + label.length))}</span>
  {#if cut > 0}
    <span class="min-w-0 flex-1 truncate text-xs text-base-content/70">{@render marks(path.slice(0, cut), within(spans, 0, cut))}</span>
  {/if}
{/snippet}

<!-- Headings, not landmarks: two panes can both be on Home, and the
     navigator beside it has a *Favourites* region of its own — a second
     region of either name is two landmarks nothing tells apart.

     Sized by the PANE, not the window: a four-way split on a wide monitor
     makes a pane as narrow as a phone. `wide` (measured, in rem) lays out the
     shelf and the two lists; under 18rem (`@container`) the gutter halves,
     *New note* is its icon alone and the doors lose their hints; `min-w-0` +
     `truncate` keep a label from spilling over its neighbour. Each variant is
     written out because Tailwind's scanner only sees literal class strings. -->
<div class="@container h-full w-full" bind:clientWidth={paneWidth}>
<div
  data-testid={testid}
  data-wide={wide ? 'true' : 'false'}
  class="mx-auto flex h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto px-6 pt-[8vh] pb-8 @max-[18rem]:px-3"
>
  <h2 class="sr-only">{t.title()}</h2>

  <div class="flex min-w-0 items-stretch gap-2">
    <div class="relative min-w-0 flex-1">
      <Search
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-base-content/70"
      />
      <input
        bind:this={input}
        bind:value={query}
        onkeydown={onKeydown}
        role="combobox"
        aria-expanded={q !== ''}
        aria-controls={q !== '' ? listId : undefined}
        aria-activedescendant={q !== '' && options.length > 0 ? optionId(active) : undefined}
        aria-autocomplete="list"
        placeholder={t.field.placeholder()}
        aria-label={t.field.label()}
        autocomplete="off"
        spellcheck="false"
        data-testid="{testid}-input"
        class="min-h-ed-control w-full {CARD} py-2 pr-3 pl-9 text-sm text-base-content placeholder:text-base-content/70 focus:outline-2 focus:outline-primary"
      />
    </div>
    <button
      type="button"
      data-testid="{testid}-new"
      onclick={onNew}
      class="flex min-h-ed-control shrink-0 items-center justify-center gap-2 {CARD} px-3 py-2 text-sm font-medium text-base-content {pressable}"
    >
      <FilePlus size={16} strokeWidth={1.75} aria-hidden="true" class="text-base-content/70" />
      <span class="truncate @max-[18rem]:sr-only">{t.new_note()}</span>
      {#if bindings?.newNote}
        <kbd class="font-ed-mono text-[10px] font-normal text-base-content/70 @max-[24rem]:hidden">
          {bindings.newNote}
        </kbd>
      {/if}
    </button>
  </div>

  {#if q !== ''}
    <!-- While there is a query, the results are the page. The rows are the
         field's options: the keyboard stays in the field, which names the
         one the cursor is on (`aria-activedescendant`); a press takes one. -->
    <div class={CARD} data-testid="{testid}-results">
      <h3 id="{uid}-results" class="m-0 px-3 pt-2.5 pb-1.5 {HEADING}">{t.field.results()}</h3>
      <ul
        id={listId}
        role="listbox"
        aria-labelledby="{uid}-results"
        aria-busy={list.pending}
        class="m-0 max-h-80 list-none overflow-y-auto p-0 px-1 pb-1"
      >
        {#each options as option, i (optionKey(option))}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -- the combobox owns the keyboard: options are reached by its arrows, never by Tab -->
          <li
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            data-testid={option.kind === 'create' ? `${testid}-create` : `${testid}-row`}
            data-row-id={option.kind === 'create' ? undefined : option.path}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => take(option)}
            onmousemove={() => (active = i)}
            class="{row} cursor-default {i === active ? 'bg-primary/15' : 'hover:bg-base-200'}"
          >
            {#if option.kind === 'create'}
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" class="shrink-0 self-center text-base-content/70" />
              <span class="min-w-0 truncate text-sm font-medium text-base-content">{t.field.create({ name: option.name })}</span>
              <span class="min-w-0 flex-1 truncate text-xs text-base-content/70">{t.field.create_hint()}</span>
            {:else}
              {@render noteLabel(option.path, option.spans)}
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  {:else}
    {#if browsing && ranked.length > 0}
      <div data-testid="{testid}-folders">
        <div class="mb-1.5 flex items-baseline gap-2">
          <h3 class="m-0 mr-auto px-1 {HEADING}">{t.folders.heading()}</h3>
          <button
            type="button"
            data-testid="{testid}-browse-all"
            onclick={() => browse('')}
            class="inline-flex min-h-ed-control shrink-0 items-center rounded px-1.5 text-xs text-base-content/80 hover:text-base-content {pressable}"
          >
            {t.folders.browse_all({ count: ranked.length })}
          </button>
        </div>
        <!-- One row, never wrapping. Its tiles are buttons, so the keyboard
             reaches every one and the row scrolls to whichever has the focus. -->
        <ul
          bind:clientWidth={shelfWidth}
          data-testid="{testid}-shelf"
          class="m-0 flex list-none flex-nowrap overflow-x-auto p-0 pb-1"
          style="gap: {SHELF_GAP_PX}px"
        >
          {#each tiles as folder (folder.path)}
            <li class="shrink-0" style={tileStyle}>
              <button
                type="button"
                data-testid="{testid}-folder:{folder.path}"
                title={$LL.web.browse.path.open({ name: folder.name })}
                onclick={() => browse(folder.path)}
                class="flex h-full min-h-ed-row w-full min-w-0 items-start gap-2 {CARD} p-3 text-left {pressable}"
              >
                <Folder size={16} strokeWidth={1.75} aria-hidden="true" class="mt-0.5 shrink-0 text-base-content/70" />
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-sm font-medium text-base-content">{folder.name}</span>
                  <span class="truncate text-xs text-base-content/70">{$LL.web.browse.note_count({ count: folder.notes })}</span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if hasFavourites || hasGroups}
      <div
        data-testid="{testid}-kept"
        class="grid items-start gap-4 {wide && hasFavourites && hasGroups ? 'grid-cols-2' : 'grid-cols-1'}"
      >
        {#if favourites && hasFavourites}
          <FavouritesList
            {favourites}
            files={workspace.ui.files}
            selected={null}
            limit={LIST_LIMIT}
            surface="home"
            testid="{testid}-favourite"
            onOpen={(path, opts) => shell?.openPath(path, opts)}
            onReveal={(path) => (browsing ? browse(path) : shell?.revealFolder(path))}
            onNotice={(text) => workspace.flash({ level: 'info', text })}
            onEmptied={() => input?.focus()}
          />
        {/if}
        {#if groups && hasGroups}
          <div data-testid="{testid}-groups" class="flex min-w-0 flex-col {CARD}">
            <h3 class="m-0 px-3 pt-2.5 pb-1.5 {HEADING}">{t.groups.heading()}</h3>
            <ul class="m-0 list-none p-0 px-1 pb-1">
              {#each shownGroups as entry (entry.row.id)}
                <li>
                  <button
                    type="button"
                    data-testid="{testid}-group:{entry.row.id}"
                    data-open={entry.row.open ? 'true' : 'false'}
                    onclick={() => groups.openRow(entry.row, paneId)}
                    class="flex w-full min-w-0 flex-col gap-0.5 rounded px-2 py-[calc((var(--ed-size-row)-1.25rem)/2)] text-left {pressable}"
                  >
                    <span class="flex w-full min-w-0 items-center gap-2">
                      <GroupDot color={entry.row.color} />
                      <span class="min-w-0 truncate text-sm font-medium text-base-content">{groupLabel(entry.row.name)}</span>
                      <span class="shrink-0 text-xs text-base-content/70">{$LL.web.browse.note_count({ count: entry.count })}</span>
                      {#if entry.row.open}
                        <span class="ml-auto shrink-0 rounded border border-base-300 px-1.5 py-0.5 text-[10px] text-base-content/80">
                          {t.groups.open()}
                        </span>
                      {/if}
                    </span>
                    {#if entry.first.length > 0}
                      <span class="w-full truncate pl-4 text-xs text-base-content/70">
                        {entry.first.join(' · ')}{entry.more ? ' …' : ''}
                      </span>
                    {/if}
                  </button>
                </li>
              {/each}
            </ul>
            {#if groupRows.length > LIST_LIMIT}
              <button
                type="button"
                data-testid="{testid}-groups-all"
                aria-expanded={groupsOpen}
                onclick={() => (groupsOpen = !groupsOpen)}
                class="mx-1 mb-1 rounded px-2 py-[calc((var(--ed-size-control)-1rem)/2)] text-left text-xs text-base-content/80 hover:text-base-content {pressable}"
              >
                {groupsOpen ? t.fewer() : t.all({ count: groupRows.length })}
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      <p data-testid="{testid}-nothing-kept" class="m-0 px-1 text-xs text-base-content/70">{t.nothing_kept()}</p>
    {/if}

    <div class={CARD}>
      <h3 class="m-0">
        <button
          type="button"
          data-testid="{testid}-recent"
          aria-expanded={recentOpen}
          onclick={() => (recentOpen = !recentOpen)}
          class="flex min-h-ed-row w-full items-center gap-2 rounded-lg px-3 py-2 text-left {HEADING} hover:bg-base-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <span class="flex-1">{t.recent()}</span>
          <ChevronDown
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
            class="transition-transform {recentOpen ? '' : '-rotate-90'}"
          />
        </button>
      </h3>
      {#if recentOpen}
        {#if recentRows.length === 0}
          <p class="m-0 px-3 pb-3 text-xs text-base-content/70">{t.recent_empty()}</p>
        {:else}
          <!-- Plain buttons, each a tab stop: this list is not the field's. -->
          <ul class="m-0 max-h-72 list-none overflow-y-auto p-0 px-1 pb-1">
            {#each recentRows as path (path)}
              <li>
                <button
                  type="button"
                  data-testid="{testid}-row"
                  data-row-id={path}
                  onclick={() => onPick(path)}
                  class="{row} {pressable}"
                >
                  {@render noteLabel(path, undefined)}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>

    {#if onCustomise || onAgents}
      <ul class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={t.more()}>
        {#if onCustomise}
          <li>{@render door(SlidersHorizontal, t.customise(), t.customise_hint(), 'customise', onCustomise)}</li>
        {/if}
        {#if onAgents}
          <li>{@render door(Bot, t.agents(), t.agents_hint(), 'agents', onAgents)}</li>
        {/if}
      </ul>
    {/if}
  {/if}
</div>
</div>

{#snippet door(Icon: typeof Bot, label: string, hint: string, id: string, onclick: () => void)}
  <button
    type="button"
    data-testid="{testid}-{id}"
    {onclick}
    class="flex w-full min-w-0 items-baseline gap-2 rounded px-2 py-[calc((var(--ed-size-row)-1rem)/2)] text-left text-xs text-base-content/80 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
  >
    <Icon size={14} strokeWidth={1.75} aria-hidden="true" class="shrink-0 self-center text-base-content/70" />
    <span class="shrink-0 font-medium">{label}</span>
    <span class="min-w-0 truncate text-base-content/70 @max-[18rem]:hidden">{hint}</span>
  </button>
{/snippet}
