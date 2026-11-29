import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dropStorage, seedStored as seed, useMemStorage } from './storage.fixture.js'
import {
  defaultFolds,
  foldAll,
  isFolded,
  loadFolds,
  pruneFolds,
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

describe('pruning', () => {
  it('drops folders the vault no longer holds and keeps the rest', () => {
    let state = unfoldTo(defaultFolds(), 'notes/deep/er')
    state = unfoldTo(state, 'gone/inside')
    state = setFolded(state, 'work', true)
    state = setFolded(state, 'gone', true)

    const pruned = pruneFolds(state, DIRS)
    expect([...pruned.open].sort()).toEqual(['notes/deep', 'notes/deep/er'])
    expect([...pruned.folded]).toEqual(['work'])
  })

  it('answers the same state when every folder still exists', () => {
    const state = setFolded(unfoldTo(defaultFolds(), 'notes/deep'), 'work', true)
    expect(pruneFolds(state, DIRS)).toBe(state)
  })
})

describe('the device-local fold store', () => {
  it('starts at the default and says so', () => {
    expect(loadFolds('room-a')).toEqual(defaultFolds())
  })

  it('round-trips a vault’s folds under its own versioned key', () => {
    const state = revealNote(setFolded(defaultFolds(), 'work', true), 'notes/deep/plan.md')
    saveFolds('room-a', state, DIRS)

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
    saveFolds('room-a', setFolded(defaultFolds(), 'notes', true), null)
    expect(isFolded(loadFolds('room-b'), 'notes')).toBe(false)
    expect(isFolded(loadFolds('room-a'), 'notes')).toBe(true)
  })

  it('prunes on write when the folders are known, and not while they are not', () => {
    const state = setFolded(unfoldTo(defaultFolds(), 'gone/inside'), 'gone', true)

    // A vault still booting: no folder list to prune against.
    saveFolds('room-a', state, null)
    expect(JSON.parse(store.getItem(KEY)!)).toMatchObject({ open: ['gone/inside'], folded: ['gone'] })

    saveFolds('room-a', state, DIRS)
    expect(JSON.parse(store.getItem(KEY)!)).toMatchObject({ open: [], folded: [] })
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
    saveFolds('room-a', setFolded(defaultFolds(), 'notes', true), DIRS)
    expect(loadFolds('room-a')).toEqual(defaultFolds())
  })
})
