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
 * name), and a synced backing is meant to replace that one function later.
 *
 * **What the seam does and does not promise.** A value is read and written
 * WHOLE: `set` replaces everything under a name, so two writers that each
 * read, change and write lose one of the changes — last writer wins. That is
 * fine on one device and is the honest starting point for the synced design:
 * a backing that keeps whole values behind this interface can replace this
 * one without a caller changing; a backing that merges ENTRY BY ENTRY (two
 * devices each adding a favourite, both kept) cannot — it needs entry-level
 * operations this interface does not have, and its callers would change with
 * it.
 *
 * Within that, the interface looks the way it does for these reasons:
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
 *
 * **A newer version is never overwritten.** An entry whose version is higher
 * than this build's was written by a newer build (a downgrade, two installs
 * over one profile). It cannot be read here, so `get` answers null — and
 * `set` REFUSES to replace it (it rejects, and tells no subscriber): this
 * build would otherwise destroy a list it merely failed to understand. The
 * caller's change then lives for the session only; the newer build finds its
 * value as it left it. Anything else unreadable — not JSON, no version, an
 * older version — holds nothing worth keeping and is replaced by the next
 * `set`.
 */

/** Per-vault JSON values that belong to the person. One instance is one vault. */
export interface PersonalStore {
  /** The value stored under `name`, or null when nothing usable is there. */
  get(name: string): Promise<unknown>
  /**
   * Replace the WHOLE value under `name` with `value` (JSON-serialisable)
   * and tell the subscribers. Last writer wins: there is no merge.
   * Resolves once the backing has taken it — the device backing resolves even
   * when the write was dropped (no storage, quota), as remembering is
   * best-effort there. Rejects when the backing refuses: the device backing
   * does for an entry a newer build wrote (see the note at the top).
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

function envelope(raw: string | null | undefined): StoredValue | null {
  if (raw === null || raw === undefined) return null
  try {
    const stored = JSON.parse(raw) as StoredValue | null
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null
  } catch {
    return null
  }
}

/** The value inside a stored entry, or null: not JSON, another version, not this module's shape. */
function parse(raw: string | null | undefined): unknown {
  const stored = envelope(raw)
  return stored && stored.version === VERSION ? (stored.value ?? null) : null
}

/** True for an entry a NEWER build wrote: unreadable here, and not this build's to replace. */
function fromNewerBuild(raw: string | null | undefined): boolean {
  const version = envelope(raw)?.version
  return typeof version === 'number' && version > VERSION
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
      const key = personalKey(vaultKey, name)
      let newer = false
      try {
        newer = fromNewerBuild(storage?.getItem(key))
        if (!newer) storage?.setItem(key, JSON.stringify({ version: VERSION, value } satisfies StoredValue))
      } catch {
        /* quota / private mode — remembering is best-effort */
      }
      if (newer) {
        return Promise.reject(new Error(`personal store: "${name}" was written by a newer version and is left as it is`))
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
