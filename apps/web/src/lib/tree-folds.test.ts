import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dropStorage, seedStored as seed, useMemStorage } from './storage.fixture.js'
import {
  defaultFolds,
  foldAll,
  isFolded,
  loadFolds,
  followStoredRenames,
  renameFolds,
  renameStoredFolds,
  revealNote,
  saveFolds,
  setFolded,
  toggleFold,
  unfoldTo,
} from './tree-folds.js'

let store = useMemStorage()

beforeEach(() => {
  store = useMemStorage()
})
afterEach(dropStorage)

const KEY = 'editor:tree-folds:room-a'
const DIRS = ['notes', 'notes/deep', 'notes/deep/er', 'work', 'work/2026']

describe('the default for a vault with nothing stored', () => {
  it('unfolds the top level and folds everything below it', () => {
    const state = defaultFolds()
    expect(isFolded(state, 'notes')).toBe(false)
    expect(isFolded(state, 'work')).toBe(false)
    expect(isFolded(state, 'notes/deep')).toBe(true)
    expect(isFolded(state, 'notes/deep/er')).toBe(true)
  })
})

describe('folding and unfolding', () => {
  it('toggles one folder and leaves every other as it was', () => {
    const folded = toggleFold(defaultFolds(), 'notes')
    expect(isFolded(folded, 'notes')).toBe(true)
    expect(isFolded(folded, 'work')).toBe(false)

    const deep = toggleFold(folded, 'work/2026')
    expect(isFolded(deep, 'work/2026')).toBe(false)
    expect(isFolded(deep, 'notes')).toBe(true)
    expect(isFolded(toggleFold(deep, 'work/2026'), 'work/2026')).toBe(true)
  })

  it('answers the same state when nothing changes', () => {
    const state = defaultFolds()
    expect(setFolded(state, 'notes', false)).toBe(state)
    expect(setFolded(state, 'notes/deep', true)).toBe(state)
    expect(unfoldTo(state, '')).toBe(state)
  })

  it('unfolds a folder with every folder on the way to it', () => {
    const state = unfoldTo(setFolded(defaultFolds(), 'notes', true), 'notes/deep/er')
    expect(['notes', 'notes/deep', 'notes/deep/er'].map((d) => isFolded(state, d))).toEqual([false, false, false])
  })

  it('folds everything at once', () => {
    const state = foldAll(unfoldTo(defaultFolds(), 'notes/deep'), DIRS)
    expect(DIRS.map((d) => isFolded(state, d))).toEqual([true, true, true, true, true])
  })

  it('collapsing all keeps a top-level folder folded whose rows are not listed yet', () => {
    // `shared` was folded by the person; its mount has not attached, so it is not in the list.
    const state = foldAll(setFolded(defaultFolds(), 'shared', true), DIRS)
    expect(isFolded(state, 'shared')).toBe(true)
  })
})

describe('revealing the open note', () => {
  it('unfolds only the ancestors of that note', () => {
    // The person folded `work`, and `notes/deep` is folded by default.
    const before = setFolded(defaultFolds(), 'work', true)
    const state = revealNote(before, 'notes/deep/plan.md')
    expect(isFolded(state, 'notes')).toBe(false)
    expect(isFolded(state, 'notes/deep')).toBe(false)
    // Not the folder they folded elsewhere, and not a sibling below the path.
    expect(isFolded(state, 'work')).toBe(true)
    expect(isFolded(state, 'notes/deep/er')).toBe(true)
    expect(state.revealed).toBe('notes/deep/plan.md')
  })

  it('remembers a note at the vault root without unfolding anything', () => {
    const before = setFolded(defaultFolds(), 'notes', true)
    const state = revealNote(before, 'todo.md')
    expect(isFolded(state, 'notes')).toBe(true)
    expect(state.revealed).toBe('todo.md')
  })
})

describe('following a rename or a move', () => {
  it('carries a folder’s folds, and those of everything inside it, to its new name', () => {
    let state = unfoldTo(defaultFolds(), 'notes/deep/er')
    state = setFolded(state, 'notes', true)
    state = revealNote(state, 'work/2026/q1.md')

    const next = renameFolds(state, 'notes', 'journal')
    expect(isFolded(next, 'journal')).toBe(true)
    expect(isFolded(next, 'journal/deep')).toBe(false)
    expect(isFolded(next, 'journal/deep/er')).toBe(false)
    // Nothing is left under the old name, and nothing else moved.
    expect([...next.open, ...next.folded].filter((d) => d === 'notes' || d.startsWith('notes/'))).toEqual([])
    expect(isFolded(next, 'work/2026')).toBe(false)
    expect(next.revealed).toBe('work/2026/q1.md')
  })

  it('keeps what the person saw when a folder changes depth', () => {
    // Unfolded two levels down, moved to the top: still unfolded.
    const up = renameFolds(unfoldTo(defaultFolds(), 'notes/deep'), 'notes/deep', 'deep')
    expect(isFolded(up, 'deep')).toBe(false)
    expect(up.open.has('notes/deep')).toBe(false)

    // Folded at the top, moved into a folder: still folded, and its unfolded child still unfolded.
    let state = setFolded(defaultFolds(), 'work', true)
    state = unfoldTo(state, 'work/2026')
    state = setFolded(state, 'work', true)
    const down = renameFolds(state, 'work', 'notes/work')
    expect(isFolded(down, 'notes/work')).toBe(true)
    expect(isFolded(down, 'notes/work/2026')).toBe(false)
    expect(down.folded.has('work')).toBe(false)
  })

  it('follows the revealed note, renamed itself or inside a renamed folder', () => {
    const state = revealNote(defaultFolds(), 'notes/deep/plan.md')
    expect(renameFolds(state, 'notes/deep/plan.md', 'notes/deep/Plan B.md').revealed).toBe('notes/deep/Plan B.md')
    expect(renameFolds(state, 'notes', 'journal').revealed).toBe('journal/deep/plan.md')
  })

  it('answers the same state when nothing it holds moved', () => {
    const state = revealNote(setFolded(defaultFolds(), 'work', true), 'notes/deep/plan.md')
    expect(renameFolds(state, 'todo.md', 'done.md')).toBe(state)
    // A sibling whose name merely starts the same way is not inside it.
    expect(renameFolds(state, 'wor', 'x')).toBe(state)
    expect(renameFolds(state, 'work', 'work')).toBe(state)
  })

  it('follows renames in the stored folds, and says whether anything changed', () => {
    saveFolds('room-a', setFolded(unfoldTo(defaultFolds(), 'notes/deep'), 'work', true))

    expect(renameStoredFolds('room-a', [{ from: 'todo.md', to: 'done.md' }])).toBe(false)
    // A folder rename as the vault reports it: the folder and everything in it, one move each.
    expect(
      renameStoredFolds('room-a', [
        { from: 'notes', to: 'journal' },
        { from: 'notes/deep', to: 'journal/deep' },
        { from: 'notes/deep/plan.md', to: 'journal/deep/plan.md' },
      ])
    ).toBe(true)
    const back = loadFolds('room-a')
    expect([...back.open]).toEqual(['journal/deep'])
    expect([...back.folded]).toEqual(['work'])
  })
})

