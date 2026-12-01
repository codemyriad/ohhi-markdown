<script lang="ts">
  /**
   * `path` (`navigation-shaping` N4, D5): where the readout's tab is, as
   * folders — the vault's name, then every folder the note lives in, never
   * the note's own name (the tab strip says that). A folder's level opens
   * the folder browser there (`ViewShell.browse`); the first level, the
   * vault's name, is Home (`ViewShell.home`, what `nav.home` runs;
   * `navigation-shaping` N5) — the browser at the top of the vault is
   * `nav.browse-vault` and Home's own *Browse all*. With the browser itself
   * in that tab the crumbs are its own folder's, the last one marked current,
   * and a level moves that browser in place; with Home in that tab the
   * vault's name stands alone, marked current. In a per-pane status bar the
   * levels act on THAT pane.
   *
   * A layout whose `views` does not offer `browse` hides the browse commands,
   * and the crumbs follow it: the folders as plain text, and the collapsed
   * menu down to its first row — so the readout never opens a view the layout
   * took away. Home is no view a layout can take away, so the vault's name
   * stays a door.
   *
   * The crumbs are cut by `folderLevels` (`path-names.ts`), the same cut the
   * header layout's `Breadcrumb` draws from; which of them are in the bar is
   * `pathCrumbs` (`folder-browse.ts`): below the shell's small-screen
   * breakpoint, or for a path too deep for a bar, only the nearest folder,
   * with every level behind one menu, top first. The readout is the bar's
   * one shrinkable item: capped to a share of the window, every name
   * truncating, so it gives way before anything beside it does.
   */
  import { ChevronRight, Ellipsis } from '@lucide/svelte'
  import { melt } from '@melt-ui/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { pathCrumbs } from '../../folder-browse.js'
  import { offersView } from '../../layout-spec.js'
  import { splitPath, type FolderLevel } from '../../path-names.js'
  import { readoutPlacement, targetOf, type ReadoutContext } from '../../readouts.js'
  import { screen } from '../../small-screen.svelte.js'
  import DropdownMenu from '../../ui/DropdownMenu.svelte'
  import MenuItem from '../../ui/MenuItem.svelte'
  import { getViewShell } from '../../views.js'

  let { ctx }: { ctx: ReadoutContext } = $props()

  const shell = getViewShell()
  const t = $derived($LL.web.browse.path)
  const focused = $derived(targetOf(ctx))
  /** The tab is a folder browser: the crumbs are its folder's, the last one where it is. */
  const browsing = $derived(focused.tab?.view === 'browse')
  /** The tab is Home — no note, no view: the vault's name is where it is. */
  const atHome = $derived(focused.tab != null && focused.tab.path == null && !focused.tab.view)
  const folder = $derived(
    browsing ? (focused.tab?.viewArg ?? '') : focused.path ? splitPath(focused.path).folder : ''
  )
  const crumbs = $derived(
    pathCrumbs(folder, shell?.vaultName() ?? $LL.common.vault_root(), { narrow: screen.small })
  )
  /** Whether the layout offers the browser at all (`views`); without it the levels are text. */
  const doors = $derived(shell !== null && offersView(ctx.layout.spec, 'browse'))
  const placement = $derived(readoutPlacement(ctx, 'start'))
  let menuOpen = $state(false)

  /** The vault's own level (`path: ''`): Home, in any layout. */
  const isVault = (level: FolderLevel): boolean => level.path === ''
  /** The readout's own pane when a status bar drew it; the focused one otherwise. */
  const go = (level: FolderLevel): void => {
    if (isVault(level)) shell?.home(ctx.pane?.id)
    else if (ctx.pane) shell?.browse(level.path, { paneId: ctx.pane.id })
    else shell?.browse(level.path)
  }
  /** What a level's door says it does. */
  const hint = (level: FolderLevel): string => (isVault(level) ? $LL.web.home.title() : t.open({ name: level.name }))
  /** `path-level:Projects/Plans`; the vault's own level is `path-level:`. */
  const testid = (prefix: string, level: FolderLevel): string => `${prefix}:${level.path}`
  const crumb =
    'min-w-0 truncate rounded px-1 py-[calc((var(--ed-size-control)-1rem)/2)] text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
</script>

<nav
  aria-label={t.label()}
  data-testid="path"
  data-collapsed={crumbs.menu ? 'true' : 'false'}
  class="flex min-w-0 shrink items-center overflow-hidden text-xs {crumbs.menu ? 'max-w-[28vw]' : 'max-w-[32vw]'}"
>
  <!-- The path clips itself (`navigation-shaping` N6): squeezed, it gives way
       and never paints over the bar's right group, where the sync readout
       is. Its focus rings are drawn inside the controls for that reason. -->
  <ol class="m-0 flex min-w-0 list-none items-center gap-0.5 p-0">
    {#if crumbs.menu && shell}
      <!-- Every level, the vault's (Home) first; only that one where the layout offers no browser. -->
      {@const levels = doors ? crumbs.menu : crumbs.menu.slice(0, 1)}
      <li class="flex shrink-0 items-center gap-0.5">
        {#key placement}
          <DropdownMenu {placement} testid="path-menu" bind:open={menuOpen}>
            {#snippet trigger(attrs)}
              <button
                use:melt={attrs}
                type="button"
                aria-label={t.levels()}
                title={t.levels()}
                data-testid="path-levels"
                class="inline-flex h-ed-control w-[var(--ed-control-width,var(--ed-size-control))] shrink-0 items-center justify-center rounded text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <Ellipsis size={16} strokeWidth={1.75} aria-hidden="true" class="size-ed-icon shrink-0" />
              </button>
            {/snippet}
            {#snippet children(attrs)}
              {#each levels as level (level.path)}
                <MenuItem
                  item={attrs.item}
                  testid={testid('path-menu-level', level)}
                  onSelect={() => {
                    menuOpen = false
                    go(level)
                  }}
                >
                  <span class="block max-w-64 truncate" title={hint(level)}>{level.name}</span>
                </MenuItem>
              {/each}
            {/snippet}
          </DropdownMenu>
        {/key}
        <ChevronRight size={12} aria-hidden="true" class="shrink-0 text-base-content/70" />
      </li>
    {/if}
    {#each crumbs.shown as level, i (level.path)}
      {@const last = i === crumbs.shown.length - 1}
      <li class="flex min-w-0 items-center gap-0.5 {last ? '' : 'shrink-[2]'}">
        {#if (browsing || atHome) && last}
          <span
            aria-current="page"
            data-testid={testid('path-level', level)}
            class="min-w-0 truncate px-1 py-0.5 font-medium text-base-content"
          >
            {level.name}
          </span>
        {:else if shell === null || (!doors && !isVault(level))}
          <span data-testid={testid('path-level', level)} class="min-w-0 truncate px-1 py-0.5 text-base-content/70">
            {level.name}
          </span>
        {:else}
          <button
            type="button"
            data-testid={testid('path-level', level)}
            title={hint(level)}
            onclick={() => go(level)}
            class={crumb}
          >
            {level.name}
          </button>
        {/if}
        {#if !last}
          <ChevronRight size={12} aria-hidden="true" class="shrink-0 text-base-content/70" />
        {/if}
      </li>
    {/each}
  </ol>
</nav>
