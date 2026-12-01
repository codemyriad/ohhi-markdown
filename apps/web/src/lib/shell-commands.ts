/**
 * The shell's command table and its one keyboard entry point.
 *
 * Registration ORDER is the contract here (B7, W2, X2, R1.3): the `app.*` /
 * `nav.*` / `file.*` defaults first, then `workspace.*` + `tab.*`, then
 * `group.*`, then `view.*`, so a later table's binding of a shared key wins
 * — as the registry documents — and the active keymap sits over all of them
 * (applied by `keymap.svelte.ts`, which the registry keeps across these
 * registrations). Keeping the order in one function is the point of this file.
 */
import { getLL } from '@ohhi/i18n'
import type { Command, CommandRegistry } from './commands.js'
import { aiEnabled } from './ai-config.svelte.js'
import type { DailyShell } from './daily.svelte.js'
import { desktopDownloads } from './downloads.svelte.js'
import type { Favourites } from './favourites.svelte.js'
import type { FileActions } from './file-actions.svelte.js'
import type { GroupShell } from './group-ui.svelte.js'
import { HELP_COMMAND_IDS, type HelpCommandId } from './help.svelte.js'
import type { FlashInput } from './notices.js'
import { defaultCommands, type LayoutFileSource, type PaletteMode } from './navigation.svelte.js'
import { choiceOf } from './resource-kind.js'
import type { Resources } from './resources.svelte.js'
import type { ShareActions } from './share-actions.svelte.js'
import type { ShellLayout } from './shell-layout.svelte.js'
import { canComment, commentOnSelection } from './threads.svelte.js'
import { suggestionCommands } from './suggestions.svelte.js'
import { runSkillCommand } from './skill-routing.js'
import { captureFocusedSelection, harness, newSessionId, queueMention, stopRun } from './sessions.svelte.js'
import { containingDir } from './tree-model.js'
import { railForm } from './layout.js'
import { BUILTIN_LAYOUTS, offersView } from './layout-spec.js'
import { VIEW_KINDS, type TabView } from './panes.js'
import { parentFolder, splitPath } from './path-names.js'
import { viewDef } from './views.js'
import { vaultCommands, vaultOpenCommands, type VaultSwitchHost } from './vault-switch.js'
import type { PaneShell } from './workspace-panes.svelte.js'

export interface ShellCommandDeps {
  registry: CommandRegistry
  openPalette(mode: PaletteMode): void
  panes: Pick<PaneShell, 'commands' | 'readCommands' | 'formatCommands' | 'travel' | 'handleKey' | 'home'> &
    Partial<Pick<PaneShell, 'tableCommands'>>
  groups: Pick<GroupShell, 'commands' | 'savedCommands'>
  daily: Pick<DailyShell, 'openToday' | 'step' | 'steps'>
  fileOps: Pick<FileActions, 'createNote' | 'createCollection' | 'op'>
  sharing: Pick<ShareActions, 'addShareOpen' | 'folderSharePath'>
  /** The open vault's mounts ('' = the root): the share sheet opens on the shared folder around a note. */
  mounts(): readonly { path: string }[]
  /**
   * The folder the focused tab is browsing ('' = the top of the vault), or
   * null when it is not a folder browser (`navigation-shaping` N4). Absent →
   * never browsing.
   */
  browsedFolder?(): string | null
  /** The column toggles, and the spec whose `views` decides which view commands are offered. */
  layout: Pick<ShellLayout, 'treeOpen' | 'railOpen' | 'spec'>
  /** The focused pane's active path, or null with no vault or no note. */
  selectedPath(): string | null
  /** True while a vault is open (it may be showing behind the manager). */
  hasWorkspace(): boolean
  /** True while that vault is what is on screen — the keyboard's gate. */
  inWorkspace(): boolean
  /**
   * True while a dialog or a text field owns the keyboard (M4): a command
   * that acts on the pane tree must not fire from inside it.
   */
  claimed(): boolean
  openDeviceLink(): void
  /** Open a registered view tab (`views.ts`), and whether developer tools are on (the inspector's `when`). */
  openView(id: TabView, arg?: string): void
  devtools(): boolean
  /** `app.reload-resources` (quiet-shell F9): re-read the resource roots and re-apply the layout. */
  reloadResources?(): void
  /**
   * `app.clear-notifications`: the drawer's *Clear all* — every row leaves the
   * drawer (the log keeps them) and the bell reads as seen. Absent → no command.
   */
  notices?: { clear(): void }
  /**
   * Focus mode (quiet-shell F7): `view.focus` toggles it and `Escape` leaves
   * it. Absent → no command and no Escape handling.
   */
  focusMode?: { active(): boolean; toggle(): void; leave(): void }
  /**
   * Templates (quiet-shell F11): one palette row per file, `template:<name>`,
   * from a provider; `template.insert` opens the picker.
   */
  templates?: { commands(): Command[] }
  /**
   * Help (first-run E1): one row per `help.*` id, each running `run(id)` —
   * `runHelp` in help.svelte.ts, the function the Help menu's rows call.
   * `menuMounted` gates `help.menu`: with no Help menu on screen (a layout
   * without the `help` readout) there is nothing for it to open.
   */
  help?: { run(id: HelpCommandId): void; menuMounted(): boolean }
  /** Feedback to a gesture (`workspace.flash`): a command that cannot act says why. */
  flash?(input: FlashInput): void
  /**
   * Favourites (`navigation-shaping` N3): `favourite.toggle` adds the focused
   * note to the person's list, or takes it out. Absent → no command.
   */
  favourites?: Pick<Favourites, 'toggle'>
  /**
   * The navigator's Files section (`navigation-shaping` N8): `nav.files-view`
   * switches it between the tree and the one-folder list, and
   * `nav.files-note-folder` puts that list on a folder, switching to it if
   * the tree was on show. Both run what the navigator's own controls run.
   * Absent → no commands.
   */
  filesView?: { toggle(): void; showFolder(folder: string): void }
  /**
   * Switching vault (`navigation-shaping` N7): `vault.switch` opens the
   * picker, `vault.last` goes back to the previously open vault, and a
   * provider adds one `vault.open:<room>` per registered vault. All of
   * them run `switchTo` — the function the navigator's menu calls. Absent →
   * no commands.
   */
  vaults?: VaultSwitchHost
}

