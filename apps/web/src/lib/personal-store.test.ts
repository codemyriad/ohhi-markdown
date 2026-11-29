import { describe, expect, it, vi } from 'vitest'
import { devicePersonalStore, personalKey, type PersonalStorageEvents } from './personal-store.js'
import { MemStorage } from './storage.fixture.js'

type StorageListener = Parameters<PersonalStorageEvents['addEventListener']>[1]

/** A `window` stand-in: records the `storage` listeners and fires them by hand. */
function fakeEvents(): PersonalStorageEvents & { fire(key: string | null, newValue: string | null): void; count(): number } {
  const listeners = new Set<StorageListener>()
  return {
    addEventListener: (_type, listener) => void listeners.add(listener),
    removeEventListener: (_type, listener) => void listeners.delete(listener),
    fire: (key, newValue) => {
      for (const listener of [...listeners]) listener({ key, newValue })
    },
    count: () => listeners.size,
  }
}

const stored = (value: unknown): string => JSON.stringify({ version: 1, value })

describe('the device-local personal store', () => {
  it('answers null for a name never written', async () => {
    const store = devicePersonalStore('room-a', { storage: new MemStorage(), events: null })
    expect(await store.get('favourites')).toBeNull()
  })

  it('reads back what it wrote, under one key per vault and name', async () => {
    const storage = new MemStorage()
    const store = devicePersonalStore('room-a', { storage, events: null })

    await store.set('favourites', [{ path: 'Reading.md', kind: 'note' }])

    expect(await store.get('favourites')).toEqual([{ path: 'Reading.md', kind: 'note' }])
    expect(storage.keys()).toEqual([personalKey('room-a', 'favourites')])
  })

  it('keeps vaults apart', async () => {
    const storage = new MemStorage()
    await devicePersonalStore('room-a', { storage, events: null }).set('favourites', ['a'])

    expect(await devicePersonalStore('room-b', { storage, events: null }).get('favourites')).toBeNull()
  })

  it('treats garbage, another version and another shape as nothing stored', async () => {
    const storage = new MemStorage()
    const store = devicePersonalStore('room-a', { storage, events: null })
    for (const raw of ['{not json', 'null', '"text"', JSON.stringify({ version: 2, value: ['a'] }), JSON.stringify(['a'])]) {
      storage.setItem(personalKey('room-a', 'favourites'), raw)
      expect(await store.get('favourites')).toBeNull()
    }
  })

  it('never overwrites an entry a newer build wrote: unreadable here, and left exactly as it is', async () => {
    const storage = new MemStorage()
    const store = devicePersonalStore('room-a', { storage, events: null })
    const newer = JSON.stringify({ version: 2, value: { items: ['Reading.md'], order: 'manual' } })
    storage.setItem(personalKey('room-a', 'favourites'), newer)
    const listener = vi.fn()
    store.subscribe('favourites', listener)

    expect(await store.get('favourites')).toBeNull()
    await expect(store.set('favourites', [])).rejects.toThrow(/newer version/)

    expect(storage.getItem(personalKey('room-a', 'favourites'))).toBe(newer)
    expect(listener).not.toHaveBeenCalled()
  })

  it('replaces what holds nothing worth keeping: garbage, no version, an older version', async () => {
    const storage = new MemStorage()
    const store = devicePersonalStore('room-a', { storage, events: null })
    for (const raw of ['{not json', JSON.stringify(['a']), JSON.stringify({ version: 0, value: ['old'] })]) {
      storage.setItem(personalKey('room-a', 'favourites'), raw)
      await store.set('favourites', ['a'])
      expect(await store.get('favourites')).toEqual(['a'])
    }
  })

  it('survives storage that throws on read and on write (quota, a private window)', async () => {
    const store = devicePersonalStore('room-a', {
      storage: {
        getItem: () => {
          throw new Error('denied')
        },
        setItem: () => {
          throw new Error('quota')
        },
      },
      events: null,
    })

    await expect(store.set('favourites', ['a'])).resolves.toBeUndefined()
    expect(await store.get('favourites')).toBeNull()
  })

  it('works with no storage at all: reads are empty, writes are dropped', async () => {
    const store = devicePersonalStore('room-a', { storage: null, events: null })
    await store.set('favourites', ['a'])
    expect(await store.get('favourites')).toBeNull()
  })

  it('tells subscribers of its own writes, and only for their name', async () => {
    const store = devicePersonalStore('room-a', { storage: new MemStorage(), events: null })
    const favourites = vi.fn()
    const other = vi.fn()
    store.subscribe('favourites', favourites)
    store.subscribe('other', other)

    await store.set('favourites', ['a'])

    expect(favourites).toHaveBeenCalledExactlyOnceWith(['a'])
    expect(other).not.toHaveBeenCalled()
  })

  it('tells subscribers of a write from outside — another window', () => {
    const events = fakeEvents()
    const store = devicePersonalStore('room-a', { storage: new MemStorage(), events })
    const listener = vi.fn()
    store.subscribe('favourites', listener)

    events.fire(personalKey('room-a', 'favourites'), stored(['b']))
    events.fire(personalKey('room-b', 'favourites'), stored(['other vault']))
    events.fire('editor:config', '{}')
    // Removed elsewhere, or replaced by something unreadable: nothing stored.
    events.fire(personalKey('room-a', 'favourites'), null)

    expect(listener.mock.calls).toEqual([[['b']], [null]])
  })

  it('stops telling after unsubscribe, and lets go of the event source with the last subscriber', async () => {
    const events = fakeEvents()
    const store = devicePersonalStore('room-a', { storage: new MemStorage(), events })
    const first = vi.fn()
    const second = vi.fn()
    const offFirst = store.subscribe('favourites', first)
    const offSecond = store.subscribe('favourites', second)
    expect(events.count()).toBe(1)

    offFirst()
    offFirst() // twice is harmless
    await store.set('favourites', ['a'])
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
    expect(events.count()).toBe(1)

    offSecond()
    expect(events.count()).toBe(0)
  })
})
