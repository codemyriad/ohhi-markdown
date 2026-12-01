<script lang="ts">
  /**
   * The folder browser (`navigation-shaping` N4, D3): the `browse` view tab —
   * one folder shown as a place. Its sub-folders first, then its files, in
   * the file tree's own order (`folder-browse.ts` reads them off `buildTree`);
   * a grid or a list, the choice kept on the device (`config.browse`).
   *
   * The folder is the tab's argument, so the tab comes back on it after a
   * reload and follows a rename (`panes.ts` `rename`, `FOLDER_VIEWS`). A
   * folder goes IN PLACE — the same tab, the folder left on its Back trail
   * (`ViewShell.browse`); a note opens the way a tree row opens it, Mod+click
   * in the background. A binary is listed as the tree lists it: named, marked
   * "not synced", not openable.
   *
   * It is for moving around, nothing more (D3): no filter, no columns, no
   * preview — a folder as a table is a collection. A row says only what the
   * app knows without asking: a folder's name and how many notes are under
   * it, a file's name.
   */
  import { ArrowUp, File, FileText, Folder, LayoutGrid, List, Star, Table2 } from '@lucide/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { untrack } from 'svelte'
  import { browsePref } from '../browse-layout.svelte.js'
  import { getFavouritesContext, type FavouriteKind } from '../favourites.svelte.js'
  import { folderContents, nearestFolder, type BrowseFile } from '../folder-browse.js'
  import { parentFolder, splitPath } from '../path-names.js'
  import { buildTree } from '../tree-model.js'
  import IconButton from '../ui/IconButton.svelte'
  import { getViewShell, type ViewProps } from '../views.js'

  let { workspace, tab }: ViewProps = $props()

  const shell = getViewShell()
  /** The person's favourites (`navigation-shaping` N3); absent → the cards carry no star. */
  const favourites = getFavouritesContext()
  const t = $derived($LL.web.browse)

  const folder = $derived(tab.viewArg ?? '')
  const tree = $derived(buildTree(workspace.ui.files))
  const contents = $derived(folderContents(tree, folder))
  /** A folder's name as a heading or a destination says it: its own, or the vault's at the top. */
  const nameOf = (path: string): string => (path ? splitPath(path).base : (shell?.vaultName() ?? $LL.common.vault_root()))
  /** Where *Up* goes; from a folder that is not there, the nearest one that is. */
  const up = $derived(contents.exists ? parentFolder(folder) : nearestFolder(tree, folder))

  /** One value for every browser on screen, kept on the device (`browse-layout.svelte.ts`). */
  const layout = $derived(browsePref.layout)

  const go = (to: string): void => shell?.browse(to, { tabId: tab.id })

  /**
   * A folder change is a new place in the same tab: start at its top, and
   * put the keyboard on its name. The control that was pressed is gone with
   * the folder it belonged to, so without this the focus falls to the page.
   * Only when the focus was in here (or already lost): Back pressed in the
   * toolbar keeps the toolbar's focus.
   */
  let scroller = $state<HTMLElement | null>(null)
  let heading = $state<HTMLElement | null>(null)
  let shownFolder: string | null = null
  $effect(() => {
    const next = folder
    const first = shownFolder === null
    const moved = shownFolder !== next
    shownFolder = next
    if (first || !moved) return
    untrack(() => {
      if (!scroller) return
      scroller.scrollTop = 0
      const active = document.activeElement
      if (!active || active === document.body || scroller.contains(active)) heading?.focus({ preventScroll: true })
    })
  })
  const open = (file: BrowseFile, e: MouseEvent): void =>
    shell?.openPath(file.path, { background: e.metaKey || e.ctrlKey })

  const grid = $derived(layout === 'grid')
  const titleId = $derived(`browse-title:${tab.id}`)
  /** One list's shape: cards that wrap, or rows. */
  const listClass = $derived(
    grid ? 'm-0 grid list-none grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 p-0' : 'm-0 flex list-none flex-col p-0'
  )
  /** One entry's shape, shared by a folder, a note and a binary. */
  const entryClass = $derived(
    grid
      ? 'flex h-full w-full min-w-0 items-start gap-2 rounded-lg border border-base-300 bg-base-100 p-3 text-left'
      : 'flex min-h-ed-row w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left'
  )
  /** Room for the star at a card's or a row's end, where there is one. */
  const starRoom = $derived(favourites ? 'pr-9' : '')
  const pressable = 'hover:bg-base-300/60 focus-visible:outline-2 focus-visible:outline-primary'
  const sectionHeading = 'm-0 mb-2 text-xs font-medium text-base-content/70'
</script>

<!--
  A folder's or a note's star: in the favourites or not, and one press changes
  it. A control beside the card's own button, never inside it. Shown while the
  card is under the pointer or holds the focus, always once it is on, and
  always where the pointer is a finger (nothing hovers there).