/**
 * Something on screen that Escape belongs to before Focus mode: an open menu
 * (Melt's dropdowns render in place, as `role=menu`), CodeMirror's completion
 * list, or a popover. Dialogs and text fields are `claimed()` already.
 */
export function escapeTaken(doc: Document | undefined = globalThis.document): boolean {
  if (!doc) return false
  return doc.querySelector('[role="menu"], .cm-tooltip-autocomplete, [data-melt-popover-content]') !== null
}

/** Commands that act on the pane tree — or the note — behind whatever is on top (M4). */
const WORKSPACE_COMMANDS = /^(?:workspace|tab|group|format)\./

export interface ShellCommands {
  /**
   * Global hotkeys, to be bound in the CAPTURE phase.
   *
   * Capture matters: a keymap file may bind a chord CodeMirror's defaults
   * also use — Chris's own `Mod+ArrowLeft`/`Mod+ArrowRight` sidebar toggles
   * are `standardKeymap`'s word/line motion (the built-in defaults take no
   * such key since QA round 2, 2026-10-16, but a file can). CM6 calls
   * preventDefault but not stopPropagation, so a bubble-phase handler would
   * run the command *and* move the caret. Capturing lets an app command
   * claim the key first and stop it, which is the precedence Obsidian has.
   */
  onKeydown(e: KeyboardEvent): void
}

