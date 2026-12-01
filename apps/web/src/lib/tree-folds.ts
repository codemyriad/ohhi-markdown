/**
 * Which folders of the file tree are folded, per vault, on this device
 * (`navigation-shaping` N1).
 *
 * Device-local by nature, like the pane tree beside it in localStorage
 * (`workspace-layout.ts`): how far a tree is unfolded is where one person was
 * looking on one screen. Versioned, tolerant on read, and losing it costs a
 * few clicks, never data. One key per vault: `editor:tree-folds:<room>`.
 *
 * **The default, and why the state is two sets.** A vault with nothing
 * stored does not open everything: the top-level folders are unfolded (their
 * contents are the first thing a tree should show) and every folder below
 * them is folded. So what is kept is only where the person departed from
 * that: the deeper folders they unfolded (`open`) and the top-level folders
 * they folded (`folded`). A folder that appears later — made by a peer, an
 * agent or another app — is in neither set and simply takes the default for
 * its depth; nothing has to be rewritten when the vault changes.
 *
 * `revealed` is the note whose ancestors were last unfolded for it. Opening a
 * note unfolds the folders on the way to it, once: with the note remembered,
 * a tree that is mounted again over the same open note (the navigator drawer
 * closing and reopening, a relaunch) leaves a folder the person folded since
 * the way they left it.
 *
 * **Pruning.** A fold is never dropped because its folder is missing from
 * the file list at hand: that list can be incomplete for as long as a mount
 * is still attaching, and a write in that window would forget folds the
 * person still has. Stale entries leave in two ways only, both safe: a
 * rename or move carries them along (`renameFolds`), and *Collapse all*
 * (`foldAll`) empties `open`, the set that grows. An entry for a deleted
 * folder that survives until then is a few bytes and is read by nobody.
 *
 * Everything but the four storage functions is pure over an immutable
 * `FoldState`; the tree holds one and replaces it.
 */
import { readJson, writeJson } from './config.js'

const PREFIX = 'editor:tree-folds:'
const VERSION = 1

export interface FoldState {
  /** Folders below the top level that are unfolded. */
  readonly open: ReadonlySet<string>
  /** Top-level folders that are folded. */
  readonly folded: ReadonlySet<string>
  /** The note whose ancestors were last unfolded for it, else null. */
  readonly revealed: string | null
}

interface StoredFolds {
  version: number
  open: unknown
  folded: unknown
  revealed: unknown
}

const NONE: ReadonlySet<string> = new Set()

/** The default: top-level folders unfolded, everything below them folded. */
export function defaultFolds(): FoldState {
  return { open: NONE, folded: NONE, revealed: null }
}

const topLevel = (dir: string): boolean => !dir.includes('/')

export function isFolded(state: FoldState, dir: string): boolean {
  return topLevel(dir) ? state.folded.has(dir) : !state.open.has(dir)
}

function withMember(set: ReadonlySet<string>, value: string, member: boolean): ReadonlySet<string> {
  if (set.has(value) === member) return set
  const next = new Set(set)
  if (member) next.add(value)
  else next.delete(value)
  return next
}

/** Fold or unfold one folder. The same state back when nothing changes. */
export function setFolded(state: FoldState, dir: string, folded: boolean): FoldState {
  if (isFolded(state, dir) === folded) return state
  return topLevel(dir)
    ? { ...state, folded: withMember(state.folded, dir, folded) }
    : { ...state, open: withMember(state.open, dir, !folded) }
}

export function toggleFold(state: FoldState, dir: string): FoldState {
  return setFolded(state, dir, !isFolded(state, dir))
}

/** Unfold `dir` and every folder on the way to it ('' = the vault root: nothing to do). */
export function unfoldTo(state: FoldState, dir: string): FoldState {
  if (!dir) return state
  const segments = dir.split('/')
  let next = state
  for (let i = 1; i <= segments.length; i++) next = setFolded(next, segments.slice(0, i).join('/'), false)
  return next
}

/**
 * Show the note at `path`: unfold its ancestors — and only them — and
 * remember it was shown. No folder outside its path is touched.
 */
export function revealNote(state: FoldState, path: string): FoldState {
  const slash = path.lastIndexOf('/')
  const next = unfoldTo(state, slash === -1 ? '' : path.slice(0, slash))
  return next.revealed === path ? next : { ...next, revealed: path }
}

