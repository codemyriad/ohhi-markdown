<script lang="ts">
  /**
   * The *Add tab to group* picker's host (`navigation-shaping` N2): turns
   * `groups.adding` — the request `group.add-tab` leaves when a pane holds
   * several groups the tab could join — into the menu, placed under that tab.
   *
   * Rendered inside the editor area's `<main>`, not with the shell's other
   * group overlays: a menu, unlike a dialog, has to sit inside a landmark
   * (axe's `region` rule), and the pane area is the one it belongs to. It is
   * `position: fixed`, so where it is mounted decides nothing about where it
   * is drawn.
   */
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { displayName } from '../collection-cells.js'
  import type { GroupShell } from '../group-ui.svelte.js'
  import { findPane } from '../panes.js'
  import { homeTabName, viewDef } from '../views.js'
  import type { PaneShell } from '../workspace-panes.svelte.js'
  import AddToGroupMenu from './AddToGroupMenu.svelte'

  interface Props {
    panes: PaneShell
    groups: GroupShell
  }

  let { panes, groups }: Props = $props()

  const pane = $derived(groups.adding ? findPane(panes.layout, groups.adding.paneId) : null)
  const tab = $derived(pane?.tabs.find((x) => x.id === groups.adding?.tabId) ?? null)
  /** The one answer to "what could this tab join" — the command's guard reads it too. */
  const options = $derived(groups.adding && tab ? groups.joinable(groups.adding.paneId) : [])
  const homeName = homeTabName(() => $LL.web.tabs.untitled())
  const name = $derived(
    !tab
      ? ''
      : tab.path
        ? displayName(tab.path)
        : tab.view
          ? viewDef(tab.view).title($LL, tab.viewArg)
          : homeName()
  )

  /**
   * Where the menu hangs: under the tab being placed, or at its pane's corner
   * when the layout draws no strip. The tab exists and its strip is mounted
   * before the command can run, so the DOM is read as the request arrives.
   */
  let at = $state.raw<{ request: unknown; x: number; y: number } | null>(null)
  $effect(() => {
    const request = groups.adding
    if (!request) {
      at = null
      return
    }
    // Ids are minted by `nextId`, so they are safe inside the selector string.
    const el = document.querySelector(`[data-testid="tab:${request.paneId}:${request.tabId}"]`)
    const box = (el ?? document.querySelector(`[data-pane-id="${request.paneId}"]`))?.getBoundingClientRect()
    at = box
      ? { request, x: box.left + (el ? 0 : 8), y: el ? box.bottom : box.top + 8 }
      : { request, x: 8, y: 8 }
  })

  /**
   * Where the keyboard goes when the picker closes: the placed tab's own tab
   * stop, or — in a layout that draws no strip — its pane's editor.
   */
  function focusForTab(paneId: string, tabId: string): HTMLElement | null {
    return (
      document.querySelector<HTMLElement>(`[data-testid="tab:${paneId}:${tabId}"] [role="tab"]`) ??
      document.querySelector<HTMLElement>(`[data-pane-id="${paneId}"] .cm-content`)
    )
  }

  // The tab closed, or its last candidate group went away, under an open
  // picker: there is nothing left to ask.
  $effect(() => {
    if (groups.adding && (!tab || options.length === 0)) groups.finishAdding(null)
  })
</script>

{#if groups.adding && tab && options.length > 0 && at && at.request === groups.adding}
  {@const request = groups.adding}
  {#key request}
    <AddToGroupMenu
      {options}
      {name}
      {at}
      onPick={(groupId) => groups.finishAdding(groupId)}
      focusAfter={() => focusForTab(request.paneId, request.tabId)}
    />
  {/key}
{/if}
