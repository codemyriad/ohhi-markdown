/**
 * A write a known tool left a receipt for (`outside-changes-shaping` D1) is
 * taken in under the tool's name: no review for a large rewrite, and no part
 * in the mass-change breaker's count. A write with no receipt, or with a
 * receipt for other bytes, is treated as before. memfs adapter, SimClock.
 */
import { describe, expect, it } from 'vitest'
import { createYjsEngine } from '@ohhi/sync'
import {
  BlobDocStore,
  FileJournal,
  hashBytes,
  JsonFileLcaStore,
  lcaGuard,
  MemStoreDir,
  MemVaultAdapter,
  MountsFile,
  readReceipt,
  scopedStoreDir,
  writeReceipt,
  type DivergenceReview,
} from '@ohhi/vault'
import { SimClock } from '@ohhi/testkit'
import type { AppEvent } from '../src/events.js'
import { MountSession } from '../src/mount-session.js'
import type { SyncRecordFields } from '../src/types.js'
import { yieldMacro } from './fixture.js'

const enc = new TextEncoder()
const ROOM = 'room-receipts'
/** Long enough for the rewrite review to apply (240 characters and up). */
const BODY = (name: string): string => `# ${name}\n\n${'A line of the original note.\n'.repeat(12)}`
const REWRITE = (name: string): string => `# ${name}\n\n${'Entirely different words from a tool.\n'.repeat(12)}`

async function boot(adapter: MemVaultAdapter, storeDir = new MemStoreDir()) {
  const engine = createYjsEngine()
  const clock = new SimClock()
  const mountDir = scopedStoreDir(storeDir, `${ROOM}/`)
  const docStore = new BlobDocStore(engine, mountDir, clock)
  const errors: unknown[] = []
  const events: AppEvent[] = []
  const reviews: DivergenceReview[] = []
  const raised: string[][] = []
  const records = new Map<string, SyncRecordFields>()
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
    trustedWrite: async (path, hash) => (await readReceipt(adapter, path, hash))?.writer ?? null,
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
      onEvent: (e) => events.push(e),
      onReview: (r) => reviews.push(r),
      onBreaker: (paths) => raised.push(paths),
    },
  })
  return { session, clock, errors, events, reviews, raised, storeDir }
}

async function settle(clock: SimClock): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await yieldMacro()
    clock.advance(40)
  }
}

/** What the tool does: the receipt first, then the bytes. */
async function toolWrites(adapter: MemVaultAdapter, path: string, text: string, emit = true): Promise<void> {
  const bytes = enc.encode(text)
  await writeReceipt(adapter, { v: 1, path, hash: hashBytes(bytes), at: 1, writer: 'ohhi' })
  if (emit) adapter.externalWrite(path, bytes)
  else await adapter.writeAtomic(path, bytes)
}

const changesTo = (events: AppEvent[], path: string) =>
  events.filter((e) => e.kind === 'doc.changed' && e.scope.path === path).map((e) => e.actor)