export function installShellCommands(deps: ShellCommandDeps): ShellCommands {
  const { registry, panes, groups, daily, fileOps, sharing, layout } = deps
  const hasVault = (): boolean => deps.hasWorkspace()
  /**
   * Which folder "Share this folder…" means: the shared folder the open note
   * is inside, else the note's own folder. The vault root is not a folder
   * that shares (it LINKS, to your own devices), so a top-level note has none.
   */
  const shareTarget = (): string | null => {
    const path = hasVault() ? deps.selectedPath() : null
    if (!path) return null
    const around = deps.mounts().find((m) => m.path !== '' && path.startsWith(`${m.path}/`))
    return around ? around.path : containingDir(path, 'text') || null
  }

  registry.register(
    ...defaultCommands({
      quickOpen: () => deps.openPalette('quick-open'),
      commandPalette: () => deps.openPalette('command'),
      search: () => deps.openPalette('search'),
      newNote: () => void fileOps.createNote(''),
      toggleSidebar: () => (layout.treeOpen = !layout.treeOpen),
      toggleRail: () => {
        // A pinned column is not collapsed — it is unpinned, from its own
        // header (Chris, 2026-10-06). Open, the sidebar key focuses it.
        if (layout.railOpen && railForm(layout.spec.regions) === 'column') {
          document.querySelector<HTMLElement>('[data-testid="right-rail"] [role="tab"][aria-selected="true"]')?.focus()
          return
        }
        layout.railOpen = !layout.railOpen
      },
      // Fork 4: back/forward walk the FOCUSED TAB's own trail, not one
      // workspace-wide list — with four panes, "back" jumping panes is a
      // surprise, and a tab replaced in place is exactly what has a trail.
      back: () => panes.travel(-1),
      forward: () => panes.travel(1),
      hasNote: () => deps.selectedPath() != null,
      deleteNote: () => {
        const path = deps.selectedPath()
        if (path) fileOps.op = { type: 'delete', path, kind: 'text' }
      },
      moveNote: () => {
        const path = deps.selectedPath()
        if (path) fileOps.op = { type: 'move', path, kind: 'text' }
      },
      newFolder: () => {
        if (hasVault()) fileOps.op = { type: 'new-folder', dir: containingDir(deps.selectedPath(), 'text') }
      },
      newCollection: () => {
        if (hasVault()) void fileOps.createCollection(containingDir(deps.selectedPath(), 'text'))
      },
      addShare: () => {
        if (hasVault()) sharing.addShareOpen = { dir: '' }
      },
      shareFolder: () => {
        const target = shareTarget()
        if (target) sharing.folderSharePath = target
      },
      canShareFolder: () => shareTarget() !== null,
      linkDevice: () => {
        if (hasVault()) deps.openDeviceLink()
      },
      dailyToday: () => void daily.openToday(),
      dailyPrev: () => daily.step('prev'),
      dailyNext: () => daily.step('next'),
      hasPrevDaily: () => daily.steps.prev !== null,
      hasNextDaily: () => daily.steps.next !== null,
      openView: (id, arg) => deps.openView(id, arg),
      devtools: () => deps.devtools(),
    })
  )
  // The layout's `views` (quiet-shell F1) decides which view tabs the palette
  // offers: a view it does not list keeps its tab type, loses its command.
  // An empty list offers every view.
  for (const id of VIEW_KINDS) {
    // Settings is never hidden by a layout: it is where a layout is changed back.
    if (id === 'settings') continue
    const command = registry.get(viewDef(id).command.id)
    if (!command) continue
    const when = command.when
    registry.register({ ...command, when: () => offersView(layout.spec, id) && (when ? when() : true) })
  }
  // navigation-shaping N4: the folder browser on the open note's folder — or,
  // from a browser, on the folder around it (one level up; nothing above the
  // top). `nav.browse-vault`, the top, is the `browse` view's own row above.
  // Unbound: no free chord is conventional for it.
  {
    const browseTarget = (): string | null => {
      if (!hasVault()) return null
      const browsed = deps.browsedFolder?.() ?? null
      if (browsed !== null) return browsed === '' ? null : parentFolder(browsed)
      const path = deps.selectedPath()
      return path ? splitPath(path).folder : null
    }
    const t = getLL().web
    registry.register({
      id: 'nav.browse-folder',
      title: t.browse.commands.folder(),
      group: t.commands.groups.navigate(),
      when: () => offersView(layout.spec, 'browse') && browseTarget() !== null,
      run: () => {
        const folder = browseTarget()
        if (folder !== null) deps.openView('browse', folder)
      },
    })
  }
  // Home (navigation-shaping N5, D5): the focused pane's Home tab brought
  // forward, or a new one — what the folder path's first level runs too.
  // Unbound, like the two browse commands beside it.
  {
    const t = getLL().web
    registry.register({
      id: 'nav.home',
      title: t.home.commands.home(),
      group: t.commands.groups.navigate(),
      when: () => hasVault(),
      run: () => panes.home(),
    })
  }
  // Focus mode (quiet-shell F7, Decision 6): a window state, never saved.
  // `Mod+.` — free in every table, and a plain key on every layout (the
  // shifted `Mod+Shift+.` reads as `>` on a US board, which no binding matches).
  const focusMode = deps.focusMode
  if (focusMode) {
    const t = getLL().web.commands
    registry.register({
      id: 'view.focus',
      title: t.focus_mode(),
      group: t.groups.view(),
      keys: 'Mod+.',
      when: () => deps.hasWorkspace(),
      run: () => focusMode.toggle(),
    })
  }
  // Re-read `.ohhi/` and the user root, re-apply the layout (quiet-shell F9).
  // Desktop watches the folder too, but a watcher that fails to start fails
  // silently — this is the way back.
  const reloadResources = deps.reloadResources
  if (reloadResources) {
    const t = getLL().web.commands
    registry.register({
      id: 'app.reload-resources',
      title: t.reload_resources(),
      group: t.groups.app(),
      run: () => reloadResources(),
    })
  }
  // Clear the notification drawer: the drawer's own
  // *Clear all*, for the palette and a key.
  const notices = deps.notices
  if (notices) {
    const t = getLL().web.commands
    registry.register({
      id: 'app.clear-notifications',
      title: t.clear_notifications(),
      group: t.groups.app(),
      when: () => deps.hasWorkspace(),
      run: () => notices.clear(),
    })
  }
  // *Use layout file…* (round 3, Q6): the one place a layout FILE is chosen —
  // Settings › Layout edits this device's overrides and never names a file.
  {
    const t = getLL().web.commands
    registry.register({
      id: 'layout.use-file',
      title: t.layout_use_file(),
      group: t.groups.view(),
      run: () => deps.openPalette('layouts'),
    })
  }
  // *Get the desktop app* (docs/public-deploy.md): Settings › About, where
  // the file for this computer is. Offered only where the section is — a
  // browser whose build names a downloads list. App-level: no vault needed.
  {
    const t = getLL().web.commands
    registry.register({
      id: 'app.desktop-download',
      title: t.desktop_download(),
      group: t.groups.app(),
      when: () => desktopDownloads.offered(),
      run: () => deps.openView('settings', 'about'),
    })
  }
  // Favourites (navigation-shaping N3): the focused note in or out of the
  // list. No default key — the tree's and the tab's menu carry it, and a
  // keymap file binds it.
  const favourites = deps.favourites
  if (favourites) {
    registry.register({
      id: 'favourite.toggle',
      title: getLL().web.favourites.commands.toggle(),
      group: getLL().web.commands.groups.navigate(),
      when: () => deps.hasWorkspace() && deps.selectedPath() != null,
      run: () => {
        const path = deps.selectedPath()
        if (path) favourites.toggle({ path, kind: 'note' })
      },
    })
  }
  // The navigator's Files section (navigation-shaping N8): its switch, and
  // the list's target button — the one thing that moves the list to the open
  // note (D10). Each opens the navigator first: a view switched out of sight
  // would read as nothing happening. No default keys.
  const filesView = deps.filesView
  if (filesView) {
    const t = getLL().web
    registry.register(
      {
        id: 'nav.files-view',
        title: t.tree.commands.files_view(),
        group: t.commands.groups.navigate(),
        when: () => hasVault(),
        run: () => {
          layout.treeOpen = true
          filesView.toggle()
        },
      },
      {
        id: 'nav.files-note-folder',
        title: t.tree.commands.note_folder(),
        group: t.commands.groups.navigate(),
        when: () => hasVault() && deps.selectedPath() != null,
        run: () => {
          const path = deps.selectedPath()
          if (!path) return
          layout.treeOpen = true
          filesView.showFolder(splitPath(path).folder)
        },
      }
    )
  }
  // Switching vault (navigation-shaping N7). No default keys: there is no
  // free conventional chord (the one editors use for "open recent", `Ctrl+R`,
  // is the browser's reload, and Obsidian ships its vault switcher unbound) —
  // a keymap file binds them, the per-vault rows included: a vault's room is
  // its own stable id, so that provider is bindable (unlike the saved groups').
  const vaults = deps.vaults
  if (vaults) {
    registry.register(...vaultCommands(vaults, () => deps.openPalette('vaults')))
    registry.addProvider(() => vaultOpenCommands(vaults), { bindable: true })
  }
  // Help (first-run E1): the menu's rows, one command each, so the palette
  // lists them and a keymap can bind them. App-level: they work with no vault.
  const help = deps.help
  if (help) {
    const t = getLL().web.help.commands
    const title: Record<HelpCommandId, () => string> = {
      'help.menu': t.menu,
      'help.start': t.start,
      'help.shortcuts': t.shortcuts,
      'help.recovery': t.recovery,
      'help.sharing': t.sharing,
      'help.customise': t.customise,
      'help.agents': t.agents,
      'help.changes': t.changes,
      'help.report': t.report,
    }
    registry.register(
      ...HELP_COMMAND_IDS.map(
        (id): Command => ({
          id,
          title: title[id](),
          group: getLL().web.commands.groups.help(),
          ...(id === 'help.menu' ? { when: () => help.menuMounted() } : {}),
          run: () => help.run(id),
        })
      )
    )
  }
  // Templates (quiet-shell F11): `template.insert` opens the picker; each file
  // is its own palette row, from a provider because the set is the folder's.
  const templates = deps.templates
  if (templates) {
    const t = getLL().web.commands
    registry.register({
      id: 'template.insert',
      title: t.template_insert(),
      group: t.groups.templates(),
      run: () => deps.openPalette('templates'),
    })
    registry.addProvider(() => templates.commands())
  }
  // The writing harness's commands (`harnessCommands`).
  registry.register(...harnessCommands(deps))
  // Every `workspace.*` and `tab.*` row of the command table (B7). Registered
  // after the defaults so a later rebind of a shared key wins, as the registry
  // documents.
  registry.register(...panes.commands())
  // The `group.*` table (W2). Registered after the pane rows for the same
  // reason they come after the defaults: a later registration wins a shared key.
  registry.register(...groups.commands())
  // The `view.*` + `edit.toggle-checkbox` table (read X2). Same order rule.
  registry.register(...panes.readCommands())
  // The `format.*` table (quiet-shell F4). Last, so `Mod+B/I/K` are its own;
  // the editor's matching CM6 keymap never double-fires, because this handler
  // runs in the capture phase and stops the event before CM6 sees it.
  registry.register(...panes.formatCommands())
  // The `table.*` table (E4): palette-only, no key, shown while the caret is
  // in a table. Optional so a host without tables (and the tests) need not care.
  registry.register(...(panes.tableCommands?.() ?? []))
  // One palette row per SAVED group (Fork 2-A). A provider rather than
  // registrations, because the ids come and go every time a group is closed
  // or reopened — and a row nobody can predict is a row nobody can bind.
  registry.addProvider(() => groups.savedCommands())

  function onKeydown(e: KeyboardEvent): void {
    if (!deps.inWorkspace()) return
    // A live pane mode owns the keyboard: its letters are commands, not text,
    // and this handler is in the capture phase so CodeMirror never sees them.
    if (panes.handleKey(e)) return
    // Escape leaves Focus mode — unless a dialog, a field, a menu or the
    // completion list is what Escape is for right now. Capture phase, so the
    // editor never sees it; nothing else in the shell binds a bare Escape.
    if (
      e.key === 'Escape' &&
      !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
      deps.focusMode?.active() &&
      !deps.claimed() &&
      !escapeTaken()
    ) {
      e.preventDefault()
      e.stopPropagation()
      deps.focusMode.leave()
      return
    }
    const command = registry.match(e)
    if (!command) return
    // …but a command that acts on the workspace must not fire from inside a
    // dialog or a text field: capture phase means `Mod+W` typed into Settings'
    // relay-URL box used to close a tab behind it (M4). Navigation and the
    // overlays themselves still answer — they are how you get out.
    //
    // Swallowed rather than let through: these are the browser's own chords
    // (`Mod+W` closes the window, `Mod+P` prints), and handing them back would
    // be a worse surprise than the command they stand in for.
    if (WORKSPACE_COMMANDS.test(command.id) && deps.claimed()) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    e.preventDefault()
    e.stopPropagation()
    void command.run()
  }

  return { onKeydown }
}

