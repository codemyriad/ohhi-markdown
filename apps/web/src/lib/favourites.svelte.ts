/**
 * Favourites (`navigation-shaping` N3): a short, ordered list of the notes
 * and folders a person chose, per vault, drawn at the top of the navigator.
 *
 * "Favourite", not "pin" (D1): a pin already names a tab's state and the
 * navigator as a column. A favourite belongs to the person, so the list is
 * kept through the `PersonalStore` seam (D4) — device-local today — and
 * never written straight to storage from here.
 *
 * **Two rules about what leaves the list.**
 *
 *  - *A favourite follows its target.* A rename or a move — of the note, of
 *    the folder, or of any folder above either — carries the entry along
 *    (`renameFavourites`, fed by the host's rename hook, the one the tabs and
 *    the tree's folds follow).
 *  - *A favourite is never dropped because its target is not in the file
 *    list.* That list is incomplete for as long as a shared folder is still
 *    arriving, so "not there" is no evidence of "gone". An entry whose target
 *    is absent is DRAWN as missing (`presentPaths`, `isMissing`), with a way
 *    to remove it, and the person decides.
 *
 * **Renames are scoped to their vault.** A vault reports renames while it is
 * still booting — before this list is pointed at it, and while the previous
 * vault's list is still the one held. So `renamed` takes the room the moves
 * happened in: the attached vault's are applied, the next vault's are kept
 * until `attach` and replayed over its stored list, anything else is ignored.
 *
 * **A list a newer build wrote is left alone.** The store refuses to replace
 * it (`personal-store.ts`); this build then shows an empty list and keeps
 * what the person adds for the session only.
 *
 * The list functions are pure and return the same array when nothing
 * changed; `createFavourites` holds one list for the open vault and is what
 * the shell's components read.
 */
import { getContext, hasContext, setContext } from 'svelte'
import type { PersonalStore } from './personal-store.js'

export type FavouriteKind = 'note' | 'folder'

/**
 * One favourite. A `note` is anything that opens in a tab: a markdown note,
 * a collection (`.base`), any other text file.
 */
export interface Favourite {
  readonly path: string
  readonly kind: FavouriteKind
}

/** The name the list is kept under in the vault's `PersonalStore`. */
export const FAVOURITES_NAME = 'favourites'

// ---- the list, pure ----

/**
 * What a stored value holds, as a clean list: entries of the right shape, in
 * order, a path once. Anything else — another build's shape, a hand edit —
 * is skipped, never thrown on.
 */
export function normalizeFavourites(raw: unknown): Favourite[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Favourite[] = []
  for (const entry of raw as unknown[]) {
    if (!entry || typeof entry !== 'object') continue
    const { path, kind } = entry as { path?: unknown; kind?: unknown }
    if (typeof path !== 'string' || path === '' || (kind !== 'note' && kind !== 'folder')) continue
    if (seen.has(path)) continue
    seen.add(path)
    out.push({ path, kind })
  }
  return out
}

export function hasFavourite(list: readonly Favourite[], path: string): boolean {
  return list.some((f) => f.path === path)
}

/** Add at the end. The same list back when the path is already there. */
export function addFavourite(list: readonly Favourite[], favourite: Favourite): readonly Favourite[] {
  if (!favourite.path || hasFavourite(list, favourite.path)) return list
  return [...list, { path: favourite.path, kind: favourite.kind }]
}

export function removeFavourite(list: readonly Favourite[], path: string): readonly Favourite[] {
  return hasFavourite(list, path) ? list.filter((f) => f.path !== path) : list
}

/** Move one entry up (`-1`) or down (`1`) by one place; the same list back at either end. */
export function moveFavourite(list: readonly Favourite[], path: string, delta: -1 | 1): readonly Favourite[] {
  const at = list.findIndex((f) => f.path === path)
  const to = at + delta
  if (at === -1 || to < 0 || to >= list.length) return list
  const next = [...list]
  next[at] = list[to]!
  next[to] = list[at]!
  return next
}

