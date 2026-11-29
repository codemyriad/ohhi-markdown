/**
 * Folder usage (`navigation-shaping` N5, D8): opens per top-level folder over
 * a 14-day window, on a clock the test holds. What has to be right is the
 * window (a day leaves, and leaves storage), the order the shelf reads, and
 * that a store this module did not write is read as nothing.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dropStorage, seedStored as seed, useMemStorage } from './storage.fixture.js'
import {
  SHELF_GAP_PX,
  SHELF_TILE_PX,
  USAGE_WINDOW_DAYS,
  dayOf,
  emptyUsage,
  loadUsage,
  mostUsedFirst,
  pruneUsage,
  recordOpen,
  recordStoredOpen,
  renameStoredUsage,
  renameUsage,
  saveUsage,
  tilesThatFit,
  topFolder,
  usageCounts,
} from './folder-usage.js'

let store = useMemStorage()

beforeEach(() => {
  store = useMemStorage()
})
afterEach(dropStorage)

const DAY = 24 * 60 * 60 * 1000
/** Noon on some day, so adding whole days never straddles a boundary. */
const T0 = 20_000 * DAY + DAY / 2
const KEY = 'editor:folder-usage:room-a'
const FOLDERS = [{ path: 'Archive' }, { path: 'Projects' }, { path: 'Reading' }]

const opened = (paths: string[], now = T0) => paths.reduce((usage, path) => recordOpen(usage, path, now), emptyUsage())

describe('which folder an open counts for', () => {
  it('is the top-level folder, however deep the note is', () => {
    expect(topFolder('Projects/plan.md')).toBe('Projects')
    expect(topFolder('Projects/2026/q1/plan.md')).toBe('Projects')
  })

  it('is none for a note at the top of the vault', () => {
    expect(topFolder('inbox.md')).toBeNull()
    expect(recordOpen(emptyUsage(), 'inbox.md', T0)).toEqual(emptyUsage())
  })
})

describe('counting opens', () => {
  it('adds one per open, per folder, in the day’s bucket', () => {
    const usage = opened(['Projects/a.md', 'Projects/b.md', 'Reading/c.md'])
    expect(usage.days[dayOf(T0)]).toEqual({ Projects: 2, Reading: 1 })
    expect(usageCounts(usage, T0)).toEqual(new Map([['Projects', 2], ['Reading', 1]]))
  })

  it('sums the days inside the window', () => {
    let usage = recordOpen(emptyUsage(), 'Projects/a.md', T0)
    usage = recordOpen(usage, 'Projects/a.md', T0 + 3 * DAY)
    expect(Object.keys(usage.days)).toHaveLength(2)
    expect(usageCounts(usage, T0 + 3 * DAY).get('Projects')).toBe(2)
  })

  it('never changes the usage it was given', () => {
    const before = opened(['Projects/a.md'])
    const snapshot = JSON.stringify(before)
    recordOpen(before, 'Projects/b.md', T0)
    expect(JSON.stringify(before)).toBe(snapshot)
  })
})

describe('the 14-day window', () => {
  it('counts an open on its last day and not the day after', () => {
    const usage = opened(['Projects/a.md'])
    const lastDay = T0 + (USAGE_WINDOW_DAYS - 1) * DAY
    expect(usageCounts(usage, lastDay).get('Projects')).toBe(1)
    expect(usageCounts(usage, lastDay + DAY).size).toBe(0)
  })

  it('drops a day that left the window when the next open is recorded', () => {
    const old = opened(['Projects/a.md'])
    const later = T0 + USAGE_WINDOW_DAYS * DAY
    const next = recordOpen(old, 'Reading/b.md', later)
    expect(Object.keys(next.days)).toEqual([String(dayOf(later))])
  })

  it('holds at most one bucket per day of the window, however long it runs', () => {
    let usage = emptyUsage()
    for (let d = 0; d < 60; d++) usage = recordOpen(usage, 'Projects/a.md', T0 + d * DAY)
    expect(Object.keys(usage.days)).toHaveLength(USAGE_WINDOW_DAYS)
  })

  it('ignores a bucket from the future (a clock that was set back)', () => {
    const usage = opened(['Projects/a.md'], T0 + 5 * DAY)
    expect(usageCounts(usage, T0).size).toBe(0)
  })

  it('pruning hands the same object back when nothing left', () => {
    const usage = opened(['Projects/a.md'])
    expect(pruneUsage(usage, T0 + DAY)).toBe(usage)
  })
})