-->
{#snippet star(path: string, kind: FavouriteKind, name: string)}
  {#if favourites}
    {@const on = favourites.has(path)}
    <span
      class="absolute {grid ? 'top-1.5 right-1.5' : 'top-1/2 right-1 -translate-y-1/2'} transition-opacity
        {on ? '' : 'opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100'}"
    >
      <IconButton
        label={on ? $LL.web.favourites.remove_named({ name }) : $LL.web.favourites.add_named({ name })}
        icon={Star}
        iconClass={on ? 'fill-current' : ''}
        pressed={on}
        testid="browse-favourite:{path}"
        onclick={() => favourites.toggle({ path, kind })}
      />
    </span>
  {/if}
{/snippet}

<section
  data-testid="folder-browser"
  data-folder={folder}
  data-layout={layout}
  aria-labelledby={titleId}
  bind:this={scroller}
  class="h-full min-h-0 overflow-y-auto bg-base-200 text-sm text-base-content"
>
  <div class="mx-auto flex max-w-5xl flex-col gap-4 p-4">
    <header class="flex items-center gap-2">
      {#if folder !== ''}
        <IconButton
          label={t.up({ name: nameOf(up) })}
          icon={ArrowUp}
          testid="browse-up"
          onclick={() => go(up)}
        />
      {/if}
      <h2
        id={titleId}
        bind:this={heading}
        tabindex="-1"
        data-testid="browse-title"
        class="m-0 mr-auto min-w-0 truncate rounded text-base font-semibold focus-visible:outline-2 focus-visible:outline-primary"
      >
        {nameOf(folder)}
      </h2>
      <div role="group" aria-label={t.layout()} class="flex shrink-0 items-center gap-0.5">
        <IconButton
          label={t.grid()}
          icon={LayoutGrid}
          pressed={grid}
          testid="browse-layout:grid"
          onclick={() => (browsePref.layout = 'grid')}
        />
        <IconButton
          label={t.list()}
          icon={List}
          pressed={!grid}
          testid="browse-layout:list"
          onclick={() => (browsePref.layout = 'list')}
        />
      </div>
    </header>

    {#if !contents.exists}
      <!-- A restored tab whose folder was deleted, moved or renamed away. -->
      <div
        data-testid="browse-missing"
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-base-300 bg-base-100 p-4"
      >
        <div class="flex min-w-0 flex-col gap-1">
          <h3 class="m-0 text-base font-semibold">{t.missing.title()}</h3>
          <p class="m-0 text-base-content/80">{t.missing.body({ path: folder })}</p>
        </div>
        <button
          type="button"
          data-testid="browse-missing-up"
          onclick={() => go(up)}
          class="ml-auto shrink-0 rounded border border-base-300 px-2.5 py-1 text-xs text-base-content {pressable}"
        >
          {t.missing.up({ name: nameOf(up) })}
        </button>
      </div>
    {:else if contents.folders.length === 0 && contents.files.length === 0}
      <p data-testid="browse-empty" class="m-0 text-base-content/80">{t.empty()}</p>
    {:else}
      {#if contents.folders.length > 0}
        <!-- A heading, not a landmark: a region named "Notes" inside a folder named "notes" is two landmarks of one name. -->
        <div>
          <h3 class={sectionHeading}>{t.folders()}</h3>
          <ul data-testid="browse-folders" class={listClass}>
            {#each contents.folders as entry (entry.path)}
              <li class="group/card relative min-w-0">
                <button
                  type="button"
                  data-testid="browse-folder:{entry.path}"
                  onclick={() => go(entry.path)}
                  class="{entryClass} {starRoom} {pressable}"
                >
                  <Folder size={16} strokeWidth={1.75} aria-hidden="true" class="shrink-0 text-base-content/70 {grid ? 'mt-0.5' : ''}" />
                  <span class="flex min-w-0 flex-1 {grid ? 'flex-col gap-0.5' : 'items-baseline justify-between gap-3'}">
                    <span class="truncate font-medium">{entry.name}</span>
                    <span class="shrink-0 text-xs text-base-content/70">{t.note_count({ count: entry.notes })}</span>
                  </span>
                </button>
                {@render star(entry.path, 'folder', entry.name)}
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if contents.files.length > 0}
        <div>
          <h3 class={sectionHeading}>{t.notes()}</h3>
          <ul data-testid="browse-notes" class={listClass}>
            {#each contents.files as entry (entry.path)}
              <li class="group/card relative min-w-0">
                {#if entry.kind === 'text'}
                  {@const Icon = /\.base$/i.test(entry.path) ? Table2 : FileText}
                  <button
                    type="button"
                    data-testid="browse-note:{entry.path}"
                    onclick={(e) => open(entry, e)}
                    class="{entryClass} {starRoom} {pressable}"
                  >
                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" class="shrink-0 text-base-content/70 {grid ? 'mt-0.5' : ''}" />
                    <span class="min-w-0 flex-1 truncate">{entry.name}</span>
                  </button>
                  {@render star(entry.path, 'note', entry.name)}
                {:else}
                  <!-- A binary, as the tree shows one: there and named, outside sync, not openable. -->
                  <div data-testid="browse-file:{entry.path}" class="{entryClass} text-base-content/70">
                    <File size={16} strokeWidth={1.75} aria-hidden="true" class="shrink-0 {grid ? 'mt-0.5' : ''}" />
                    <span class="flex min-w-0 flex-1 {grid ? 'flex-col items-start gap-1' : 'items-center justify-between gap-3'}">
                      <span class="max-w-full truncate">{entry.name}</span>
                      <span class="shrink-0 rounded border border-base-300 px-1.5 py-0.5 text-[10px] tracking-wide uppercase">
                        {$LL.web.tree.not_synced()}
                      </span>
                    </span>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {/if}
  </div>
</section>
