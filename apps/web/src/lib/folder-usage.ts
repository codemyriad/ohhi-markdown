/**
 * How much each top-level folder of a vault is used, on this device
 * (`navigation-shaping` N5, D8): the notes OPENED in it over the last
 * `USAGE_WINDOW_DAYS` days. Home's folder shelf reads it to put the most
 * used folders first.
 *
 * Device-local by nature, like the tree's folds (`tree-folds.ts`): it is
 * where one person has been working on one screen, it is never synced and
 * it is not the person's data (so it does not go through `PersonalStore`).
 * Versioned, tolerant on read, and losing it costs an ordering, never data.
 * One key per vault: `editor:folder-usage:<room>`.
 *
 * **Bounded.** Opens are counted per day (`dayOf`), and a day older than the
 * window is dropped whenever the state is written, so the store holds at
 * most `USAGE_WINDOW_DAYS` days of one small number per top-level folder —
 * never a log of what was opened.
 *
 * **The clock is the caller's.** Every function that needs "now" takes it
 * (golden rule 5); nothing here reads the time or schedules anything.
 *
 * Everything but the storage functions at the bottom is pure over an
 * immutable `FolderUsage`.
 */
import { readJson, writeJson } from './config.js'

const PREFIX = 'editor:folder-usage:'
const VERSION = 1
const DAY_MS = 24 * 60 * 60 * 1000

/** How far back an open still counts (D8). */
export const USAGE_WINDOW_DAYS = 14

/** Per day (`dayOf`), per top-level folder: how many notes were opened in it. */
export interface FolderUsage {
  readonly days: Readonly<Record<number, Readonly<Record<string, number>>>>
}

interface StoredUsage {
  version: number
  days: unknown
}

export function emptyUsage(): FolderUsage {
  return { days: {} }
}

/** The day a moment falls in: whole days since the epoch, so a bucket is one number. */
export function dayOf(now: number): number {
  return Math.floor(now / DAY_MS)
}

/** The top-level folder a path is in, or null for a note at the top of the vault. */
export function topFolder(path: string): string | null {
  const slash = path.indexOf('/')
  return slash <= 0 ? null : path.slice(0, slash)
}

/** Whether a day's bucket still counts at `now`: inside the window, and not in the future. */
const inWindow = (day: number, now: number): boolean => {
  const today = dayOf(now)
  return day <= today && day > today - USAGE_WINDOW_DAYS
}

/** The same usage without the days that left the window. The same object when nothing left. */
export function pruneUsage(usage: FolderUsage, now: number): FolderUsage {
  const kept = Object.entries(usage.days).filter(([day]) => inWindow(Number(day), now))
  if (kept.length === Object.keys(usage.days).length) return usage
  return { days: Object.fromEntries(kept) }
}

/**
 * A note at `path` was opened at `now`: one more for its top-level folder
 * today, and the days that left the window go. A note at the top of the
 * vault is in no folder and counts for none (the usage back, pruned).
 */
export function recordOpen(usage: FolderUsage, path: string, now: number): FolderUsage {
  const pruned = pruneUsage(usage, now)
  const folder = topFolder(path)
  if (folder === null) return pruned
  const day = dayOf(now)
  const today = pruned.days[day] ?? {}
  return { days: { ...pruned.days, [day]: { ...today, [folder]: (today[folder] ?? 0) + 1 } } }
}

/** Opens per top-level folder over the window ending at `now`. */
export function usageCounts(usage: FolderUsage, now: number): Map<string, number> {
  const counts = new Map<string, number>()
  for (const [day, folders] of Object.entries(usage.days)) {
    if (!inWindow(Number(day), now)) continue
    for (const [folder, count] of Object.entries(folders)) counts.set(folder, (counts.get(folder) ?? 0) + count)
  }
  return counts
}

/**
 * `folders` (the tree's order) with the most used first. Stable: folders
 * opened equally often — and every folder never opened — keep the tree's
 * order among themselves, so with no data at all this is the tree's order.
 */
