import { describe, expect, it } from 'vitest'
import {
  addFavourite,
  createFavourites,
  FAVOURITES_NAME,
  hasFavourite,
  isMissing,
  moveFavourite,
  normalizeFavourites,
  presentPaths,
  removeFavourite,
  renameFavourites,
  type Favourite,
} from './favourites.svelte.js'
import { devicePersonalStore, personalKey, type PersonalStore } from './personal-store.js'
import { MemStorage } from './storage.fixture.js'

const note = (path: string): Favourite => ({ path, kind: 'note' })
const folder = (path: string): Favourite => ({ path, kind: 'folder' })

const LIST: readonly Favourite[] = [note('Reading.md'), folder('Projects'), note('Projects/Plan.md')]

describe('the list', () => {
  it('adds at the end, and a path only once', () => {
    const added = addFavourite(LIST, note('Inbox.md'))
    expect(added.map((f) => f.path)).toEqual(['Reading.md', 'Projects', 'Projects/Plan.md', 'Inbox.md'])
    expect(addFavourite(added, note('Inbox.md'))).toBe(added)
    expect(addFavourite(LIST, note(''))).toBe(LIST)
  })

  it('removes by path; the same list back when it was not there', () => {
    expect(removeFavourite(LIST, 'Projects').map((f) => f.path)).toEqual(['Reading.md', 'Projects/Plan.md'])
    expect(removeFavourite(LIST, 'Nowhere.md')).toBe(LIST)
    expect(hasFavourite(LIST, 'Projects')).toBe(true)
    expect(hasFavourite(LIST, 'projects')).toBe(false)
  })

  it('moves one place up or down, and stops at either end', () => {
    expect(moveFavourite(LIST, 'Projects', -1).map((f) => f.path)).toEqual(['Projects', 'Reading.md', 'Projects/Plan.md'])
    expect(moveFavourite(LIST, 'Projects', 1).map((f) => f.path)).toEqual(['Reading.md', 'Projects/Plan.md', 'Projects'])
    expect(moveFavourite(LIST, 'Reading.md', -1)).toBe(LIST)
    expect(moveFavourite(LIST, 'Projects/Plan.md', 1)).toBe(LIST)
    expect(moveFavourite(LIST, 'Nowhere.md', 1)).toBe(LIST)
  })

  it('reads a stored value tolerantly: wrong shapes skipped, a path once, order kept', () => {
    expect(normalizeFavourites(null)).toEqual([])
    expect(normalizeFavourites({ items: [] })).toEqual([])
    expect(
      normalizeFavourites([
        note('Reading.md'),
        'Reading.md',
        null,
        { path: 'Projects', kind: 'dir' },
        { path: '', kind: 'note' },
        { path: 7, kind: 'note' },
        folder('Projects'),
        folder('Reading.md'),
        { path: 'Inbox.md', kind: 'note', colour: 'red' },
      ])
    ).toEqual([note('Reading.md'), folder('Projects'), note('Inbox.md')])
  })
})

describe('following a rename or a move', () => {
  it('carries a renamed note, in place', () => {
    const next = renameFavourites(LIST, [{ from: 'Reading.md', to: 'Reading list.md' }])
    expect(next).toEqual([note('Reading list.md'), folder('Projects'), note('Projects/Plan.md')])
  })

  it('carries a renamed folder and every favourite inside it', () => {
    const next = renameFavourites(LIST, [{ from: 'Projects', to: 'Archive/Projects' }])
    expect(next).toEqual([note('Reading.md'), folder('Archive/Projects'), note('Archive/Projects/Plan.md')])
  })

  it('matches whole path segments only', () => {
    const list = [folder('Projects'), note('Projects-old/Plan.md'), note('Projects.md')]
    expect(renameFavourites(list, [{ from: 'Projects', to: 'Work' }])).toEqual([
      folder('Work'),
      note('Projects-old/Plan.md'),
      note('Projects.md'),
    ])
  })

  it('applies several moves in order', () => {
    const next = renameFavourites(LIST, [
      { from: 'Projects', to: 'Work' },
      { from: 'Work/Plan.md', to: 'Work/Roadmap.md' },
    ])
    expect(next).toEqual([note('Reading.md'), folder('Work'), note('Work/Roadmap.md')])
  })

  it('keeps the earlier entry when two end on one path', () => {
    const list = [note('A.md'), note('B.md')]
    expect(renameFavourites(list, [{ from: 'B.md', to: 'A.md' }])).toEqual([note('A.md')])
  })

  it('gives the same list back when nothing it holds moved', () => {
    expect(renameFavourites(LIST, [{ from: 'Elsewhere', to: 'Other' }])).toBe(LIST)
    expect(renameFavourites(LIST, [{ from: 'Reading.md', to: 'Reading.md' }])).toBe(LIST)
    expect(renameFavourites(LIST, [])).toBe(LIST)
  })
})

