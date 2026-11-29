<script lang="ts">
  /**
   * The picker behind `group.add-tab` (`navigation-shaping` N2): which of the
   * pane's groups the focused tab should join. Shown only when there is more
   * than one to choose from — `group-ui` puts the tab straight into a lone
   * candidate.
   *
   * It is the shell's `DropdownMenu` hung off a zero-size trigger, the shape
   * `TabContextMenu` already uses for a menu that no button opens: arrows,
   * Home/End, typeahead and Escape are the menu's own, and the rows are the
   * same dot-and-name rows as that menu's *Add to group* section. The anchor
   * is the tab being placed, so the question appears where its answer lands.
   */
  import { melt } from '@melt-ui/svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { groupLabel } from '../group-ui.svelte.js'
  import type { Group } from '../panes.js'
  import DropdownMenu from '../ui/DropdownMenu.svelte'
  import MenuItem from '../ui/MenuItem.svelte'
  import MenuSection from '../ui/MenuSection.svelte'
  import GroupDot from './GroupDot.svelte'

  interface Props {
    /** The groups the tab could join, in strip order. */
    options: readonly Group[]
    /** The tab's name, for the menu's accessible name. */
    name: string
    /** Where the menu opens, in client pixels: under the tab it is about. */
    at: { x: number; y: number }
    /** The answer: a group id, or null when the menu was dismissed. */
    onPick: (groupId: string | null) => void
  }

  let { options, name, at, onPick }: Props = $props()

  const t = $derived($LL.web.groups)

  /**
   * What held the keyboard when the command ran — the editor, usually. The
   * trigger unmounts with the menu, so Melt's focus return would land on
   * `<body>`; this hands the keyboard back to where the person was typing.
   */
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null

  let open = $state(true)
  let answered = false
  function answer(groupId: string | null): void {
    if (answered) return
    answered = true
    onPick(groupId)
    queueMicrotask(() => before?.focus())
  }
  $effect(() => {
    if (!open) answer(null)
  })
</script>

<div class="fixed z-40" style="left: {at.x}px; top: {at.y}px">
  <DropdownMenu bind:open testid="group-add-menu">
    {#snippet trigger(attrs)}
      <!-- The anchor, not a control: it exists so the menu has somewhere to
           attach under the tab. -->
      <button
        use:melt={attrs}
        type="button"
        tabindex="-1"
        aria-label={t.add_menu.label({ name })}
        class="block size-px opacity-0"
      ></button>
    {/snippet}
    {#snippet children(attrs)}
      <MenuSection label={t.add_menu.heading()}>
        {#each options as group (group.id)}
          <MenuItem item={attrs.item} testid="group-add:{group.id}" onSelect={() => answer(group.id)}>
            <span class="flex items-center gap-2">
              <GroupDot color={group.color} />
              <span class="min-w-0 truncate">{groupLabel(group.name)}</span>
            </span>
          </MenuItem>
        {/each}
      </MenuSection>
    {/snippet}
  </DropdownMenu>
</div>
