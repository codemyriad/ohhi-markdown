/**
 * Small JSON values that belong to the PERSON, per vault — the notes and
 * folders they marked as favourites today — behind one seam
 * (`navigation-shaping` D4).
 *
 * **The backing is device-local today.** What a person chose should follow
 * them to their other devices, but nothing the app owns travels that way
 * yet: its own folder in a vault is ignored by sync and does not ride a
 * device link, so where such a value would live is a design of its own. D4
 * stages it: callers are written against `PersonalStore` now, over
 * `devicePersonalStore` (this device's storage, one entry per vault and
 * name), and the synced backing replaces that one function later without a
 * caller changing.
 *
 * That is why the interface looks the way it does:
 *
 *  - **Reads are asynchronous.** Local storage could answer at once; a
 *    backing that has to open a document or wait for a peer cannot. A caller
 *    that already handles "not loaded yet" handles both.
 *  - **Changes are announced, from anywhere.** `subscribe` reports every
 *    change to a name: this store's own `set`, and a change made elsewhere
 *    (another window today; another device then). A caller must treat a
 *    notification as "this is the value now" and tolerate being told what it
 *    already holds.
 *  - **Values are `unknown` on the way out.** Whatever comes back was written
 *    by another build, another device or a hand: the caller normalises it.
 *
 * Losing an entry costs the person a short list, never a note. Like the
 * other device-local stores here (`workspace-layout.ts`, `tree-folds.ts`) it
 * is versioned, tolerant on read and best-effort on write.
 */

/** Per-vault JSON values that belong to the person. One instance is one vault. */
export interface PersonalStore {
  /** The value stored under `name`, or null when nothing usable is there. */
  get(name: string): Promise<unknown>
  /**
   * Store `value` (JSON-serialisable) under `name` and tell the subscribers.
   * Resolves once the backing has taken it — the device backing resolves even
   * when the write was dropped (no storage, quota), as remembering is
   * best-effort there; a backing that can refuse may reject.
   */
  set(name: string, value: unknown): Promise<void>
  /**
   * Be told the value under `name` whenever it changes — through this store
   * or from outside it — until the returned function is called. Never called
   * with the value at subscription time: ask `get` for that.
   */
  subscribe(name: string, listener: (value: unknown) => void): () => void
}

/** The three calls of `Storage` this module makes. */
export interface PersonalStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** What carries another window's writes: `window`, for its `storage` event. */
export interface PersonalStorageEvents {
  addEventListener(type: 'storage', listener: (event: { key: string | null; newValue?: string | null }) => void): void
  removeEventListener(type: 'storage', listener: (event: { key: string | null; newValue?: string | null }) => void): void
}

export interface DevicePersonalStoreOptions {
  /** Default: this device's `localStorage`. null = none (a private window): reads are empty, writes are dropped. */
  storage?: PersonalStorage | null
  /** Default: `window`. null = changes from other windows are not heard. */
  events?: PersonalStorageEvents | null
}

const PREFIX = 'editor:personal:'
const VERSION = 1

interface StoredValue {
  version: number
  value: unknown
}

/** The storage key of one value: `editor:personal:<vault>:<name>`. */
export function personalKey(vaultKey: string, name: string): string {
  return `${PREFIX}${vaultKey}:${name}`
}

function defaultStorage(): PersonalStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function defaultEvents(): PersonalStorageEvents | null {
  return typeof window !== 'undefined' && typeof window.addEventListener === 'function'
    ? (window as unknown as PersonalStorageEvents)
    : null
}

/** The value inside a stored entry, or null: not JSON, another version, not this module's shape. */
function parse(raw: string | null | undefined): unknown {
  if (raw === null || raw === undefined) return null
  try {
    const stored = JSON.parse(raw) as StoredValue | null
    if (!stored || typeof stored !== 'object' || stored.version !== VERSION) return null
    return stored.value ?? null
  } catch {
    return null
  }
}

/**
 * The one backing today: this device's storage, keyed by vault. See the note
 * at the top of the file for why it is local and what replaces it.
 */
export function devicePersonalStore(vaultKey: string, options: DevicePersonalStoreOptions = {}): PersonalStore {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const events = options.events === undefined ? defaultEvents() : options.events
  const listeners = new Map<string, Set<(value: unknown) => void>>()

  const read = (name: string): unknown => {
    try {
      return parse(storage?.getItem(personalKey(vaultKey, name)))
    } catch {
      return null
    }
  }

  const tell = (name: string, value: unknown): void => {
    for (const listener of [...(listeners.get(name) ?? [])]) listener(value)
  }

  /** Another window wrote: one listener on the event source, for as long as anyone subscribes. */
  const onStorage = (event: { key: string | null; newValue?: string | null }): void => {
    for (const name of listeners.keys()) {
      if (event.key === personalKey(vaultKey, name)) tell(name, parse(event.newValue))
    }
  }

  return {
    get(name) {
      return Promise.resolve(read(name))
    },
    set(name, value) {
      try {
        storage?.setItem(personalKey(vaultKey, name), JSON.stringify({ version: VERSION, value } satisfies StoredValue))
      } catch {
        /* quota / private mode — remembering is best-effort */
      }
      tell(name, value)
      return Promise.resolve()
    },
    subscribe(name, listener) {
      if (listeners.size === 0) events?.addEventListener('storage', onStorage)
      let set = listeners.get(name)
      if (!set) listeners.set(name, (set = new Set()))
      set.add(listener)
      return () => {
        const current = listeners.get(name)
        if (!current?.delete(listener)) return
        if (current.size === 0) listeners.delete(name)
        if (listeners.size === 0) events?.removeEventListener('storage', onStorage)
      }
    },
  }
}
