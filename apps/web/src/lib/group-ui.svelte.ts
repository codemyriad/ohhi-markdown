/**
 * The shell's half of tab groups (tab-groups W2, B8/B9, Forks 2-A and 3-A).
 *
 * `groups.ts` is pure and knows nothing about the clipboard, the index or an
 * open dialog; `workspace-panes.svelte.ts` owns the tree and the saved list.
 * This is the thin layer between them: which overlay is open, and the two
 * actions that need something outside the tree — the clipboard (*Copy N
 * links*) and the index (*Open links of this note as a group*). Both answer
 * the gesture through `flash` — a toast, not a log entry: it is feedback in
 * the place the person just acted (spike S22 Q1) — and neither reaches for
 * `toast()` itself.
 *
 * The components under `components/` render this and nothing else, so there
 * is exactly one place where a group decision is made.
 */
import { basename } from '@ohhi/index'
import { getLL } from '@ohhi/i18n'
import type { Command } from './commands.js'
import { groupRows, linksOf, type GroupRow } from './groups.js'
import { groupCommands, type GroupActions } from './pane-commands.js'
import { activeTab, findPane, groupOf, type Group } from './panes.js'
import type { PaneShell } from './workspace-panes.svelte.js'

/**
 * A group's name as anything on screen prints it — a group with no name yet is
 * the normal case for a keyboard create, and an empty chip says nothing. Read
 * through `getLL()` rather than `$LL` because the callers are a mix of
 * components and modules (the `tree-model.ts` / `pill-status.ts` pattern).
 */
export function groupLabel(name: string): string {
  return name || getLL().web.groups.untitled()
}

/** What the group UI needs from the rest of the shell. */
export interface GroupHost {
  /** True when more than one note in the vault carries this basename (B8). */
  ambiguousName(name: string): boolean
  /** The notes this note links out to, resolved to paths (R6's other way). */
  outgoingPaths(path: string): Promise<string[]>
  /** Gesture feedback: toasted once, never logged (spike S22's `flash`). */
  flash(input: { level: 'info' | 'warn' | 'error'; text: string; path?: string }): void
  /** Clipboard writer; injected so the copy path can be driven in a test. */
  write(text: string): Promise<void>
}

export interface GroupShell {
  /**
   * The chip's manage popover: the group it is on, and whether the group is
   * fresh — one just made by `group.new`, whose name field opens selected.
   */
  readonly manage: { groupId: string; fresh: boolean } | null
  readonly showAll: boolean
  /** The delete confirm — the one destructive op in the feature (B4). */
  readonly confirming: string | null
  /**
   * The *Add tab to group* picker (`navigation-shaping` N2): the tab being
   * placed and its pane. Only ever set when that pane holds two or more groups
   * the tab could join — with one, there is nothing to ask.
   */
  readonly adding: { paneId: string; tabId: string } | null
  openManage(groupId: string, fresh?: boolean): void
  closeManage(): void
  openShowAll(): void
  closeShowAll(): void
  askDelete(groupId: string): void
  cancelDelete(): void
  confirmDelete(): void
  /** The `▾` menu's and the dialog's rows: open groups first, then the list. */
  rows(paneId: string): GroupRow[]
  /** Go to a row's group — unfolding an open one, reopening a saved one. */
  openRow(row: GroupRow, paneId: string): void
  copyLinks(groupId: string): void
  openLinksAsGroup(paneId: string): void
  /** Group a pane's active tab and open the popover on it, name selected. */
  newFromActive(paneId?: string): void
  /**
   * The groups of a pane its active tab is not already in, in strip order —
   * the one answer to "what could this tab join", for the command's guard and
   * for the picker's rows alike.
   */
  joinable(paneId?: string): Group[]
  /**
   * Put a pane's active tab into a group: straight into the only candidate,
   * or through the picker when there are several (`group.add-tab`).
   */
  addActiveToGroup(paneId?: string): void
  /** The picker's answer: join `groupId`, or leave the tab alone when null. */
  finishAdding(groupId: string | null): void
  /** The `group.*` command rows (the table) … */
  commands(): Command[]
  /** … and the one-per-saved-group palette rows, which cannot be registered
   *  because the ids come and go with the list (Fork 2-A). */
  savedCommands(): Command[]
}

