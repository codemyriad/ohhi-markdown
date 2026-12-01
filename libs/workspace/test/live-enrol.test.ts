/**
 * Live enrol-on-create (`agent-surface-shaping`: agents are first-class
 * writers). A file an outside writer puts in the vault while the app runs is
 * enrolled at once, by the boot scan's rules, instead of waiting for the next
 * launch; a populated folder moved in arrives as one directory event and is
 * listed; and the watch breaker counts new files together with known ones.
 * memfs adapter, injected SimClock — the web shim's wiring, as in
 * boot-machine.test.ts.
 */
import { describe, expect, it } from 'vitest'
import { createYjsEngine } from '@ohhi/sync'
import {
  BlobDocStore,
  FileJournal,
  ignoringAdapter,
  JsonFileLcaStore,
  lcaGuard,
  MemStoreDir,
  MemVaultAdapter,
  MountsFile,
  scopedStoreDir,
  type VaultAdapter,
} from '@ohhi/vault'
import { SimClock } from '@ohhi/testkit'
import type { AppEvent } from '../src/events.js'
import { MountSession } from '../src/mount-session.js'
import type { SyncRecordFields } from '../src/types.js'
import { yieldMacro } from './fixture.js'

const enc = new TextEncoder()
const ROOM = 'room-live'

async function boot(
  adapter: VaultAdapter,
  opts: { onBreaker?: (paths: string[], detail?: unknown) => void; onEvent?: (e: AppEvent) => void; storeDir?: MemStoreDir } = {}
) {
  const engine = createYjsEngine()
  const clock = new SimClock()
  const storeDir = opts.storeDir ?? new MemStoreDir()
  const mountDir = scopedStoreDir(storeDir, `${ROOM}/`)
  const docStore = new BlobDocStore(engine, mountDir, clock)
  const errors: unknown[] = []
  const records = new Map<string, SyncRecordFields>()
  const changed: string[] = []
  /** Every [guid, path] a content listener heard of. */
  const seen: [string, string][] = []
  const session = await MountSession.create({
    engine,
    adapter,
    user: { name: 'Test', color: '#000' },
    room: ROOM,
    clock,
    lcaStore: lcaGuard(docStore, new JsonFileLcaStore(mountDir.io('lca.json'))),
    journal: new FileJournal(mountDir, { now: () => clock.now() }),
    docStore,
    mountsFile: new MountsFile(storeDir.io('mounts.json')),
    recordFor: (key) => {
      let rec = records.get(key)
      if (!rec) {
        rec = { connected: false, synced: false, pendingLocal: false, diskMatchesCrdt: true, diverged: false }
        records.set(key, rec)
      }
      return rec
    },
    makeShareLink: (relay, room) => `link:${relay.url}:${room}`,
    events: {
      onError: (err) => errors.push(err),
      onDocChanged: (guid, path) => {
        changed.push(path)
        seen.push([guid, path])
      },
      ...(opts.onBreaker ? { onBreaker: opts.onBreaker } : {}),
      ...(opts.onEvent ? { onEvent: opts.onEvent } : {}),
    },
  })
  return { session, clock, errors, changed, seen, records }
}

/**
 * Let the watch chain (listing, enrolment) run to the end. With the clock,
 * time moves too: a new file is quiesced (read, wait, read again) before it
 * is enrolled, and the wait is on the injected clock.
 */
async function settle(clock?: SimClock): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await yieldMacro()
    clock?.advance(40)
  }
}

const textPaths = (s: MountSession) => s.files().filter((r) => r.kind === 'text').map((r) => r.path).sort()