/** `path` after `from` became `to`: `from` itself, or anything inside it; else null. */
function moved(path: string, from: string, to: string): string | null {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : null
}

/**
 * Follow renames and moves, in order: an entry at `from`, or anywhere inside
 * it, goes to the matching place under `to` and keeps its position in the
 * list. Should two entries end on one path, the earlier one stays. The same
 * list back when nothing it holds moved.
 */
export function renameFavourites(
  list: readonly Favourite[],
  moves: readonly { from: string; to: string }[]
): readonly Favourite[] {
  let changed = false
  let next: readonly Favourite[] = list
  for (const { from, to } of moves) {
    if (!from || !to || from === to) continue
    next = next.map((f) => {
      const path = moved(f.path, from, to)
      if (path === null) return f
      changed = true
      return { path, kind: f.kind }
    })
  }
  if (!changed) return list
  const seen = new Set<string>()
  return next.filter((f) => !seen.has(f.path) && seen.add(f.path))
}

function sameList(a: readonly Favourite[], b: readonly Favourite[]): boolean {
  return a.length === b.length && a.every((f, i) => f.path === b[i]!.path && f.kind === b[i]!.kind)
}

// ---- which favourites have a target right now ----

export interface PresentPaths {
  readonly notes: ReadonlySet<string>
  readonly folders: ReadonlySet<string>
}

/**
 * The files and the folders in a file list — folders named by a row of their
 * own, or implied by a path under them (as the tree derives them).
 */
export function presentPaths(rows: readonly { path: string; kind: string }[]): PresentPaths {
  const notes = new Set<string>()
  const folders = new Set<string>()
  for (const row of rows) {
    if (row.kind === 'dir' || row.kind === 'mount') folders.add(row.path)
    else notes.add(row.path)
    for (let i = row.path.indexOf('/'); i !== -1; i = row.path.indexOf('/', i + 1)) folders.add(row.path.slice(0, i))
  }
  return { notes, folders }
}

/**
 * True when the favourite's target is not in the list at hand. A reason to
 * SAY so on its row, never to drop it: the list may still be filling.
 */
export function isMissing(favourite: Favourite, present: PresentPaths): boolean {
  return !(favourite.kind === 'folder' ? present.folders : present.notes).has(favourite.path)
}

// ---- the open vault's list ----

export interface FavouritesHost {
  /** The store of one vault's personal values (`personal-store.ts`). */
  storeFor(vaultKey: string): PersonalStore
}

export interface Favourites {
  /** The open vault's favourites, in the person's order. Reactive. */
  readonly items: readonly Favourite[]
  /** Point at a vault's list (null: no vault — the list empties). */
  attach(vaultKey: string | null): void
  has(path: string): boolean
  add(favourite: Favourite): void
  remove(path: string): void
  /** Add when absent, remove when present. */
  toggle(favourite: Favourite): void
  move(path: string, delta: -1 | 1): void
  /**
   * The host's rename hook: every entry at or under a `from` follows it.
   * `vaultKey` is the vault the moves happened in — applied when it is the
   * attached one, kept for it when it is attached next, ignored otherwise.
   */
  renamed(vaultKey: string, moves: readonly { from: string; to: string }[]): void
}

type Change = (list: readonly Favourite[]) => readonly Favourite[]