/**
 * The writing harness's `ai.*` rows and `note.comment`. Every `ai.*` row is
 * listed only while a provider exists (`when: aiEnabled` — never
 * `when: () => false`, so the table and `COMMAND_IDS` agree); comments are
 * not AI and are offered whenever a note is open in an editor.
 */
export function harnessCommands(
  deps: Pick<ShellCommandDeps, 'flash'> & Partial<Pick<ShellCommandDeps, 'selectedPath' | 'openView'>>
): Command[] {
  const t = getLL().web.ai.commands
  const group = getLL().web.commands.groups.ai()
  // The Session view's commands: a session from the focused selection,
  // the selection into the current session, stop. `ai.new-session` ships
  // unbound — `Mod+L` is `edit.toggle-checkbox` (Obsidian's key), which is
  // registered later and would win it; `Mod+Shift+L` is the one key to the
  // session: with a selection it carries it along, without one it simply
  // opens the current session, or starts one (Chris, 2026-10-15: a session
  // must be reachable without selecting text first).
  const capture = () => captureFocusedSelection(deps.selectedPath?.() ?? null)
  const open = (id: string): void => {
    harness.current = id
    deps.openView?.('session', id)
  }
  const sessionRows: Command[] = [
    {
      id: 'ai.new-session',
      title: t.new_session(),
      group,
      when: () => aiEnabled(),
      run: async () => {
        const id = newSessionId()
        const mention = await capture()
        if (mention) queueMention(id, mention)
        open(id)
      },
    },
    {
      id: 'ai.add-selection',
      title: t.add_selection(),
      group,
      keys: 'Mod+Shift+L',
      when: () => aiEnabled(),
      run: async () => {
        const mention = await capture()
        const id = harness.current ?? newSessionId()
        if (mention) queueMention(id, mention)
        open(id)
      },
    },
    {
      // The selection handle's *Ask* (selection explorations; Chris's
      // answer 3): the session beside the note, the selection queued as a
      // chip, the composer focused — nothing is sent. What `ai.add-selection`
      // does, with a selection required: it is about THIS passage.
      id: 'ai.ask-selection',
      title: t.ask_selection(),
      group,
      when: () => aiEnabled(),
      run: async () => {
        const mention = await capture()
        if (!mention) return deps.flash?.({ level: 'info', text: t.ask_needs_selection() })
        const id = harness.current ?? newSessionId()
        queueMention(id, mention)
        open(id)
      },
    },
    {
      id: 'ai.stop-run',
      title: t.stop_run(),
      group,
      when: () => aiEnabled(),
      run: () => {
        if (!stopRun()) deps.flash?.({ level: 'info', text: getLL().web.ai.session.nothing_running() })
      },
    },
  ]
  return [
    ...sessionRows,
    // A picker of the usable skills that fit the selection or the note → `startRun`.
    runSkillCommand({ flash: deps.flash, selectedPath: deps.selectedPath }),
    // Suggestions in the note: accept/reject at the caret or in the note, undo the agent.
    ...suggestionCommands(deps.flash),
    // Comments are NOT an AI feature: offered whenever a note is open in
    // an editor, provider or not; only the bubble's *Send to agent* is gated.
    {
      id: 'note.comment',
      title: t.comment(),
      group: getLL().web.commands.groups.file(),
      keys: 'Mod+Shift+M',
      when: canComment,
      run: () => void commentOnSelection(deps.flash),
    },
  ]
}