describe('a rewrite a known tool left a receipt for', () => {
  it('is taken in without a review, and logged under the tool’s name', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('plan.md', enc.encode(BODY('plan')))
    const { session, clock, reviews, events, errors } = await boot(adapter)
    await toolWrites(adapter, 'plan.md', REWRITE('plan'))
    await settle(clock)
    expect(reviews).toEqual([])
    expect(session.docForPath('plan.md')?.getText()).toBe(REWRITE('plan'))
    expect(changesTo(events, 'plan.md')).toEqual([{ kind: 'agent', name: 'ohhi' }])
    expect(errors).toEqual([])
    session.dispose()
  })

  it('without a receipt, the same rewrite is still reviewed', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('plan.md', enc.encode(BODY('plan')))
    const { session, clock, reviews } = await boot(adapter)
    adapter.externalWrite('plan.md', enc.encode(REWRITE('plan')))
    await settle(clock)
    expect(reviews.map((r) => r.reason)).toEqual(['ratio-threshold'])
    expect(session.docForPath('plan.md')?.getText()).toBe(BODY('plan'))
    session.dispose()
  })

  it('a receipt does not cover what someone else wrote over the tool’s bytes', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('plan.md', enc.encode(BODY('plan')))
    const { session, clock, reviews } = await boot(adapter)
    // The tool's write and another writer's land before the app looks.
    await toolWrites(adapter, 'plan.md', REWRITE('plan'), false)
    adapter.externalWrite('plan.md', enc.encode(REWRITE('plan').replaceAll('tool', 'stranger')))
    await settle(clock)
    expect(reviews.map((r) => r.reason)).toEqual(['ratio-threshold'])
    session.dispose()
  })

  it('a small outside edit with no receipt is still logged as a change on disk', async () => {
    const adapter = new MemVaultAdapter()
    await adapter.writeAtomic('plan.md', enc.encode(BODY('plan')))
    const { session, clock, events } = await boot(adapter)
    adapter.externalWrite('plan.md', enc.encode(`${BODY('plan')}one more line\n`))
    await settle(clock)
    expect(changesTo(events, 'plan.md')).toEqual([{ kind: 'disk' }])
    session.dispose()
  })
})

describe('the mass-change breaker does not count a known tool’s writes', () => {
  const SET = Array.from({ length: 21 }, (_, i) => `set/n${i}.md`)
  const MORE = Array.from({ length: 21 }, (_, i) => `more/m${i}.md`)

  async function seeded(): Promise<MemVaultAdapter> {
    const adapter = new MemVaultAdapter()
    for (const p of [...SET, ...MORE]) await adapter.writeAtomic(p, enc.encode(BODY(p)))
    return adapter
  }

  it('21 notes the tool rewrote in one watch event are taken in, with no question and no review', async () => {
    const adapter = await seeded()
    const { session, clock, raised, reviews, errors } = await boot(adapter)
    adapter.autoEmit = false
    for (const p of SET) await toolWrites(adapter, p, REWRITE(p), false)
    adapter.autoEmit = true
    adapter.emitBatch(SET)
    await settle(clock)
    expect(raised).toEqual([])
    expect(reviews).toEqual([])
    for (const p of SET) expect(session.docForPath(p)?.getText()).toBe(REWRITE(p))
    expect(errors).toEqual([])
    session.dispose()
  })

  it('in a mixed event, only the notes with no receipt are held', async () => {
    const adapter = await seeded()
    const { session, clock, raised } = await boot(adapter)
    adapter.autoEmit = false
    for (const p of SET) await toolWrites(adapter, p, REWRITE(p), false)
    for (const p of MORE) await adapter.writeAtomic(p, enc.encode(`${BODY(p)}changed by git\n`))
    adapter.autoEmit = true
    adapter.emitBatch([...SET, ...MORE])
    await settle(clock)
    expect(raised).toHaveLength(1)
    expect([...raised[0]!].sort()).toEqual([...MORE].sort())
    expect(session.docForPath('set/n4.md')?.getText()).toBe(REWRITE('set/n4.md'))
    expect(session.docForPath('more/m4.md')?.getText()).toBe(BODY('more/m4.md'))
    session.dispose()
  })

  it('21 notes the tool rewrote while the app was closed are taken in at launch', async () => {
    const adapter = await seeded()
    const first = await boot(adapter)
    first.session.dispose()
    for (const p of SET) await toolWrites(adapter, p, REWRITE(p), false)
    const { session, clock, raised, reviews, errors } = await boot(adapter, first.storeDir)
    await settle(clock)
    expect(raised).toEqual([])
    expect(reviews).toEqual([])
    for (const p of SET) expect(session.docForPath(p)?.getText()).toBe(REWRITE(p))
    expect(errors).toEqual([])
    session.dispose()
  })
})