describe('a favourite whose target is not in the file list', () => {
  const rows = [
    { path: 'Reading.md', kind: 'text' },
    { path: 'Projects/2026/Plan.md', kind: 'text' },
    { path: 'Empty', kind: 'dir' },
    { path: 'Shared', kind: 'mount' },
    { path: 'Views.base', kind: 'text' },
  ]
  const present = presentPaths(rows)

  it('knows the files, and the folders named by a row or implied by a path', () => {
    expect([...present.notes].sort()).toEqual(['Projects/2026/Plan.md', 'Reading.md', 'Views.base'])
    expect([...present.folders].sort()).toEqual(['Empty', 'Projects', 'Projects/2026', 'Shared'])
  })

  it('is missing by kind: a folder is not a note of the same path', () => {
    expect(isMissing(note('Reading.md'), present)).toBe(false)
    expect(isMissing(note('Views.base'), present)).toBe(false)
    expect(isMissing(folder('Projects/2026'), present)).toBe(false)
    expect(isMissing(folder('Shared'), present)).toBe(false)
    expect(isMissing(note('Gone.md'), present)).toBe(true)
    expect(isMissing(folder('Reading.md'), present)).toBe(true)
    expect(isMissing(note('Projects'), present)).toBe(true)
  })
})

// ---- the state over a store ----

