<script lang="ts">
  /**
   * The navigator's favourites (`navigation-shaping` N3): the notes and
   * folders the person chose, above the file tree. The host draws this only
   * while there is at least one — an empty list has no heading either.
   *
   * A note's row opens it (Mod+click: in the background, as a tree row
   * does); a folder's row asks the tree to show that folder. A row whose
   * target is not in the file list stays, says so and offers its removal —
   * the list may still be filling, so nothing here drops it
   * (`favourites.svelte.ts`).
   *
   * Each row is a tree row's size and has what a tree row has from the
   * keyboard: Enter / Space act, Shift+F10 or the menu key open its menu
   * (remove, move up, move down), Delete removes it from the list — never
   * the note — and says so, since nothing else on screen would.
   *
   * Removing a row destroys the element that had the focus, so every removal
   * goes through `removeRow`: the focus moves to the next row, else the
   * previous, else to wherever the host says (`onEmptied`: the list is gone).
   *
   * Home draws the same list (`navigation-shaping` N5): `surface="home"` is
   * a card on a page instead of a section of a column, `limit` cuts it to its
   * first rows with an *All N* control that shows the rest in place, and
   * `testid` renames every test hook, since the navigator's list can be on
   * screen beside it. Rows, keys and menu are these, not a second copy.
   */
  import { tick } from 'svelte'
  import { Folder, Star, X } from '@lucide/svelte'
  import { melt } from '@melt-ui/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { isMissing, presentPaths, type Favourite, type Favourites } from '../favourites.svelte.js'
  import { displayName, splitPath } from '../path-names.js'
  import DropdownMenu from '../ui/DropdownMenu.svelte'
  import IconButton from '../ui/IconButton.svelte'
  import { CARD, HEADING } from '../ui/styles.js'
  import MenuItem from '../ui/MenuItem.svelte'
  import MenuSeparator from '../ui/MenuSeparator.svelte'

  interface Props {
    favourites: Favourites
    /** The vault's file list — what decides whether a row's target is there. */
    files: readonly { path: string; kind: string }[]
    /** The open note, marked on its row. */
    selected: string | null
    onOpen: (path: string, opts?: { background?: boolean }) => void
    /** Show a folder in the tree: unfolded, scrolled to, where New note creates. */
    onReveal: (path: string) => void
    /** A short notice for a gesture that would otherwise be silent (Delete on a row). */
    onNotice?: (text: string) => void
    /**
     * The last row was removed and this list is about to leave the page:
     * put the focus somewhere that stays (the host knows what is below).
     */
    onEmptied?: () => void
    /** Rows drawn before an *All N* control shows the rest in place. Absent: every row (the navigator). */
    limit?: number
    /** The navigator's column (the default), or Home's page: a card, a heading one level down, no scroll of its own. */
    surface?: 'navigator' | 'home'
    /** The stem of every testid here (`favourite:<path>`, `favourites`, `favourite-menu`). */
    testid?: string
  }

  let {
    favourites,
    files,
    selected,
    onOpen,
    onReveal,
    onNotice,
    onEmptied,
    limit,
    surface = 'navigator',
    testid = 'favourite',
  }: Props = $props()

  const onPage = $derived(surface === 'home')
  /** *All N* was pressed: every row is drawn. */
  let expanded = $state(false)

  let listEl = $state<HTMLElement>()

  const uid = $props.id()
  const t = $derived($LL.web.favourites)
  const present = $derived(presentPaths(files))
  const rows = $derived(
    favourites.items.map((favourite, index) => ({
      favourite,
      index,
      // A folder is called by its own name; a note as a tab calls it.
      name: favourite.kind === 'folder' ? splitPath(favourite.path).base : displayName(favourite.path),
      missing: isMissing(favourite, present),
    }))
  )
  const cut = $derived(limit !== undefined && rows.length > limit)
  const shown = $derived(cut && !expanded && limit !== undefined ? rows.slice(0, limit) : rows)

  function activate(favourite: Favourite, missing: boolean, e: MouseEvent): void {
    if (missing) return
    if (favourite.kind === 'folder') onReveal(favourite.path)
    else onOpen(favourite.path, { background: e.metaKey || e.ctrlKey })
  }

  function rowEl(path: string): HTMLElement | null {
    for (const el of listEl?.querySelectorAll<HTMLElement>('[data-favourite]') ?? []) {
      if (el.dataset.favourite === path) return el
    }
    return null
  }

  /**
   * Take a row out of the list and keep the keyboard somewhere sensible: the
   * row that takes its place, else the one before it, else the host's choice.
   */
  function removeRow(path: string): void {
    const at = shown.findIndex((r) => r.favourite.path === path)
    if (at === -1) return
    const neighbour = (shown[at + 1] ?? shown[at - 1])?.favourite.path
    favourites.remove(path)
    // After the flush: the removed row is gone, and so is the whole list when it was the last.
    void tick().then(() => {
      const next = neighbour === undefined ? null : rowEl(neighbour)
      if (next) next.focus()
      else onEmptied?.()
    })
  }

  // ---- a row's menu: the shell's dropdown on an anchor at the pointer ----

  let menu = $state.raw<{ path: string; name: string; index: number; x: number; y: number } | null>(null)
  let menuOpen = $state(false)
  /** The row that opened the menu — focus goes back to it on close. */
  let menuOrigin: HTMLElement | null = null

  function openMenu(e: Event, row: (typeof rows)[number]): void {
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
    let point: { x: number; y: number }
    if (e instanceof MouseEvent && (e.clientX || e.clientY)) {
      point = { x: e.clientX, y: e.clientY }
    } else {
      // From the keyboard: hang the menu off the row's bottom-left corner.
      const r = el?.getBoundingClientRect()
      point = { x: r ? r.left + 8 : 24, y: r ? r.bottom : 24 }
    }
    menuOrigin = el
    menu = { path: row.favourite.path, name: row.name, index: row.index, ...point }
    menuOpen = true
  }

  function closeMenu(): void {
    const origin = menuOrigin
    menu = null
    menuOpen = false
    menuOrigin = null
    // After the flush: a moved row is the same element in its new place; a
    // removed one is gone, and `removeRow` has already placed the focus.
    void tick().then(() => {
      if (origin?.isConnected) origin.focus()
    })
  }

  // Escape, a click outside or a pick closed the dropdown: let go of the anchor.
  $effect(() => {
    if (menu && !menuOpen) closeMenu()
  })

  function act(run: () => void): void {
    run()
    closeMenu()
  }

  function rowKey(e: KeyboardEvent, row: (typeof rows)[number]): void {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) openMenu(e, row)
    else if (e.key === 'Delete') {
      e.preventDefault()
      removeRow(row.favourite.path)
      onNotice?.(t.removed({ name: row.name }))
    }
  }
