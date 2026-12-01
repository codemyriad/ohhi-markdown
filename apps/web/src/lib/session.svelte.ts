/**
 * The session: which vault is open, and the view that shows while none is.
 *
 * This is the shell's boot state machine, out of `App.svelte` so it can be
 * driven in a test with a `setup` that resolves, rejects or never settles.
 * Three views — `manager`, `connecting`, `workspace` — and one invariant:
 * a boot that was cancelled or superseded can neither install its workspace
 * nor touch the view, however late it settles (`bootGen`).
 *
 * The manager's own actions (open a folder, join, link a device, remove) live
 * in `manager.svelte.ts` and write `failure`, `busy` and `joining` here; this
 * module owns the transitions, not the affordances.
 */
import type { IndexSink, PullProgress, Workspace, WorkspaceConfig } from './workspace.svelte.js'
import type { VaultEntry } from './config.js'
import { touchVault } from './config.js'
import { getLL } from '@ohhi/i18n'
import { isAccessRefused } from './fs-access.js'
import type { AppConfig, MemoryModeConfig } from './params.js'
import { markThemeNoticeShown, themeNoticeShown } from './config.js'
import { restoreVaultTheme, themeState } from './theme.svelte.js'
import { exampleSource, isExampleTheme } from './theme-examples.js'
import { themePath } from './theme-files.js'

export type SessionView = 'manager' | 'connecting' | 'workspace'

/** Boot failure surfaced on the manager — against its vault row when room is set. */
export interface BootFailure {
  room: string | null
  message: string
  /**
   * The desktop fs scope refused the vault's folder (DEL-89): the manager
   * offers "Allow access to this folder again" instead of a broken vault.
   */
  access?: true
  /**
   * Another tab of this browser holds the vault (one tab per browser vault,
   * join-share-brief P3): nothing is wrong with the entry, so the manager
   * says only that, with *Try again* for once the other tab has closed.
   */
  elsewhere?: true
}

/** A whole vault arriving (device-link N2): the two-phase panel's subject. */
export interface Joining {
  entry: VaultEntry
  destination: string
  /**
   * What is arriving (first-run F1): a whole vault through a device link, or
   * a folder share opened as its own vault — the panel titles them apart.
   */
  kind: 'device' | 'folder'
}

/** What the session needs from the rest of the shell. */
export interface SessionHost {
  /** The one index every workspace writes into (V2b). */
  index: IndexSink
  /** Point the index at the new vault — or at nothing, BEFORE the next one fills it. */
  attachIndex(ws: Workspace | null): void
  /** After `ui.files` exists, so the restored tree is pruned first (B6). */
  attachPanes(ws: Workspace | null, room: string): void
  /**
   * A rename must reach the tabs in the same turn the file list changes (B6, S9-Q4).
   * `room` is the vault the moves happened in — NOT always the one on screen:
   * a vault reports renames while it is still booting, before it is installed
   * and while the previous vault is still the open one. Anything kept per
   * vault must follow by this room, never by "the open workspace".
   */
  onRenamed(moves: { from: string; to: string }[], room: string): void
  userName(): string
  /**
   * The injected clock (golden rule 5): what a boot's duration is measured
   * on (`vault_opened`) and what stamps a vault's last-opened time.
   */
  now(): number
  /**
   * A one-shot timer on the same clock; returns its cancel. Bounds the flush
   * of the vault being left, and spaces the one retry of a claim.
   */
  schedule(fn: () => void, ms: number): () => void
  /** The vault to reopen on a plain launch, if any. */
  lastVault(): VaultEntry | null
  /** A registered vault just opened: refresh the manager's lists, remind about storage… */
  onOpened(ws: Workspace, entry: VaultEntry): void
  /** Injected so a test can hand back a fake, a rejection or a boot that hangs. */
  setup(cfg: WorkspaceConfig): Promise<Workspace>
  /**
   * Claim the vault for this tab before it opens (one tab per browser vault,
   * join-share-brief P3): the release function, or null when another tab
   * holds it — the boot then fails against the entry with `open_elsewhere`.
   * Absent: nothing to claim (the desktop, the memory contract).
   */
  claimVault?(entry: VaultEntry): Promise<(() => void) | null>
  configForSession(entry: VaultEntry, user: string): Promise<WorkspaceConfig>
  configForMemory(cfg: MemoryModeConfig): Promise<WorkspaceConfig>
}