/** The memfs adapter with its `list()` calls counted (each is a full recursive listing on disk). */
function countingLists(base: MemVaultAdapter): { adapter: VaultAdapter; lists: () => number } {
  let lists = 0
  const adapter = new Proxy(base, {
    get(target, key) {
      if (key === 'list') {
        return () => {
          lists++
          return target.list()
        }
      }
      const value = Reflect.get(target, key, target) as unknown
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })
  return { adapter, lists: () => lists }
}

describe('live enrol-on-create', () => {
  it('a new note written from outside is enrolled, its doc holding the disk text', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('keep.md', enc.encode('kept\n'))
    const { session, clock, errors, changed } = await boot(adapter)

    adapter.externalWrite('agent-note.md', enc.encode('# From an agent\n\nbody\n'))
    await settle(clock)

    expect(textPaths(session)).toEqual(['agent-note.md', 'keep.md'])
    expect(session.docForPath('agent-note.md')?.getText()).toBe('# From an agent\n\nbody\n')
    // The index hears about it like any other content change.
    expect(changed).toContain('agent-note.md')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('the enrolled note is tracked by the running session: a later outside edit is ingested', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock, errors } = await boot(adapter)
    adapter.externalWrite('n.md', enc.encode('one\n'))
    await settle(clock)
    adapter.externalWrite('n.md', enc.encode('one\ntwo\n'))
    await settle()
    // The quiesce double-read runs on the injected clock.
    clock.advance(100)
    await settle()
    expect(session.docForPath('n.md')?.getText()).toBe('one\ntwo\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('a populated folder moved in (one directory event) has every note enrolled', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('keep.md', enc.encode('kept\n'))
    const { session, clock, errors } = await boot(adapter)

    // inotify reports a moved-in folder as ONE event, nothing for its files.
    adapter.autoEmit = false
    for (const n of ['a', 'b', 'c']) await adapter.writeAtomic(`moved/${n}.md`, enc.encode(`${n}\n`))
    adapter.autoEmit = true
    adapter.emitBatch(['moved'])
    await settle(clock)

    expect(textPaths(session)).toEqual(['keep.md', 'moved/a.md', 'moved/b.md', 'moved/c.md'])
    expect(session.files().find((r) => r.path === 'moved')?.kind).toBe('dir')
    expect(session.docForPath('moved/b.md')?.getText()).toBe('b\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('skips what the boot scan skips: ignored folders and temp names', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock } = await boot(adapter)
    adapter.autoEmit = false
    await adapter.writeAtomic('.ohhi/layouts/x.json', enc.encode('{}'))
    await adapter.writeAtomic('n.md.ohhi-tmp-123', enc.encode('partial'))
    adapter.autoEmit = true
    adapter.emitBatch(['.ohhi/layouts/x.json', 'n.md.ohhi-tmp-123'])
    await settle(clock)
    expect(session.files()).toEqual([])
    session.dispose()
  })

  it('a note the app creates itself is enrolled once, under its own guid', async () => {
    const adapter = new MemVaultAdapter()
    const { session, errors } = await boot(adapter)
    const path = await session.createFile('', 'made', 'hello\n')
    await settle()
    expect(path).toBe('made.md')
    expect(session.mapEntries().filter(([p]) => p === 'made.md')).toHaveLength(1)
    expect(session.docForPath('made.md')?.getText()).toBe('hello\n')
    expect(errors).toEqual([])
    session.dispose()
  })
})

describe('live enrol-on-create — a new file is quiesced, and scratch files are skipped', () => {
  it('a file still being written is enrolled once it holds still, with its final bytes', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock, errors } = await boot(adapter)
    // A writer that is not atomic: the first half lands, then the rest.
    adapter.externalWrite('slow.md', enc.encode('# Half'))
    await settle()
    expect(textPaths(session)).toEqual([]) // nothing enrolled on the first read
    adapter.autoEmit = false
    adapter.externalWrite('slow.md', enc.encode('# Half and the rest\n'))
    adapter.autoEmit = true
    await settle(clock)
    expect(textPaths(session)).toEqual(['slow.md'])
    expect(session.docForPath('slow.md')?.getText()).toBe('# Half and the rest\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('a file that vanishes before the second read is dropped, silently', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock, errors } = await boot(adapter)
    adapter.externalWrite('gone.md', enc.encode('brief\n'))
    await settle()
    adapter.autoEmit = false
    await adapter.remove('gone.md')
    adapter.autoEmit = true
    await settle(clock)
    expect(session.files()).toEqual([])
    expect(errors).toEqual([])
    session.dispose()
  })

  it('another tool’s swap, partial and backup files are never enrolled', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock, errors } = await boot(adapter)
    const scratch = ['.n.md.swp', 'n.md~', '.DS_Store', 'dl/n.md.part', '.syncthing.n.md.tmp', 'n.md.crdownload']
    adapter.autoEmit = false
    for (const p of [...scratch, 'dl/real.md']) await adapter.writeAtomic(p, enc.encode('x\n'))
    adapter.autoEmit = true
    adapter.emitBatch(scratch)
    adapter.emitBatch(['dl'])
    await settle(clock)
    expect(textPaths(session)).toEqual(['dl/real.md'])
    expect(errors).toEqual([])
    session.dispose()
  })
})