/** A store whose reads wait until the test lets them go — a backing slower than local storage. */
function slowStore(
  initial: unknown
): PersonalStore & { release(): void; announce(value: unknown): void; writes: unknown[] } {
  let value = initial
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  const listeners = new Set<(value: unknown) => void>()
  const writes: unknown[] = []
  return {
    get: async () => {
      await gate
      return value
    },
    set: async (_name, next) => {
      value = next
      writes.push(next)
      for (const listener of [...listeners]) listener(next)
    },
    subscribe: (_name, listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    release,
    // A change from outside that the read in flight does not carry.
    announce: (next) => {
      for (const listener of [...listeners]) listener(next)
    },
    writes,
  }
}

/** Let the store's answer (a resolved promise and its `then`) land. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

function overStorage(storage = new MemStorage()) {
  const stores = new Map<string, PersonalStore>()
  const favourites = createFavourites({
    storeFor: (vaultKey) => {
      const store = devicePersonalStore(vaultKey, { storage, events: null })
      stores.set(vaultKey, store)
      return store
    },
  })
  return { favourites, storage, stores }
}

const storedIn = (storage: MemStorage, room: string): unknown =>
  (JSON.parse(storage.getItem(personalKey(room, FAVOURITES_NAME)) ?? 'null') as { value?: unknown } | null)?.value ?? null

describe('the open vault’s favourites', () => {
  it('starts empty, and writes every change through the store', async () => {
    const { favourites, storage } = overStorage()
    favourites.attach('room-a')
    await settle()
    expect(favourites.items).toEqual([])

    favourites.add(note('Reading.md'))
    favourites.add(folder('Projects'))
    favourites.move('Projects', -1)

    expect(favourites.items).toEqual([folder('Projects'), note('Reading.md')])
    expect(favourites.has('Projects')).toBe(true)
    expect(storedIn(storage, 'room-a')).toEqual([folder('Projects'), note('Reading.md')])
  })

  it('toggles: absent adds, present removes', async () => {
    const { favourites } = overStorage()
    favourites.attach('room-a')
    await settle()

    favourites.toggle(note('Reading.md'))
    expect(favourites.has('Reading.md')).toBe(true)
    favourites.toggle(note('Reading.md'))
    expect(favourites.has('Reading.md')).toBe(false)
  })

  it('reads the list back for the same vault, and keeps vaults apart', async () => {
    const first = overStorage()
    first.favourites.attach('room-a')
    await settle()
    first.favourites.add(note('Reading.md'))

    // A relaunch: new state over the same storage.
    const second = overStorage(first.storage)
    second.favourites.attach('room-a')
    await settle()
    expect(second.favourites.items).toEqual([note('Reading.md')])

    second.favourites.attach('room-b')
    expect(second.favourites.items).toEqual([])
    await settle()
    expect(second.favourites.items).toEqual([])

    second.favourites.attach(null)
    second.favourites.add(note('Nowhere.md'))
    expect(storedIn(first.storage, 'room-b')).toBeNull()
  })

  it('follows a rename, in storage too', async () => {
    const { favourites, storage } = overStorage()
    favourites.attach('room-a')
    await settle()
    favourites.add(folder('Projects'))
    favourites.add(note('Projects/Plan.md'))

    favourites.renamed('room-a', [{ from: 'Projects', to: 'Work' }])

    expect(favourites.items).toEqual([folder('Work'), note('Work/Plan.md')])
    expect(storedIn(storage, 'room-a')).toEqual([folder('Work'), note('Work/Plan.md')])
  })

  it('keeps a favourite whose target is gone: nothing here prunes', async () => {
    const { favourites, storage } = overStorage()
    favourites.attach('room-a')
    await settle()
    favourites.add(note('Shared/Late.md'))

    // A relaunch while the shared folder has not arrived: the list is read
    // and renames are followed, with no file list in sight.
    const again = overStorage(storage)
    again.favourites.attach('room-a')
    await settle()
    again.favourites.renamed('room-a', [{ from: 'Other.md', to: 'Else.md' }])

    expect(again.favourites.items).toEqual([note('Shared/Late.md')])
    expect(storedIn(storage, 'room-a')).toEqual([note('Shared/Late.md')])
  })

  it('takes a change made from outside — another window on the same vault', async () => {
    const { favourites, stores } = overStorage()
    favourites.attach('room-a')
    await settle()
    favourites.add(note('Reading.md'))

    await stores.get('room-a')!.set(FAVOURITES_NAME, [note('Reading.md'), folder('Projects')])
    expect(favourites.items).toEqual([note('Reading.md'), folder('Projects')])

    // Garbage from outside reads as an empty list, never a throw.
    await stores.get('room-a')!.set(FAVOURITES_NAME, 'nonsense')
    expect(favourites.items).toEqual([])
  })

  it('replays a change made before a slow store answered, over what the store held', async () => {
    const store = slowStore([note('Reading.md'), note('Inbox.md')])
    const favourites = createFavourites({ storeFor: () => store })
    favourites.attach('room-a')

    // Shown at once, written only once the stored list is known.
    favourites.add(folder('Projects'))
    favourites.toggle(note('Reading.md'))
    expect(favourites.items).toEqual([folder('Projects'), note('Reading.md')])
    expect(store.writes).toEqual([])

    store.release()
    await settle()

    // The stored entries survive; the early add lands after them; the early
    // toggle was an ADD when it was made, so it does not remove the stored one.
    expect(favourites.items).toEqual([note('Reading.md'), note('Inbox.md'), folder('Projects')])
    expect(store.writes).toEqual([[note('Reading.md'), note('Inbox.md'), folder('Projects')]])
  })

  it('replays a rename and a remove made while the list was still empty', async () => {
    const store = slowStore([note('Reading.md'), note('Inbox.md'), folder('Projects')])
    const favourites = createFavourites({ storeFor: () => store })
    favourites.attach('room-a')

    // Nothing on screen yet, so neither changes anything here — both still count.
    favourites.renamed('room-a', [{ from: 'Reading.md', to: 'Reading list.md' }])
    favourites.remove('Inbox.md')
    expect(favourites.items).toEqual([])

    store.release()
    await settle()

    expect(favourites.items).toEqual([note('Reading list.md'), folder('Projects')])
    expect(store.writes).toEqual([[note('Reading list.md'), folder('Projects')]])
  })

  it('prefers a value announced before the first read landed over the read’s older answer', async () => {
    const store = slowStore([note('Old.md')])
    const favourites = createFavourites({ storeFor: () => store })
    favourites.attach('room-a')

    // Another window writes while the read is in flight; the read was
    // answered from before that write.
    store.announce([note('Old.md'), note('Newer.md')])
    store.release()
    await settle()

    expect(favourites.items).toEqual([note('Old.md'), note('Newer.md')])
    expect(store.writes).toEqual([])
  })

  it('a rename from a vault still booting is kept for it, and never touches the open vault’s list', async () => {
    const { favourites, storage } = overStorage()
    favourites.attach('room-b')
    await settle()
    favourites.add(note('Projects/Plan.md'))
    favourites.attach('room-a')
    await settle()
    favourites.add(note('Projects/Plan.md'))

    // room-b boots while room-a is open, and reports a move as it reconciles.
    favourites.renamed('room-b', [{ from: 'Projects', to: 'Work' }])
    favourites.renamed('room-b', [{ from: 'Work/Plan.md', to: 'Work/Roadmap.md' }])
    expect(favourites.items).toEqual([note('Projects/Plan.md')])
    expect(storedIn(storage, 'room-a')).toEqual([note('Projects/Plan.md')])

    favourites.attach('room-b')
    await settle()
    expect(favourites.items).toEqual([note('Work/Roadmap.md')])
    expect(storedIn(storage, 'room-b')).toEqual([note('Work/Roadmap.md')])
    expect(storedIn(storage, 'room-a')).toEqual([note('Projects/Plan.md')])
  })

  it('a first boot’s rename, before any vault is attached, is not dropped; another vault’s is', async () => {
    const storage = new MemStorage()
    storage.setItem(
      personalKey('room-a', FAVOURITES_NAME),
      JSON.stringify({ version: 1, value: [note('Reading.md')] })
    )
    const { favourites } = overStorage(storage)

    favourites.renamed('room-a', [{ from: 'Reading.md', to: 'Reading list.md' }])
    favourites.attach('room-a')
    await settle()
    expect(favourites.items).toEqual([note('Reading list.md')])

    // A vault that never becomes the attached one: its moves go nowhere.
    favourites.renamed('room-c', [{ from: 'Reading list.md', to: 'Wrong.md' }])
    expect(favourites.items).toEqual([note('Reading list.md')])
  })

  it('leaves a list a newer build wrote as it is, and keeps this session’s changes in memory', async () => {
    const storage = new MemStorage()
    const newer = JSON.stringify({ version: 2, value: { entries: [] } })
    storage.setItem(personalKey('room-a', FAVOURITES_NAME), newer)
    const { favourites } = overStorage(storage)
    favourites.attach('room-a')
    await settle()

    favourites.add(note('Reading.md'))
    await settle()

    expect(favourites.items).toEqual([note('Reading.md')])
    expect(storage.getItem(personalKey('room-a', FAVOURITES_NAME))).toBe(newer)
  })

  it('drops a slow answer for a vault that has since been left', async () => {
    const slow = slowStore([note('Old.md')])
    const fast = devicePersonalStore('room-b', { storage: new MemStorage(), events: null })
    const favourites = createFavourites({ storeFor: (key) => (key === 'room-a' ? slow : fast) })

    favourites.attach('room-a')
    favourites.attach('room-b')
    await settle()
    favourites.add(note('New.md'))
    slow.release()
    await settle()

    expect(favourites.items).toEqual([note('New.md')])
    expect(slow.writes).toEqual([])
  })
})
