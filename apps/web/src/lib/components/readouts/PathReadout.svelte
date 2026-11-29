<script lang="ts">
  /**
   * `path` (`navigation-shaping` N4, D5): where the readout's tab is, as
   * folders — the vault's name, then every folder the note lives in, never
   * the note's own name (the tab strip says that). Each level opens the
   * folder browser there (`ViewShell.browse`); the vault's name opens it at
   * the top. With the browser itself in that tab the crumbs are its own
   * folder's, the last one marked current, and a level moves that browser in
   * place. In a per-pane status bar the levels act on THAT pane.
   *
   * A layout whose `views` does not offer `browse` hides the browse commands,
   * and the crumbs follow it: the same levels as plain text — no buttons, no
   * menu — so the readout never opens a view the layout took away.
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

  /** The readout's own pane when a status bar drew it; the focused one otherwise. */
  const go = (level: FolderLevel): void => {
    if (ctx.pane) shell?.browse(level.path, { paneId: ctx.pane.id })
    else shell?.browse(level.path)
  }
  /** `path-level:Projects/Plans`; the vault's own level is `path-level:`. */
  const testid = (prefix: string, level: FolderLevel): string => `${prefix}:${level.path}`
  const crumb =
    'min-w-0 truncate rounded px-1 py-0.5 text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary'
</script>

<nav
  aria-label={t.label()}
  data-testid="path"
  data-collapsed={crumbs.menu ? 'true' : 'false'}
  class="flex min-w-0 shrink items-center text-xs {crumbs.menu ? 'max-w-[28vw]' : 'max-w-[32vw]'}"
>
  <ol class="m-0 flex min-w-0 list-none items-center gap-0.5 p-0">
    {#if crumbs.menu && doors}
      {@const levels = crumbs.menu}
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
                class="inline-flex shrink-0 items-center rounded p-1 text-base-content/70 hover:bg-base-200 hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Ellipsis size={16} strokeWidth={1.75} aria-hidden="true" />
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
                  <span class="block max-w-64 truncate">{level.name}</span>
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
        {#if browsing && last}
          <span
            aria-current="page"
            data-testid={testid('path-level', level)}
            class="min-w-0 truncate px-1 py-0.5 font-medium text-base-content"
          >
            {level.name}
          </span>
        {:else if !doors}
          <span data-testid={testid('path-level', level)} class="min-w-0 truncate px-1 py-0.5 text-base-content/70">
            {level.name}
          </span>
        {:else}
          <button
            type="button"
            data-testid={testid('path-level', level)}
            title={t.open({ name: level.name })}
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