describe('live enrol-on-create — only a path the map does not know is listed for', () => {
  it('an attachment the app writes and a known folder’s mkdir cause no listing', async () => {
    const base = new MemVaultAdapter()
    await base.writeAtomic('docs/a.md', enc.encode('a\n'))
    const { adapter, lists } = countingLists(base)
    const { session, clock, errors } = await boot(adapter)
    expect(session.files().find((r) => r.path === 'docs')?.kind).toBe('dir')
    const before = lists()

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])
    expect(await session.writeAttachment('docs/pic.png', png)).toBe('docs/pic.png')
    await settle()
    // The attachment is in the map now; writing it again names a known path.
    base.externalWrite('docs/pic.png', png)
    await base.mkdir('docs')
    await settle(clock)

    expect(lists()).toBe(before)
    expect(errors).toEqual([])
    session.dispose()
  })
})

/**
 * The memfs adapter with `list()` held at a gate: `hold()` makes the next
 * listing wait until the returned release is called (a slow listing on disk).
 */
function slowLists(base: MemVaultAdapter): { adapter: VaultAdapter; hold: () => () => void } {
  let gate: Promise<void> | null = null
  const adapter = new Proxy(base, {
    get(target, key) {
      if (key === 'list') {
        return async () => {
          if (gate) await gate
          return target.list()
        }
      }
      const value = Reflect.get(target, key, target) as unknown
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })
  const hold = (): (() => void) => {
    let release = (): void => {}
    gate = new Promise<void>((r) => (release = r))
    return () => {
      gate = null
      release()
    }
  }
  return { adapter, hold }
}

/**
 * Every `createFile` and `importFile` restarts the session. A restart that
 * lands while a live enrol is listing, or while its new file settles, must not
 * drop the file nor leave it in the map with no session tracking it.
 */
describe('live enrol-on-create — a session restart in the middle', () => {
  it('a restart during the listing waits for it: the new file is enrolled and tracked', async () => {
    const base = new MemVaultAdapter()
    const { adapter, hold } = slowLists(base)
    const { session, clock, errors } = await boot(adapter)

    const release = hold()
    base.externalWrite('agent.md', enc.encode('one\n'))
    await settle() // the batch is now waiting on the listing
    const made = session.createFile('', 'made', 'mine\n')
    await settle()
    release()
    expect(await made).toBe('made.md')
    await settle(clock)
    expect(session.docForPath('agent.md')?.getText()).toBe('one\n')

    // Tracked by the session running now: an outside edit is ingested.
    base.externalWrite('agent.md', enc.encode('one\ntwo\n'))
    await settle(clock)
    expect(session.docForPath('agent.md')?.getText()).toBe('one\ntwo\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('a restart while the new file settles: the current session tracks it', async () => {
    const adapter = new MemVaultAdapter()
    const { session, clock, errors } = await boot(adapter)

    adapter.externalWrite('agent.md', enc.encode('one\n'))
    await settle() // listed; the quiesce waits on the clock
    expect(await session.createFile('', 'made', 'mine\n')).toBe('made.md')
    await settle(clock)
    expect(session.docForPath('agent.md')?.getText()).toBe('one\n')

    adapter.externalWrite('agent.md', enc.encode('one\ntwo\n'))
    await settle(clock)
    expect(session.docForPath('agent.md')?.getText()).toBe('one\ntwo\n')
    expect(errors).toEqual([])
    session.dispose()
  })
})

/**
 * New files are never held (`outside-changes-shaping` D2): a new file cannot
 * overwrite anything, so any number of them is enrolled at once, at launch
 * and while running. The breaker is for known notes that changed.
 */
describe('live enrol-on-create — new files are never held', () => {
  const added = Array.from({ length: 21 }, (_, i) => `batch/n${i}.md`)
  const dirs = (s: MountSession) => s.files().filter((r) => r.kind === 'dir').map((r) => r.path).sort()

  it('21 new notes written while the app was closed are enrolled at launch, with their folder', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('keep.md', enc.encode('kept\n'))
    const storeDir = new MemStoreDir()
    const first = await boot(adapter, { storeDir })
    first.session.dispose()
    for (const p of added) await adapter.writeAtomic(p, enc.encode(`${p}\n`))
    const raised: string[][] = []
    const { session, errors } = await boot(adapter, { storeDir, onBreaker: (paths) => raised.push(paths) })
    expect(raised).toEqual([])
    expect(textPaths(session)).toEqual(['keep.md', ...added].sort())
    expect(dirs(session)).toEqual(['batch'])
    expect(session.docForPath('batch/n3.md')?.getText()).toBe('batch/n3.md\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('21 new notes in one watch event are enrolled while the app runs', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('keep.md', enc.encode('kept\n'))
    const raised: string[][] = []
    const { session, clock, errors } = await boot(adapter, { onBreaker: (paths) => raised.push(paths) })
    adapter.autoEmit = false
    for (const p of added) await adapter.writeAtomic(p, enc.encode(`${p}\n`))
    adapter.autoEmit = true
    adapter.emitBatch(added)
    await settle(clock)
    expect(raised).toEqual([])
    expect(textPaths(session)).toEqual(['keep.md', ...added].sort())
    expect(errors).toEqual([])
    session.dispose()
  })
})

/** The memfs adapter whose next read of one path waits for a release (a slow read on disk). */
function slowRead(base: MemVaultAdapter): { adapter: VaultAdapter; hold: (path: string) => () => void } {
  let held: { path: string; gate: Promise<void> } | null = null
  const adapter = new Proxy(base, {
    get(target, key) {
      if (key === 'read') {
        return async (p: string) => {
          if (held && held.path === p) {
            const { gate } = held
            held = null
            await gate
          }
          return target.read(p)
        }
      }
      const value = Reflect.get(target, key, target) as unknown
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
  })
  const hold = (path: string): (() => void) => {
    let release = (): void => {}
    held = { path, gate: new Promise<void>((r) => (release = r)) }
    return release
  }
  return { adapter, hold }
}

/**
 * The app's create and import race a live enrol of the same path: whichever
 * commits, the map ends with ONE entry whose guid is the doc everyone holds —
 * never a second guid written over the first, which would leave the first
 * tracked with a doc and an index entry but no map key.
 */
describe('live enrol-on-create — the app’s own create or import of the same path', () => {
  async function race(act: (s: MountSession) => Promise<unknown>) {
    const base = new MemVaultAdapter()
    const { adapter, hold } = slowRead(base)
    const booted = await boot(adapter)
    base.externalWrite('n.md', enc.encode('outside\n'))
    await settle() // listed; the quiesce has read once and waits on the clock
    const release = hold('n.md') // the app's own read of the path is slow
    const acting = act(booted.session)
    await settle(booted.clock) // the live enrol's quiesce completes meanwhile
    release()
    await acting
    await settle(booted.clock)
    return booted
  }
  const guidsFor = (s: MountSession, path: string) => s.mapEntries().filter(([p]) => p === path).map(([, e]) => e.guid)

  it('createFile: one entry, and no doc minted for the path is left without it', async () => {
    const { session, seen, errors } = await race((s) => s.createFile('', 'n'))
    const [guid] = guidsFor(session, 'n.md')
    expect(guidsFor(session, 'n.md')).toHaveLength(1)
    expect(session.docForPath('n.md')?.getText()).toBe('outside\n')
    for (const [g, p] of seen) if (p === 'n.md') expect(g).toBe(guid)
    expect(errors).toEqual([])
    session.dispose()
  })

  it('importFile: one entry, and no doc minted for the path is left without it', async () => {
    const { session, seen, errors } = await race((s) => s.importFile('n.md', enc.encode('imported\n')))
    const [guid] = guidsFor(session, 'n.md')
    expect(guidsFor(session, 'n.md')).toHaveLength(1)
    expect(session.docForPath('n.md')?.getText()).toBe('imported\n')
    for (const [g, p] of seen) if (p === 'n.md') expect(g).toBe(guid)
    expect(errors).toEqual([])
    session.dispose()
  })
})

/**
 * A carve in a PRIVATE vault writes no mount entry: the root's only guard is
 * the live ignore set the carve extends just before it detaches the subtree.
 * A live enrol that listed the path before that must re-check at commit time.
 */
describe('live enrol-on-create — a carve that starts while a new file settles', () => {
  it('the root does not enrol a file under the folder being carved', async () => {
    const base = new MemVaultAdapter()
    await base.writeAtomic('keep.md', enc.encode('kept\n'))
    const ignore = new Set<string>()
    const adapter = ignoringAdapter(base, ignore)
    const { session, clock, errors } = await boot(adapter)

    base.externalWrite('team/new.md', enc.encode('new\n'))
    await settle() // listed while 'team' was still the root's; the quiesce waits
    ignore.add('team') // the carve's addIgnore, just before its detach
    expect(adapter.hides?.('team/new.md')).toBe(true)
    await settle(clock)

    expect(session.mapEntries().map(([p]) => p).filter((p) => p.startsWith('team'))).toEqual([])
    expect(textPaths(session)).toEqual(['keep.md'])
    expect(errors).toEqual([])
    session.dispose()
  })
})

/** 21 known notes, one over the limit when all of them change at once. */
const SET = Array.from({ length: 21 }, (_, i) => `set/n${i}.md`)

async function seeded(): Promise<MemVaultAdapter> {
  const adapter = new MemVaultAdapter()
  await adapter.writeAtomic('keep.md', enc.encode('kept\n'))
  for (const p of SET) await adapter.writeAtomic(p, enc.encode(`${p}\n`))
  return adapter
}

/** Something outside rewrites every note of `paths` in one watch event. */
async function rewriteAll(adapter: MemVaultAdapter, paths: string[], mark: string): Promise<void> {
  adapter.autoEmit = false
  for (const p of paths) await adapter.writeAtomic(p, enc.encode(`${p}\n${mark}\n`))
  adapter.autoEmit = true
  adapter.emitBatch(paths)
}

describe('the watch breaker holds a mass rewrite of known notes', () => {
  async function held() {
    const adapter = await seeded()
    const raised: string[][] = []
    const events: AppEvent[] = []
    const booted = await boot(adapter, { onBreaker: (paths) => raised.push(paths), onEvent: (e) => events.push(e) })
    await rewriteAll(adapter, SET, 'rewritten')
    await settle(booted.clock)
    expect(raised).toHaveLength(1)
    return { adapter, raised, events, ...booted }
  }

  it('21 known notes rewritten in one event trip it, and none is taken in while held', async () => {
    const { session, raised } = await held()
    expect([...raised[0]!].sort()).toEqual([...SET].sort())
    expect(session.docForPath('set/n7.md')?.getText()).toBe('set/n7.md\n')
    session.dispose()
  })

  it('confirm takes them in', async () => {
    const { session, clock, errors } = await held()
    await session.confirmBreaker()
    await settle(clock)
    expect(session.docForPath('set/n7.md')?.getText()).toBe('set/n7.md\nrewritten\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('a session restart while held (the app makes a note) keeps the batch for the confirm', async () => {
    const { session, clock, errors } = await held()
    expect(await session.createFile('', 'made', 'mine\n')).toBe('made.md')
    await session.confirmBreaker()
    await settle(clock)
    expect(session.docForPath('set/n7.md')?.getText()).toBe('set/n7.md\nrewritten\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('dismiss takes none in, and the log records what was let go', async () => {
    const { session, clock, events } = await held()
    session.dismissBreaker()
    await settle(clock)
    expect(session.docForPath('set/n7.md')?.getText()).toBe('set/n7.md\n')
    expect(events.filter((e) => e.kind === 'breaker.dismissed').map((e) => e.payload)).toEqual([{ count: 21 }])
    // A second dismiss with nothing held logs nothing.
    session.dismissBreaker()
    expect(events.filter((e) => e.kind === 'breaker.dismissed')).toHaveLength(1)
    session.dispose()
  })

  /**
   * A held batch holds its own notes and nothing else (`outside-changes`
   * findings 2 to 4).
   */
  it('one new note written from outside afterwards is enrolled', async () => {
    const { adapter, session, clock, errors } = await held()
    adapter.externalWrite('single.md', enc.encode('on its own\n'))
    await settle(clock)
    expect(session.docForPath('single.md')?.getText()).toBe('on its own\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('an outside edit to a known note outside the batch is taken in', async () => {
    const { adapter, session, clock, errors } = await held()
    adapter.externalWrite('keep.md', enc.encode('kept\nand more\n'))
    await settle(clock)
    expect(session.docForPath('keep.md')?.getText()).toBe('kept\nand more\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  it('a note of the held batch written again stays held, and the confirm takes its last bytes', async () => {
    const { adapter, session, clock, raised, errors } = await held()
    adapter.externalWrite('set/n3.md', enc.encode('set/n3.md\nagain\n'))
    await settle(clock)
    expect(session.docForPath('set/n3.md')?.getText()).toBe('set/n3.md\n')
    expect(raised).toHaveLength(1)
    await session.confirmBreaker()
    await settle(clock)
    expect(session.docForPath('set/n3.md')?.getText()).toBe('set/n3.md\nagain\n')
    expect(errors).toEqual([])
    session.dispose()
  })
})

describe('a held batch says what it holds', () => {
  const MORE = Array.from({ length: 21 }, (_, i) => `more/m${i}.md`)

  it('a second mass rewrite joins it, and the host is told the whole held list', async () => {
    const adapter = await seeded()
    for (const p of MORE) await adapter.writeAtomic(p, enc.encode(`${p}\n`))
    const raised: { paths: string[]; detail: unknown }[] = []
    const { session, clock, errors } = await boot(adapter, {
      onBreaker: (paths, detail) => raised.push({ paths, detail }),
    })
    await rewriteAll(adapter, SET, 'rewritten')
    await settle(clock)
    await rewriteAll(adapter, MORE, 'rewritten')
    await settle(clock)
    expect(raised).toHaveLength(2)
    expect([...raised[1]!.paths].sort()).toEqual([...SET, ...MORE].sort())
    expect(raised[1]!.detail).toEqual({ changed: 42, removed: 0 })
    await session.confirmBreaker()
    await settle(clock)
    expect(session.docForPath('more/m4.md')?.getText()).toBe('more/m4.md\nrewritten\n')
    expect(session.docForPath('set/n4.md')?.getText()).toBe('set/n4.md\nrewritten\n')
    expect(errors).toEqual([])
    session.dispose()
  })

  async function heldLaunch() {
    const adapter = await seeded()
    const storeDir = new MemStoreDir()
    const first = await boot(adapter, { storeDir })
    first.session.dispose()
    // While the app was closed: every known note of the set rewritten, and three new notes.
    for (const p of SET) await adapter.writeAtomic(p, enc.encode(`${p}\nedited while closed\n`))
    for (const p of ['new/a.md', 'new/b.md', 'new/c.md']) await adapter.writeAtomic(p, enc.encode(`${p}\n`))
    const raised: { paths: string[]; detail: unknown }[] = []
    const booted = await boot(adapter, { storeDir, onBreaker: (paths, detail) => raised.push({ paths, detail }) })
    return { adapter, raised, ...booted }
  }

  it('at launch the changed notes are held and counted, and the new notes are enrolled beside them', async () => {
    const { session, raised } = await heldLaunch()
    expect(raised).toHaveLength(1)
    expect([...raised[0]!.paths].sort()).toEqual([...SET].sort())
    expect(raised[0]!.detail).toEqual({ changed: 21, removed: 0 })
    expect(textPaths(session)).toEqual(['keep.md', 'new/a.md', 'new/b.md', 'new/c.md', ...SET].sort())
    session.dispose()
  })

  it('a known note waiting in the batch does not read as matching its file, until the confirm', async () => {
    const { session, clock, records, errors } = await heldLaunch()
    const guid = session.files().find((r) => r.path === 'set/n2.md')!.guid
    await settle(clock)
    expect(records.get(guid)?.diskMatchesCrdt).toBe(false)
    await session.confirmBreaker()
    await settle(clock)
    expect(session.docForPath('set/n2.md')?.getText()).toBe('set/n2.md\nedited while closed\n')
    expect(records.get(guid)?.diskMatchesCrdt).toBe(true)
    expect(errors).toEqual([])
    session.dispose()
  })
})