export function createFavourites(host: FavouritesHost): Favourites {
  let items = $state.raw<readonly Favourite[]>([])
  let store: PersonalStore | null = null
  /** The vault `items` belongs to, or null. */
  let attached: string | null = null
  /** Renames a vault reported before it was attached (it was still booting). */
  let queued: { vaultKey: string; moves: { from: string; to: string }[] } | null = null
  /**
   * The last value the store announced before it answered the first read.
   * It is newer than whatever that read, already on its way, comes back with.
   */
  let heard: { raw: unknown } | null = null
  let unsubscribe: (() => void) | null = null
  /** Bumped on every attach: an answer for a vault since left is dropped. */
  let generation = 0
  /** False until the store answered for this vault. */
  let loaded = false
  /**
   * Changes made before the store answered. The read is asynchronous by
   * contract (a synced backing takes time), so a change in that window is
   * shown at once and replayed over what the store held — never written over it.
   */
  let early: Change[] = []

  function save(): void {
    void store?.set(FAVOURITES_NAME, items.map((f) => ({ path: f.path, kind: f.kind }))).catch(() => {
      /* the list stays in memory; a backing that refused (a newer build's list) is not this module's to retry */
    })
  }

  function change(fn: Change): void {
    // Kept for the replay even when it changes nothing HERE: before the store
    // answered, the list on screen is not the stored one — a rename or a
    // remove that finds nothing now may find its entry then.
    if (store && !loaded) early.push(fn)
    const next = fn(items)
    if (next === items) return
    items = next
    if (store && loaded) save()
  }

  function landed(raw: unknown): void {
    const replay = early
    early = []
    loaded = true
    const stored = normalizeFavourites(heard ? heard.raw : raw)
    heard = null
    items = replay.reduce<readonly Favourite[]>((list, fn) => fn(list), stored)
    if (!sameList(items, stored)) save()
  }

  return {
    get items() {
      return items
    },
    attach(vaultKey) {
      const mine = ++generation
      unsubscribe?.()
      unsubscribe = null
      store = null
      attached = vaultKey
      items = []
      loaded = false
      early = []
      heard = null
      if (vaultKey === null) return
      // What this vault renamed while it was booting comes first in the replay.
      const before = queued?.vaultKey === vaultKey ? queued.moves : null
      queued = null
      if (before) early.push((list) => renameFavourites(list, before))
      const current = (store = host.storeFor(vaultKey))
      unsubscribe = current.subscribe(FAVOURITES_NAME, (raw) => {
        // The value as it is now — from this list's own save (nothing to do)
        // or from outside.
        if (mine !== generation) return
        if (!loaded) {
          // The first read is still on its way and may answer with an older
          // value than this one: keep it, and prefer it when the read lands.
          heard = { raw }
          return
        }
        const next = normalizeFavourites(raw)
        if (!sameList(next, items)) items = next
      })
      current.get(FAVOURITES_NAME).then(
        (raw) => {
          if (mine === generation) landed(raw)
        },
        () => {
          if (mine === generation) landed(null)
        }
      )
    },
    has: (path) => hasFavourite(items, path),
    add: (favourite) => change((list) => addFavourite(list, favourite)),
    remove: (path) => change((list) => removeFavourite(list, path)),
    // Decided on what the person sees now, so a replay over the stored list
    // (`early`) can never turn an add into a remove.
    toggle: (favourite) =>
      hasFavourite(items, favourite.path)
        ? change((list) => removeFavourite(list, favourite.path))
        : change((list) => addFavourite(list, favourite)),
    move: (path, delta) => change((list) => moveFavourite(list, path, delta)),
    renamed(vaultKey, moves) {
      if (moves.length === 0) return
      if (vaultKey === attached) change((list) => renameFavourites(list, moves))
      else queued = { vaultKey, moves: [...(queued?.vaultKey === vaultKey ? queued.moves : []), ...moves] }
    },
  }
}

// ---- the shell's favourites, for a component that is handed no prop ----

const FAVOURITES = Symbol('favourites')

/** Provide the shell's favourites to every component below (App.svelte, at init). */
export function setFavouritesContext(favourites: Favourites): void {
  setContext(FAVOURITES, favourites)
}

/** The shell's favourites, or null when no shell provided them. Call during component init. */
export function getFavouritesContext(): Favourites | null {
  return hasContext(FAVOURITES) ? getContext<Favourites>(FAVOURITES) : null
}

/** `render(Component, { props, context: favouritesContext(favourites) })` — a test's favourites. */
export function favouritesContext(favourites: Favourites): Map<symbol, Favourites> {
  return new Map([[FAVOURITES, favourites]])
}