describe('the shelf’s order', () => {
  it('is the tree’s own with no data', () => {
    expect(mostUsedFirst(FOLDERS, emptyUsage(), T0)).toEqual(FOLDERS)
  })

  it('puts the most used first and leaves the unused in the tree’s order', () => {
    const usage = opened(['Reading/a.md', 'Reading/b.md', 'Projects/c.md'])
    expect(mostUsedFirst(FOLDERS, usage, T0).map((f) => f.path)).toEqual(['Reading', 'Projects', 'Archive'])
  })

  it('keeps the tree’s order between folders used equally', () => {
    const usage = opened(['Reading/a.md', 'Archive/b.md'])
    expect(mostUsedFirst(FOLDERS, usage, T0).map((f) => f.path)).toEqual(['Archive', 'Reading', 'Projects'])
  })

  it('falls back to the tree’s order once every open has aged out', () => {
    const usage = opened(['Reading/a.md'])
    expect(mostUsedFirst(FOLDERS, usage, T0 + 30 * DAY)).toEqual(FOLDERS)
  })

  it('ignores a counted folder that is no longer in the vault', () => {
    const usage = opened(['Gone/a.md', 'Gone/b.md', 'Reading/c.md'])
    expect(mostUsedFirst(FOLDERS, usage, T0).map((f) => f.path)).toEqual(['Reading', 'Archive', 'Projects'])
  })
})

describe('following a rename', () => {
  it('carries a top-level folder’s counts to its new name', () => {
    const usage = renameUsage(opened(['Projects/a.md', 'Projects/b.md']), 'Projects', 'Work')
    expect(usageCounts(usage, T0)).toEqual(new Map([['Work', 2]]))
  })

  it('adds them to the folder it was moved into', () => {
    const usage = renameUsage(opened(['Projects/a.md', 'Archive/b.md']), 'Projects', 'Archive/Projects')
    expect(usageCounts(usage, T0)).toEqual(new Map([['Archive', 2]]))
  })

  it('leaves the counts alone for a note or a deeper folder', () => {
    const usage = opened(['Projects/a.md'])
    expect(renameUsage(usage, 'Projects/a.md', 'Reading/a.md')).toBe(usage)
    expect(renameUsage(usage, 'Projects/2026', 'Projects/2027')).toBe(usage)
    expect(renameUsage(usage, 'Reading', 'Read')).toBe(usage)
  })
})

describe('how many tiles a row holds', () => {
  it('counts whole tiles, the gap between them included', () => {
    expect(tilesThatFit(SHELF_TILE_PX)).toBe(1)
    expect(tilesThatFit(2 * SHELF_TILE_PX + SHELF_GAP_PX - 1)).toBe(1)
    expect(tilesThatFit(2 * SHELF_TILE_PX + SHELF_GAP_PX)).toBe(2)
    expect(tilesThatFit(5 * SHELF_TILE_PX + 4 * SHELF_GAP_PX + 40)).toBe(5)
  })

  it('is one in a row narrower than a tile, and none before the row is measured', () => {
    expect(tilesThatFit(40)).toBe(1)
    expect(tilesThatFit(0)).toBe(0)
  })
})

describe('storage', () => {
  it('round-trips under the vault’s own key', () => {
    const usage = opened(['Projects/a.md', 'Reading/b.md'])
    saveUsage('room-a', usage)
    expect(store.getItem(KEY)).not.toBeNull()
    expect(loadUsage('room-a', T0)).toEqual(usage)
    expect(loadUsage('room-b', T0)).toEqual(emptyUsage())
  })

  it('records an open in the stored usage, and nothing for a note at the top', () => {
    recordStoredOpen('room-a', 'inbox.md', T0)
    expect(store.getItem(KEY)).toBeNull()
    recordStoredOpen('room-a', 'Projects/a.md', T0)
    recordStoredOpen('room-a', 'Projects/b.md', T0)
    expect(usageCounts(loadUsage('room-a', T0), T0).get('Projects')).toBe(2)
  })

  it('writes the window only: a day that left it is gone from storage', () => {
    recordStoredOpen('room-a', 'Projects/a.md', T0)
    const later = T0 + USAGE_WINDOW_DAYS * DAY
    recordStoredOpen('room-a', 'Reading/b.md', later)
    const stored = JSON.parse(store.getItem(KEY)!) as { days: Record<string, unknown> }
    expect(Object.keys(stored.days)).toEqual([String(dayOf(later))])
  })

  it('reads another version, or another shape, as nothing', () => {
    seed(KEY, { version: 99, days: { [dayOf(T0)]: { Projects: 3 } } })
    expect(loadUsage('room-a', T0)).toEqual(emptyUsage())
    seed(KEY, ['Projects'])
    expect(loadUsage('room-a', T0)).toEqual(emptyUsage())
    seed(KEY, { version: 1, days: 'many' })
    expect(loadUsage('room-a', T0)).toEqual(emptyUsage())
  })

  it('keeps only whole positive counts for top-level folder names', () => {
    seed(KEY, {
      version: 1,
      days: {
        [dayOf(T0)]: { Projects: 2, 'Projects/deep': 4, Reading: -1, Archive: 1.5, '': 3, Notes: '7' },
        nonsense: { Projects: 9 },
      },
    })
    expect(loadUsage('room-a', T0)).toEqual({ days: { [dayOf(T0)]: { Projects: 2 } } })
  })

  it('follows a rename in the stored usage', () => {
    recordStoredOpen('room-a', 'Projects/a.md', T0)
    renameStoredUsage('room-a', [{ from: 'Projects', to: 'Work' }], T0)
    expect(usageCounts(loadUsage('room-a', T0), T0)).toEqual(new Map([['Work', 1]]))
  })
})