describe('the rename hook, by the vault the moves happened in', () => {
  const unfolded = (): ReturnType<typeof defaultFolds> => unfoldTo(defaultFolds(), 'notes/deep')

  it('follows a rename in the open vault and tells its tree to read again', () => {
    saveFolds('room-a', unfolded())

    expect(followStoredRenames('room-a', [{ from: 'notes', to: 'journal' }], 'room-a')).toBe(true)
    expect([...loadFolds('room-a').open]).toEqual(['journal/deep'])
  })

  it('a vault still booting keeps its own renames, and the open vault’s folds are not touched', () => {
    // Both vaults happen to have a `notes/deep` unfolded.
    saveFolds('room-a', unfolded())
    saveFolds('room-b', unfolded())

    // room-b reports a boot-time rename while room-a is still the one on screen.
    expect(followStoredRenames('room-b', [{ from: 'notes', to: 'journal' }], 'room-a')).toBe(false)

    expect([...loadFolds('room-a').open]).toEqual(['notes/deep'])
    expect([...loadFolds('room-b').open]).toEqual(['journal/deep'])
  })

  it('a first boot, with no vault open yet, still follows', () => {
    saveFolds('room-b', unfolded())

    expect(followStoredRenames('room-b', [{ from: 'notes', to: 'journal' }], null)).toBe(false)
    expect([...loadFolds('room-b').open]).toEqual(['journal/deep'])
  })
})

describe('the device-local fold store', () => {
  it('starts at the default and says so', () => {
    expect(loadFolds('room-a')).toEqual(defaultFolds())
  })

  it('round-trips a vault’s folds under its own versioned key', () => {
    const state = revealNote(setFolded(defaultFolds(), 'work', true), 'notes/deep/plan.md')
    saveFolds('room-a', state)

    expect(store.keys()).toEqual([KEY])
    expect(JSON.parse(store.getItem(KEY)!)).toEqual({
      version: 1,
      open: ['notes/deep'],
      folded: ['work'],
      revealed: 'notes/deep/plan.md',
    })
    const back = loadFolds('room-a')
    expect([...back.open]).toEqual(['notes/deep'])
    expect([...back.folded]).toEqual(['work'])
    expect(back.revealed).toBe('notes/deep/plan.md')
  })

  it('keeps one vault’s folds apart from another’s', () => {
    saveFolds('room-a', setFolded(defaultFolds(), 'notes', true))
    expect(isFolded(loadFolds('room-b'), 'notes')).toBe(false)
    expect(isFolded(loadFolds('room-a'), 'notes')).toBe(true)
  })

  it('writes what it is given: a folder it has never seen listed is not dropped', () => {
    const state = setFolded(unfoldTo(defaultFolds(), 'shared/inside'), 'shared', true)
    saveFolds('room-a', state)
    expect(JSON.parse(store.getItem(KEY)!)).toMatchObject({ open: ['shared/inside'], folded: ['shared'] })
  })

  it.each([
    ['not JSON', '{nope'],
    ['another version', JSON.stringify({ version: 2, open: ['notes/deep'], folded: ['work'], revealed: null })],
    ['not an object', JSON.stringify('folds')],
    ['null', 'null'],
  ])('reads %s as the default', (_what, raw) => {
    store.setItem(KEY, raw)
    expect(loadFolds('room-a')).toEqual(defaultFolds())
  })

  it('keeps what is usable in a damaged record', () => {
    seed(KEY, {
      version: 1,
      // Wrong types, an empty path, and entries at the depth the other set owns.
      open: ['notes/deep', 7, null, '', 'work'],
      folded: 'work',
      revealed: 42,
    })
    const state = loadFolds('room-a')
    expect([...state.open]).toEqual(['notes/deep'])
    expect([...state.folded]).toEqual([])
    expect(state.revealed).toBeNull()
  })

  it('does nothing without storage', () => {
    dropStorage()
    saveFolds('room-a', setFolded(defaultFolds(), 'notes', true))
    expect(loadFolds('room-a')).toEqual(defaultFolds())
    expect(renameStoredFolds('room-a', [{ from: 'notes', to: 'journal' }])).toBe(false)
  })
})