export function mostUsedFirst<T extends { path: string }>(folders: readonly T[], usage: FolderUsage, now: number): T[] {
  const counts = usageCounts(usage, now)
  return folders
    .map((folder, at) => ({ folder, at, count: counts.get(folder.path) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.at - b.at)
    .map((entry) => entry.folder)
}

/**
 * Follow a rename or a move of a top-level folder: its counts go to the
 * top-level folder it is in now (itself renamed, or the folder it was moved
 * into), added to whatever that one already had. Anything else — a note, a
 * deeper folder — changes no top-level count: an open is counted for the
 * folder the note was in when it was opened. The same object when nothing moved.
 */
export function renameUsage(usage: FolderUsage, from: string, to: string): FolderUsage {
  if (!from || from.includes('/')) return usage
  const target = to.includes('/') ? topFolder(to) : to
  if (!target || target === from) return usage
  let changed = false
  const days: Record<number, Record<string, number>> = {}
  for (const [day, folders] of Object.entries(usage.days)) {
    const count = folders[from]
    if (count === undefined) {
      days[Number(day)] = folders
      continue
    }
    changed = true
    const { [from]: _moved, ...rest } = folders
    days[Number(day)] = { ...rest, [target]: (rest[target] ?? 0) + count }
  }
  return changed ? { days } : usage
}

// ---- the shelf's row ----

/** A shelf tile's width and the gap between two, in px — what `tilesThatFit` counts with. */
export const SHELF_TILE_PX = 152
export const SHELF_GAP_PX = 8

/**
 * How many whole tiles one row of `width` px holds: a wide Home draws that
 * many and no more (the rest are behind *Browse all*), so nothing wraps and
 * nothing is cut. At least one; 0 (not measured yet) holds none.
 */
export function tilesThatFit(width: number): number {
  if (!(width > 0)) return 0
  return Math.max(1, Math.floor((width + SHELF_GAP_PX) / (SHELF_TILE_PX + SHELF_GAP_PX)))
}

// ---- storage ----

function keyFor(vaultKey: string): string {
  return PREFIX + vaultKey
}

/** A stored bucket, keeping only what this module writes: a folder name and a positive whole count. */
function bucket(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [folder, count] of Object.entries(raw)) {
    if (folder && !folder.includes('/') && typeof count === 'number' && Number.isInteger(count) && count > 0) {
      out[folder] = count
    }
  }
  return out
}

/**
 * The stored usage for a vault, already without the days that left the
 * window at `now` — or nothing when nothing usable is there (never written,
 * another version, not the shape this module writes).
 */
export function loadUsage(vaultKey: string, now: number): FolderUsage {
  const raw = readJson<StoredUsage>(keyFor(vaultKey))
  if (!raw || typeof raw !== 'object' || raw.version !== VERSION) return emptyUsage()
  if (!raw.days || typeof raw.days !== 'object') return emptyUsage()
  const days: Record<number, Record<string, number>> = {}
  for (const [key, value] of Object.entries(raw.days)) {
    const day = Number(key)
    if (!Number.isInteger(day) || !inWindow(day, now)) continue
    const folders = bucket(value)
    if (Object.keys(folders).length > 0) days[day] = folders
  }
  return { days }
}

export function saveUsage(vaultKey: string, usage: FolderUsage): void {
  writeJson(keyFor(vaultKey), { version: VERSION, days: usage.days } satisfies StoredUsage)
}

/**
 * The host's one call when a note is opened: count it in the vault's stored
 * usage. Nothing is written for a note at the top of the vault.
 */
export function recordStoredOpen(vaultKey: string, path: string, now: number): void {
  if (topFolder(path) === null) return
  saveUsage(vaultKey, recordOpen(loadUsage(vaultKey, now), path, now))
}

/** Follow renames in a vault's stored usage — the host's `onRenamed`. */
export function renameStoredUsage(vaultKey: string, moves: readonly { from: string; to: string }[], now: number): void {
  const before = loadUsage(vaultKey, now)
  let next = before
  for (const { from, to } of moves) next = renameUsage(next, from, to)
  if (next !== before) saveUsage(vaultKey, next)
}
