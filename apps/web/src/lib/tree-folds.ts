/**
 * Which folders of the file tree are folded, per vault, on this device
 * (`navigation-shaping` N1).
 *
 * Device-local by nature, like the pane tree beside it in localStorage
 * (`workspace-layout.ts`): how far a tree is unfolded is where one person was
 * looking on one screen. Versioned, tolerant on read, and losing it costs a
 * few clicks, never data.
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
 * Everything here is a pure function over an immutable `FoldState`; the tree
 * holds one and replaces it.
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

/** Fold every folder in `dirs` — the toolbar's *Collapse all*. */
export function foldAll(state: FoldState, dirs: readonly string[]): FoldState {
  return { ...state, open: NONE, folded: new Set(dirs.filter(topLevel)) }
}

/**
 * Drop the folders that are no longer in the vault, so a renamed or deleted
 * folder does not sit in storage for ever. `dirs` is every folder path the
 * vault holds now.
 */
export function pruneFolds(state: FoldState, dirs: readonly string[]): FoldState {
  const known = new Set(dirs)
  const keep = (set: ReadonlySet<string>): ReadonlySet<string> => {
    const kept = [...set].filter((d) => known.has(d))
    return kept.length === set.size ? set : new Set(kept)
  }
  const open = keep(state.open)
  const folded = keep(state.folded)
  return open === state.open && folded === state.folded ? state : { ...state, open, folded }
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
 * Write the folds for a vault. `dirs` — every folder the vault holds — prunes
 * what is written; pass `null` while the file list is not known (a vault
 * still booting has no folders yet, and pruning against that would forget
 * every fold).
 */
export function saveFolds(vaultKey: string, state: FoldState, dirs: readonly string[] | null): void {
  const kept = dirs ? pruneFolds(state, dirs) : state
  writeJson(keyFor(vaultKey), {
    version: VERSION,
    open: [...kept.open].sort(),
    folded: [...kept.folded].sort(),
    revealed: kept.revealed,
  } satisfies StoredFolds)
}