export function createGroupUi(panes: PaneShell, host: GroupHost): GroupShell {
  let manage = $state.raw<{ groupId: string; fresh: boolean } | null>(null)
  let showAll = $state(false)
  let confirming = $state.raw<string | null>(null)
  let adding = $state.raw<{ paneId: string; tabId: string } | null>(null)

  const paneOr = (paneId?: string): string => paneId ?? panes.layout.focus
  const activeIn = (paneId: string): { id: string; path: string | null } | null => {
    const p = findPane(panes.layout, paneId)
    return p ? activeTab(p) : null
  }

  function newFromActive(paneId?: string): void {
    const id = paneOr(paneId)
    const tab = activeIn(id)
    if (!tab) return
    const groupId = panes.newGroup(tab.id, id)
    // A group with no name yet is the normal case for a keyboard create, so
    // the popover opens on it with the field selected rather than leaving an
    // untitled chip on the strip.
    if (groupId) manage = { groupId, fresh: true }
  }

  function joinable(paneId?: string): Group[] {
    const p = findPane(panes.layout, paneOr(paneId))
    const tab = p ? activeTab(p) : null
    if (!p || !tab) return []
    const own = groupOf(p, tab.id)?.id
    return p.groups.filter((g) => g.id !== own)
  }

  function addActiveToGroup(paneId?: string): void {
    const id = paneOr(paneId)
    const tab = activeIn(id)
    const options = joinable(id)
    if (!tab || !options.length) return
    // One group to join is not a question. Several is, and the picker asks it
    // where the tab is rather than guessing the nearest.
    if (options.length === 1) panes.addToGroup(tab.id, options[0].id)
    else adding = { paneId: id, tabId: tab.id }
  }

  function finishAdding(groupId: string | null): void {
    const request = adding
    adding = null
    if (request && groupId) panes.addToGroup(request.tabId, groupId)
  }

  function copyLinks(groupId: string): void {
    const group = panes.findGroup(groupId)
    const paths = panes.groupPaths(groupId)
    if (!group || !paths.length) return
    const t = getLL().web.groups
    const name = groupLabel(group.name)
    void host
      .write(linksOf(paths, host.ambiguousName))
      .then(() => host.flash({ level: 'info', text: t.copied({ count: paths.length, name }) }))
      .catch(() => host.flash({ level: 'warn', text: t.copy_failed() }))
  }

  function openLinksAsGroup(paneId: string): void {
    const path = activeIn(paneId)?.path
    if (!path) return
    const t = getLL().web.groups
    void host.outgoingPaths(path).then((paths) => {
      if (!paths.length) {
        host.flash({ level: 'info', text: t.menu.no_links(), path })
        return
      }
      // Named after the note, so the group and the note it came from carry the
      // same label — the handoff R6 is about.
      panes.groupFromLinks(basename(path), paths, paneId)
    })
  }

  /** The four verbs act on the group holding the focused pane's active tab. */
  const actions: GroupActions = {
    newFromActive: () => newFromActive(),
    toggle: () => {
      const g = panes.activeGroup()
      if (g) panes.toggleGroup(g.id)
    },
    close: () => {
      const g = panes.activeGroup()
      if (g) panes.closeGroup(g.id)
    },
    copyLinks: () => {
      const g = panes.activeGroup()
      if (g) copyLinks(g.id)
    },
    ungroup: () => {
      const g = panes.activeGroup()
      if (g) panes.ungroupGroup(g.id)
    },
    move: (side) => {
      const g = panes.activeGroup()
      const other = panes.neighbourPane(side)
      if (g && other) panes.moveGroupToPane(g.id, other)
    },
    hasGroup: () => panes.activeGroup() !== null,
    addTab: () => addActiveToGroup(),
    canAddTab: () => joinable().length > 0,
    // The same path the strip-end list's *Open links of this note as a group*
    // takes, so the row and the command cannot drift apart.
    fromLinks: () => openLinksAsGroup(panes.layout.focus),
    hasNote: () => activeIn(panes.layout.focus)?.path != null,
  }

  return {
    get manage() {
      return manage
    },
    get showAll() {
      return showAll
    },
    get confirming() {
      return confirming
    },
    get adding() {
      return adding
    },
    openManage(groupId, fresh = false) {
      manage = { groupId, fresh }
    },
    closeManage() {
      manage = null
    },
    openShowAll() {
      showAll = true
    },
    closeShowAll() {
      showAll = false
    },
    askDelete(groupId) {
      // The popover steps aside: two open dialogs would be two focus traps,
      // and the confirm is the one that needs the answer.
      manage = null
      confirming = groupId
    },
    cancelDelete() {
      confirming = null
    },
    confirmDelete() {
      const id = confirming
      confirming = null
      manage = null
      if (id) panes.deleteGroup(id)
    },

    rows: (paneId) => groupRows(panes.layout, paneId, panes.savedGroups),

    openRow(row, paneId) {
      if (row.savedId) {
        panes.openSavedGroup(row.savedId, paneId)
        return
      }
      // Activating a tab already unfolds its group and focuses its pane
      // (`activateIn`), so going to an open group is one call.
      const first = row.groupId ? panes.findGroup(row.groupId)?.tabIds[0] : undefined
      if (first && row.paneId) panes.activate(row.paneId, first)
    },

    copyLinks,
    openLinksAsGroup,
    newFromActive,
    joinable,
    addActiveToGroup,
    finishAdding,
    commands: () => groupCommands(actions),
    savedCommands() {
      const t = getLL().web.groups
      const group = getLL().web.commands.groups.group()
      return panes.savedGroups.map((saved) => ({
        id: `group.open:${saved.id}`,
        title: t.commands.open({ name: groupLabel(saved.name) }),
        group,
        run: () => panes.openSavedGroup(saved.id),
      }))
    },
  }
}