export interface Session {
  readonly view: SessionView
  readonly workspace: Workspace | null
  failure: BootFailure | null
  /** True from the first click until the boot settles (N2); the manager disables itself on it. */
  busy: boolean
  joining: Joining | null
  /** Reported from inside `setup`, before it resolves — the progress panel's feed (S10 Q4). */
  readonly pull: PullProgress | null
  /**
   * Initial routing. `deepLinked` is a share link in the URL: the manager
   * then shows with it prefilled instead of reopening the last vault.
   */
  start(config: AppConfig, deepLinked: boolean): void
  /** Boot a registered vault; failures land on the manager, never a dead end. */
  boot(entry: VaultEntry): Promise<void>
  /** Abandon the boot in flight; back to whatever was showing before. */
  cancel(): void
  showManager(): void
  /** The manager's Back — only offered when a workspace is open. */
  showWorkspace(): void
  /**
   * Tear the open workspace down NOW (its vault is about to be removed), so
   * its debounced flushes cannot write into a half-wiped namespace.
   */
  close(): void
}

/**
 * How long a switch waits for the vault being left to write its last edits
 * to their files before it goes on without them (the text is then in the doc
 * blobs, and reaches the files when that vault is next opened).
 */
export const LEAVE_FLUSH_MS = 3_000

/**
 * A browser releases a Web Lock a moment AFTER its holder lets go. A boot
 * that waited for a cancelled boot of the same vault to settle asks once
 * more after this long before it believes "open in another tab".
 */
export const CLAIM_RETRY_MS = 100