/**
 * Fold every folder — the toolbar's *Collapse all*. `dirs` is the folders
 * on screen; a top-level folder already folded stays so even when it is not
 * among them (its rows may not have arrived yet).
 */
export function foldAll(state: FoldState, dirs: readonly string[]): FoldState {
  return { ...state, open: NONE, folded: new Set([...state.folded, ...dirs.filter(topLevel)]) }
}

/** `path` after `from` became `to`: `from` itself, or anything inside it; else null. */
function moved(path: string, from: string, to: string): string | null {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : null
}

/**
 * Follow a rename or a move: the folds of `from` and of everything inside it
 * go with it to `to`, and so does the revealed note. A folder that changes
 * depth keeps what the person saw — folded stays folded, unfolded stays
 * unfolded — whichever set its new depth is kept in. The same state back when
 * nothing it holds moved.
 */
export function renameFolds(state: FoldState, from: string, to: string): FoldState {
  if (!from || from === to) return state
  const dirs = [...state.open, ...state.folded].filter((d) => moved(d, from, to) !== null)
  const revealed = state.revealed === null ? null : moved(state.revealed, from, to)
  if (dirs.length === 0 && revealed === null) return state

  const was = dirs.map((d) => ({ to: moved(d, from, to)!, folded: isFolded(state, d) }))
  const gone = new Set(dirs)
  let next: FoldState = {
    open: new Set([...state.open].filter((d) => !gone.has(d))),
    folded: new Set([...state.folded].filter((d) => !gone.has(d))),
    revealed: revealed ?? state.revealed,
  }
  for (const d of was) next = setFolded(next, d.to, d.folded)
  return next
}

function keyFor(vaultKey: string): string {
  return PREFIX + vaultKey
}

const paths = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string' && p !== '') : []

/**
 * The stored folds for a vault, or the default when nothing usable is there
 * (never written, another version, not the shape this module writes).
 */
export function loadFolds(vaultKey: string): FoldState {
  const raw = readJson<StoredFolds>(keyFor(vaultKey))
  if (!raw || typeof raw !== 'object' || raw.version !== VERSION) return defaultFolds()
  return {
    // Each set holds only its own depth, so a hand-edited entry at the wrong
    // depth cannot contradict the default it would never be read against.
    open: new Set(paths(raw.open).filter((d) => !topLevel(d))),
    folded: new Set(paths(raw.folded).filter(topLevel)),
    revealed: typeof raw.revealed === 'string' && raw.revealed ? raw.revealed : null,
  }
}

/**
 * Write the folds for a vault, exactly as held. Nothing is pruned here: the
 * file list a tree sees is not known to be complete (a shared folder's rows
 * arrive after the vault's own), so "not in the list" is no evidence that a
 * folder is gone. See the note on pruning at the top of the file.
 */
export function saveFolds(vaultKey: string, state: FoldState): void {
  writeJson(keyFor(vaultKey), {
    version: VERSION,
    open: [...state.open].sort(),
    folded: [...state.folded].sort(),
    revealed: state.revealed,
  } satisfies StoredFolds)
}

/**
 * Follow renames in a vault's STORED folds — the host's `onRenamed`, whether
 * or not a tree is on screen. True when the stored folds changed, so a
 * mounted tree knows to read them again.
 */
export function renameStoredFolds(vaultKey: string, moves: readonly { from: string; to: string }[]): boolean {
  const before = loadFolds(vaultKey)
  let next = before
  for (const { from, to } of moves) next = renameFolds(next, from, to)
  if (next === before) return false
  saveFolds(vaultKey, next)
  return true
}

/**
 * The host's rename hook, whole: follow `moves` in the stored folds of the
 * vault they happened in (`room`), and say whether the tree ON SCREEN — the
 * one over `openRoom` — has to read its folds again.
 *
 * The two rooms differ while a vault boots: it reports renames before it is
 * installed, with the previous vault (or none) still open. Those moves belong
 * to the booting vault's folds — a tree mounted for it later reads them from
 * storage — and must neither be applied to the open vault's folds nor be lost.
 */
export function followStoredRenames(
  room: string,
  moves: readonly { from: string; to: string }[],
  openRoom: string | null
): boolean {
  return renameStoredFolds(room, moves) && room === openRoom
}