</script>

<!-- A region in the navigator; on Home a plain block under its heading, so
     the two lists on screen are never two landmarks of one name. -->
<svelte:element
  this={onPage ? 'div' : 'section'}
  data-testid="{testid}s"
  aria-labelledby={onPage ? undefined : `${uid}-heading`}
  class={onPage ? `flex min-w-0 flex-col ${CARD}` : 'flex max-h-2/5 shrink-0 flex-col border-b border-base-300'}
>
  <svelte:element
    this={onPage ? 'h3' : 'h2'}
    id="{uid}-heading"
    class={onPage
      ? `m-0 px-3 pt-2.5 pb-1.5 ${HEADING}`
      : 'shrink-0 px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-base-content/70 uppercase'}
  >
    {t.heading()}
  </svelte:element>
  <ul bind:this={listEl} class={onPage ? 'm-0 list-none p-0 px-1 pb-1' : 'min-h-0 flex-1 overflow-y-auto pb-1'}>
    {#each shown as row (row.favourite.path)}
      {@const favourite = row.favourite}
      {@const current = favourite.kind === 'note' && selected === favourite.path}
      <li class="flex items-center">
        <button
          type="button"
          data-testid="{testid}:{favourite.path}"
          data-favourite={favourite.path}
          data-kind={favourite.kind}
          data-missing={row.missing ? '' : undefined}
          aria-disabled={row.missing ? 'true' : undefined}
          aria-current={current ? 'true' : undefined}
          aria-keyshortcuts="Shift+F10 ContextMenu"
          title={row.missing ? t.missing_title({ path: favourite.path }) : favourite.path}
          onclick={(e) => activate(favourite, row.missing, e)}
          oncontextmenu={(e) => openMenu(e, row)}
          onkeydown={(e) => rowKey(e, row)}
          class="flex h-ed-row min-w-0 flex-1 items-center gap-1 pr-3 pl-2 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary
            {onPage ? 'rounded' : ''}
            {row.missing
            ? 'cursor-default text-base-content/70'
            : current
              ? 'bg-primary/10 font-medium text-base-content'
              : 'text-base-content hover:bg-base-200'}"
        >
          <span class="inline-flex size-5 shrink-0 items-center justify-center text-base-content/70">
            {#if favourite.kind === 'folder'}
              <Folder size={14} aria-hidden="true" />
            {:else}
              <Star size={14} aria-hidden="true" />
            {/if}
          </span>
          <span class="truncate {row.missing ? 'line-through' : ''}">{row.name}</span>
          {#if row.missing}
            <span data-testid="{testid}-missing:{favourite.path}" class="ml-auto shrink-0 text-[10px] italic">
              {t.missing()}
            </span>
          {/if}
        </button>
        {#if row.missing}
          <span class="shrink-0 pr-1">
            <IconButton
              label={t.remove_named({ name: row.name })}
              icon={X}
              testid="{testid}-remove:{favourite.path}"
              onclick={() => removeRow(favourite.path)}
            />
          </span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if cut}
    <button
      type="button"
      data-testid="{testid}s-all"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
      class="mx-1 mb-1 rounded px-2 py-1.5 text-left text-xs text-base-content/80 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
    >
      {expanded ? $LL.web.home.fewer() : $LL.web.home.all({ count: rows.length })}
    </button>
  {/if}

  {#if menu}
    {@const at = menu}
    <div class="fixed z-40" style="left: {at.x}px; top: {at.y}px">
      <DropdownMenu bind:open={menuOpen} testid="{testid}-menu">
        {#snippet trigger(attrs)}
          <!-- The anchor, not a control: a right-click has no button of its
               own to hang a menu on (the tab menu's arrangement). -->
          <button
            use:melt={attrs}
            type="button"
            tabindex="-1"
            aria-label={t.actions_for({ name: at.name })}
            class="block size-px opacity-0"
          ></button>
        {/snippet}
        {#snippet children(attrs)}
          <MenuItem
            item={attrs.item}
            testid="{testid}-menu:remove"
            onSelect={() => act(() => removeRow(at.path))}
          >
            {t.remove()}
          </MenuItem>
          <MenuSeparator separator={attrs.separator} />
          <MenuItem
            item={attrs.item}
            testid="{testid}-menu:up"
            disabled={at.index === 0}
            onSelect={() => act(() => favourites.move(at.path, -1))}
          >
            {t.move_up()}
          </MenuItem>
          <MenuItem
            item={attrs.item}
            testid="{testid}-menu:down"
            disabled={at.index === favourites.items.length - 1}
            onSelect={() => act(() => favourites.move(at.path, 1))}
          >
            {t.move_down()}
          </MenuItem>
        {/snippet}
      </DropdownMenu>
    </div>
  {/if}
</svelte:element>