export function createSession(host: SessionHost): Session {
  let view = $state<SessionView>('connecting')
  let workspace = $state.raw<Workspace | null>(null)
  let failure = $state<BootFailure | null>(null)
  let busy = $state(false)
  let joining = $state<Joining | null>(null)
  let pull = $state<PullProgress | null>(null)
  /**
   * Boot generation: bumped by cancel, by close and by every new boot, so a
   * stale `setup` settling late can neither install itself nor clobber the
   * view. A cancelled boot's workspace is disposed when it settles.
   */
  let bootGen = 0
  /** The open vault's claim (P3): released when it closes or another takes its place. */
  let releaseVault: (() => void) | null = null
  /**
   * The shell has ONE index, and a boot fills it while the previous vault is
   * still the open one. `indexOwner` is the boot generation whose workspace
   * may write it — the booting vault's from the moment it takes the index,
   * the open vault's (`openGen`) otherwise — so a boot that was cancelled or
   * superseded, whose `setup` is still running, writes nothing.
   */
  let indexOwner = -1
  /** The generation the open workspace was booted under; -1 with none open. */
  let openGen = -1
  /**
   * Every boot whose `setup` has not settled and been disposed of yet, by
   * vault. A new boot of the SAME vault waits for it: two sessions never run
   * over one folder, and a cancelled boot's claim is back before it is asked
   * for again (navigation-shaping N7).
   */
  const settling = new Map<string, Promise<void>>()

  function install(ws: Workspace, room: string, gen: number, release: (() => void) | null = null): void {
    workspace?.dispose()
    releaseVault?.()
    releaseVault = release
    workspace = ws
    openGen = gen
    indexOwner = gen
    host.attachIndex(ws)
    host.attachPanes(ws, room)
    void restoreCustomTheme(ws)
  }

  /** The index sink a booting workspace is handed: live only while that boot owns the index. */
  function gatedIndex(gen: number): IndexSink {
    return {
      upsert: (doc) => {
        if (indexOwner === gen) host.index.upsert(doc)
      },
      remove: (guid) => {
        if (indexOwner === gen) host.index.remove(guid)
      },
      rename: (guid, path) => {
        if (indexOwner === gen) host.index.rename(guid, path)
      },
    }
  }

  /**
   * A boot ended without installing — it failed, was refused or was
   * cancelled. If it (or a boot it superseded) had taken the index, give it
   * back: drop what the abandoned boot wrote, point navigation at the vault
   * that is still open and feed it that vault's notes again. Without this
   * the open vault is on screen with nothing to find and nothing that opens.
   */
  function restoreOpen(): void {
    if (indexOwner === openGen) return
    host.attachIndex(null)
    indexOwner = openGen
    if (!workspace) return
    host.attachIndex(workspace)
    workspace.reindex()
  }

  /**
   * The vault being left writes its last edits to their files BEFORE it is
   * disposed (golden rule 1): `dispose` cancels the debounced flushes, so an
   * edit typed just before a fast switch would otherwise stay out of its
   * file until that vault is next opened. Bounded on the injected clock — a
   * stuck write must not hold the switch.
   */
  function flushLeaving(ws: Workspace): Promise<void> {
    return new Promise((resolve) => {
      const cancel = host.schedule(resolve, LEAVE_FLUSH_MS)
      void ws
        .flushPending()
        .catch(() => {})
        .then(() => {
          cancel()
          resolve()
        })
    })
  }

  /**
   * `busy` stays TRUE until this resolves (device-link N2): the join path used
   * to clear it and then await the boot, so the manager re-enabled every
   * button while a whole vault was being pulled. A first join with `joining`
   * set keeps its failure on the progress panel instead of the manager — the
   * panel offers the retry, and retrying is the right move for a stall.
   */
  async function boot(entry: VaultEntry): Promise<void> {
    const gen = ++bootGen
    // From the request to the workspace being on screen (navigation-shaping
    // N7): the claim, the adapter and store, and all of `setup`.
    const requestedAt = host.now()
    view = 'connecting'
    failure = null
    busy = true
    pull = null
    // A boot of this vault that was cancelled or superseded and has not
    // settled yet still holds its claim and its session: wait for it.
    const prior = settling.get(entry.room)
    if (prior) {
      await prior
      if (gen !== bootGen) return
    }
    let done!: () => void
    const mine = new Promise<void>((resolve) => (done = resolve))
    settling.set(entry.room, mine)
    try {
      await run(entry, gen, requestedAt, prior !== undefined)
    } finally {
      if (settling.get(entry.room) === mine) settling.delete(entry.room)
      done()
    }
  }

  /** The claim again, once, after a wait: only for a boot that waited for an earlier one of the same vault. */
  async function claimAgain(claimVault: NonNullable<SessionHost['claimVault']>, entry: VaultEntry): Promise<(() => void) | null> {
    await new Promise<void>((resolve) => void host.schedule(resolve, CLAIM_RETRY_MS))
    return claimVault(entry)
  }

  async function run(entry: VaultEntry, gen: number, requestedAt: number, waited: boolean): Promise<void> {
    // One tab per browser vault (P3): refused here, before anything is read.
    // Absent: nothing to claim (the desktop, the memory contract).
    let release: (() => void) | null = () => {}
    if (host.claimVault) {
      release = await host.claimVault(entry)
      if (release === null && waited && gen === bootGen) release = await claimAgain(host.claimVault, entry)
    }
    if (gen !== bootGen) {
      release?.()
      return
    }
    if (release === null) {
      failure = { room: entry.room, message: getLL().web.manager.open_elsewhere({ name: entry.name }), elsewhere: true }
      joining = null
      view = 'manager'
      busy = false
      restoreOpen()
      return
    }
    // Drop the previous vault's index BEFORE the next one fills it, and take
    // it: from here only this boot's workspace may write it.
    host.attachIndex(null)
    indexOwner = gen
    try {
      const ws = await host.setup({
        ...(await host.configForSession(entry, host.userName())),
        index: gatedIndex(gen),
        onPathsRenamed: (moves) => host.onRenamed(moves, entry.room),
        onPull: (progress) => {
          if (gen === bootGen) pull = progress
        },
      })
      if (gen !== bootGen) {
        ws.dispose() // cancelled or superseded while awaiting
        release()
        return
      }
      const leaving = workspace
      if (leaving) {
        await flushLeaving(leaving)
        if (gen !== bootGen) {
          ws.dispose() // cancelled or superseded while the old vault was writing
          release()
          return
        }
      }
      install(ws, entry.room, gen, release)
      const openedAt = host.now()
      touchVault(entry.room, openedAt)
      joining = null
      view = 'workspace'
      // Into the vault's own log, at info: the Log view keeps it, nothing
      // toasts. Only a boot that was installed is timed — a failed, cancelled
      // or superseded one logs nothing here.
      ws.notify({ level: 'info', code: 'vault_opened', params: { name: entry.name, ms: Math.max(0, Math.round(openedAt - requestedAt)) } })
      host.onOpened(ws, entry)
    } catch (err) {
      // Not the claim of a vault that did get installed (a throw after it).
      if (releaseVault !== release) release()
      if (gen !== bootGen) return
      failure =
        entry.vault.kind === 'tauri' && isAccessRefused(err)
          ? { room: entry.room, message: getLL().web.manager.access_lost(), access: true }
          : { room: entry.room, message: err instanceof Error ? err.message : String(err) }
      if (!joining) view = 'manager'
      restoreOpen()
    } finally {
      if (gen === bootGen) busy = false
    }
  }

  /** Memory URL contract (dev / Playwright L2) — bypasses the manager entirely. */
  async function bootMemory(cfg: MemoryModeConfig): Promise<void> {
    const gen = ++bootGen
    view = 'connecting'
    host.attachIndex(null)
    indexOwner = gen
    try {
      const ws = await host.setup({
        ...(await host.configForMemory(cfg)),
        index: host.index,
        onPathsRenamed: (moves) => host.onRenamed(moves, cfg.room),
      })
      if (gen !== bootGen) {
        ws.dispose()
        return
      }
      install(ws, ws.room, gen)
      view = 'workspace'
    } catch (err) {
      if (gen !== bootGen) return
      failure = { room: null, message: err instanceof Error ? err.message : String(err) }
      view = 'manager'
    }
  }

  /**
   * The pre-paint script shows the stand-in for a vault theme (the default
   * of its polarity), because the theme's CSS lives in the vault and cannot
   * be read until one is open. Fetch and install it as soon as it can be; a
   * vault without the folder keeps the stand-in (`restoreVaultTheme`).
   *
   * Nord Light and Dark were built-ins until Fork 4-A moved them into the
   * vault: a device that chose one finds its preference naming a vault theme
   * (`custom:nord-dark`), and the first vault it opens without the folder is
   * said ONCE per name, ever — the example to add and how (`theme_retired`).
   */
  async function restoreCustomTheme(ws: Workspace): Promise<void> {
    const outcome = await restoreVaultTheme((path) => ws.readAppFile(path))
    const name = themeState.fellBackFrom
    if (outcome !== 'missing' || name === null || !isExampleTheme(name) || themeNoticeShown(name)) return
    markThemeNoticeShown(name)
    ws.notify({
      level: 'warn',
      code: 'theme_retired',
      params: { name, path: themePath(name), example: exampleSource(name) },
    })
  }

  return {
    get view() {
      return view
    },
    get workspace() {
      return workspace
    },
    get failure() {
      return failure
    },
    set failure(next) {
      failure = next
    },
    get busy() {
      return busy
    },
    set busy(next) {
      busy = next
    },
    get joining() {
      return joining
    },
    set joining(next) {
      joining = next
    },
    get pull() {
      return pull
    },
    start(config, deepLinked) {
      if (config.kind === 'memory') {
        void bootMemory(config)
      } else if (config.kind === 'error') {
        failure = { room: null, message: config.message }
        view = 'manager'
      } else {
        const last = host.lastVault()
        if (last && !deepLinked) {
          // Attempted once; a failure routes to the manager with the error
          // shown against this entry (no reload retrap — the entry is fixable there).
          void boot(last)
        } else {
          view = 'manager'
        }
      }
    },
    boot,
    cancel() {
      bootGen++
      joining = null
      pull = null
      busy = false
      view = workspace ? 'workspace' : 'manager'
      // The abandoned boot had taken the index: the open vault gets it back.
      restoreOpen()
    },
    showManager() {
      view = 'manager'
    },
    showWorkspace() {
      view = 'workspace'
    },
    close() {
      ++bootGen // supersede any in-flight boot of this vault
      host.attachIndex(null)
      host.attachPanes(null, '')
      workspace?.dispose()
      workspace = null
      openGen = -1
      indexOwner = -1
      releaseVault?.()
      releaseVault = null
    },
  }
}