/**
 * What the palette's *Use layout file…* lists and applies (round 3, Q6):
 * every layout file the roots offer — `.ohhi/layouts/*.json`, the user
 * root's, the built-in *Default* first — and the one in use marked. Picking
 * one sets `config.layout.active` (`layout.setActive`); the device's
 * overrides and pins stay laid over whichever file it is.
 *
 * Each row names its root (settings-shaping ST6) — this vault, your config
 * folder or built in — what it shadows, and whether Settings › Customise
 * lists it under Problems (`resources.overview`, when the loader has it: one
 * fresh read of the roots per opening, so a broken file says so here too).
 */
export function layoutFileSource(
  resources: Pick<Resources, 'list'> & Partial<Pick<Resources, 'overview'>>,
  layout: Pick<ShellLayout, 'active' | 'setActive'>
): LayoutFileSource {
  return {
    async rows() {
      const overview = resources.overview ? await resources.overview().catch(() => null) : null
      const entries = overview?.entries.layouts ?? (await resources.list('layouts'))
      const broken = new Set((overview?.problems ?? []).filter((p) => p.kind === 'layouts').map((p) => p.name))
      return entries.map((entry) => {
        const choice = choiceOf(entry, BUILTIN_LAYOUTS)
        const builtin = entry.root === 'builtin'
        return {
          name: choice,
          title: builtin ? getLL().web.palette.layouts.builtin() : entry.name,
          ...(builtin ? {} : { subtitle: entry.path }),
          active: layout.active === choice,
          root: entry.root,
          shadows: entry.shadows,
          ...(broken.has(entry.name) ? { broken: true } : {}),
        }
      })
    },
    use(name) {
      const entry = name.startsWith('custom:') || (BUILTIN_LAYOUTS as readonly string[]).includes(name)
      if (entry) void layout.setActive(name as Parameters<typeof layout.setActive>[0])
    },
  }
}
