// @vitest-environment jsdom
/**
 * A vault switch that does not land, and one that does, against the REAL
 * parts (`navigation-shaping` N7): `createSession` over `createNavigation`'s
 * one shared index and `setupWorkspace` on memory adapters.
 *
 * What a fake host cannot show: after a switch that failed, was cancelled or
 * was superseded, the vault still on screen must be whole — its notes found
 * by quick open, and a picked row opening one — and nothing of the other
 * vault may be in the index. And a switch that lands must leave the edits of
 * the vault being left in their files, however recently they were typed.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemStoreDir, MemVaultAdapter } from '@ohhi/vault'
import { upsertVault, type VaultEntry } from './config.js'
import { createNavigation, type Navigation } from './navigation.svelte.js'
import { createSession, type Session } from './session.svelte.js'
import { dropStorage, useMemStorage } from './storage.fixture.js'
import { setupWorkspace, type Workspace, type WorkspaceConfig } from './workspace.svelte.js'

const enc = new TextEncoder()
const dec = new TextDecoder()

const NOTES: VaultEntry = { name: 'Notes', room: 'room-notes', vault: { kind: 'opfs', id: 'notes' } }
const HANDBOOK: VaultEntry = { name: 'Team handbook', room: 'room-handbook', vault: { kind: 'opfs', id: 'handbook' } }
const RECIPES: VaultEntry = { name: 'Recipes', room: 'room-recipes', vault: { kind: 'opfs', id: 'recipes' } }

const FILES: Record<string, Record<string, string>> = {
  'room-notes': { 'ideas.md': 'ideas\n', 'plan.md': 'the plan\n' },
  'room-handbook': { 'onboarding.md': 'welcome\n', 'policies.md': 'rules\n' },
  'room-recipes': { 'bread.md': 'flour\n' },
}

/** A promise a test settles by hand; a vault's `setup` waits on its gate. */
function gate(): { wait: Promise<void>; open(): void; fail(err: Error): void } {
  let open!: () => void
  let fail!: (err: Error) => void
  const wait = new Promise<void>((resolve, reject) => {
    open = resolve
    fail = reject
  })
  return { wait, open, fail }
}

interface Rig {
  nav: Navigation
  session: Session
  adapters: Record<string, MemVaultAdapter>
  /** Hold a vault's `setup` until the test says so. */
  hold(room: string): ReturnType<typeof gate>
  setups: string[]
  opened: string[]
  stop(): void
}

async function rig(): Promise<Rig> {
  const adapters: Record<string, MemVaultAdapter> = {}
  const stores: Record<string, MemStoreDir> = {}
  for (const [room, files] of Object.entries(FILES)) {
    const adapter = new MemVaultAdapter()
    adapters[room] = adapter
    stores[room] = new MemStoreDir()
    for (const [path, text] of Object.entries(files)) await adapter.writeAtomic(path, enc.encode(text))
  }
  const gates = new Map<string, ReturnType<typeof gate>>()
  const setups: string[] = []
  const opened: string[] = []
  let nav!: Navigation
  let session!: Session
  const stop = $effect.root(() => {
    nav = createNavigation()
    session = createSession({
      index: nav.sink,
      attachIndex: (ws) => nav.attach(ws),
      attachPanes: () => {},
      onRenamed: () => {},
      userName: () => 'someone',
      now: () => Date.now(),
      schedule: (fn, ms) => {
        const id = setTimeout(fn, ms)
        return () => clearTimeout(id)
      },
      lastVault: () => null,
      onOpened: () => {},
      setup: async (cfg: WorkspaceConfig) => {
        setups.push(cfg.room)
        await gates.get(cfg.room)?.wait
        return setupWorkspace(cfg)
      },
      configForSession: async (entry, user) => ({
        adapter: adapters[entry.room]!,
        storeDir: stores[entry.room]!,
        user,
        room: entry.room,
      }),
      configForMemory: async () => {
        throw new Error('not used')
      },
    })
    nav.setOpener((path) => opened.push(path))
  })
  return {
    nav,
    session,
    adapters,
    hold(room) {
      const g = gate()
      gates.set(room, g)
      return g
    },
    setups,
    opened,
    stop,
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    flushSync()
    await new Promise<void>((r) => setTimeout(r, 0))
  }
}

/** Every path the shared index holds. */
const indexed = async (nav: Navigation): Promise<string[]> =>
  (await nav.index.quickOpen('', { limit: 50 })).items.map((hit) => hit.path).sort()

/** The open vault is whole: its notes are what quick open finds, and a picked row opens one. */
async function expectWhole(r: Rig, room: string): Promise<void> {
  const paths = Object.keys(FILES[room]!).sort()
  expect(r.session.view).toBe('workspace')
  expect(r.session.workspace?.room).toBe(room)
  expect(await indexed(r.nav)).toEqual(paths)
  expect(r.nav.resolveLink(paths[0]!.replace(/\.md$/, ''))).toBe(paths[0])
  r.nav.open('quick-open')
  await settle()
  expect(r.nav.palette.rows.map((row) => row.id).sort()).toEqual(paths)
  const row = r.nav.palette.rows[0]!
  const before = r.opened.length
  r.nav.pick(row)
  expect(r.opened.slice(before)).toEqual([row.id])
}

let live: Rig | null = null
beforeEach(() => {
  useMemStorage()
  for (const entry of [NOTES, HANDBOOK, RECIPES]) upsertVault(entry)
})
afterEach(() => {
  live?.session.close()
  live?.stop()
  live = null
  dropStorage()
  vi.restoreAllMocks()
})

describe('a switch that does not land leaves the open vault whole', () => {
  it('a failed switch', async () => {
    const r = (live = await rig())
    await r.session.boot(NOTES)
    await expectWhole(r, NOTES.room)

    const held = r.hold(HANDBOOK.room)
    const switching = r.session.boot(HANDBOOK)
    await settle()
    held.fail(new Error('folder moved'))
    await switching
    expect(r.session.failure).toEqual({ room: HANDBOOK.room, message: 'folder moved' })
    expect(r.session.view).toBe('manager')

    // Back to the vault that never closed.
    r.session.failure = null
    r.session.showWorkspace()
    await expectWhole(r, NOTES.room)
  })

  it('a cancelled switch — and the cancelled boot, settling late, writes nothing into the index', async () => {
    const r = (live = await rig())
    await r.session.boot(NOTES)
    const held = r.hold(HANDBOOK.room)
    const switching = r.session.boot(HANDBOOK)
    await settle()
    r.session.cancel()
    await expectWhole(r, NOTES.room)

    // The cancelled boot's `setup` only runs now: a whole vault's worth of rows, none of them kept.
    held.open()
    await switching
    await settle()
    await expectWhole(r, NOTES.room)
  })

  it('a superseded switch whose successor fails', async () => {
    const r = (live = await rig())
    await r.session.boot(NOTES)
    const first = r.hold(HANDBOOK.room)
    const second = r.hold(RECIPES.room)
    const toHandbook = r.session.boot(HANDBOOK)
    await settle()
    const toRecipes = r.session.boot(RECIPES)
    await settle()
    // The superseded boot settles first, a full vault; then the newer one fails.
    first.open()
    await toHandbook
    await settle()
    second.fail(new Error('access lost'))
    await toRecipes
    r.session.failure = null
    r.session.showWorkspace()
    await expectWhole(r, NOTES.room)
  })

  it('the open vault’s own edits reach the index again after a cancelled switch', async () => {
    const r = (live = await rig())
    await r.session.boot(NOTES)
    const held = r.hold(HANDBOOK.room)
    const switching = r.session.boot(HANDBOOK)
    await settle()
    r.session.cancel()
    held.open()
    await switching

    r.session.workspace!.docForPath('ideas.md')!.transact((t) => t.insert(0, 'sourdough '), 'local')
    await settle()
    expect((await r.nav.index.search('sourdough', { limit: 5 })).items.map((hit) => hit.path)).toEqual(['ideas.md'])
  })
})

describe('cancel, then the same vault again', () => {
  it('waits for the cancelled boot to settle: one session over the folder at a time, and no false “open in another tab”', async () => {
    const r = (live = await rig())
    const held = r.hold(HANDBOOK.room)
    const first = r.session.boot(HANDBOOK)
    await settle()
    r.session.cancel()
    expect(r.session.view).toBe('manager')

    const second = r.session.boot(HANDBOOK)
    await settle()
    // The first `setup` is still running: the second has not started one.
    expect(r.setups).toEqual([HANDBOOK.room])
    expect(r.session.view).toBe('connecting')
    expect(r.session.failure).toBeNull()

    held.open()
    await first
    await second
    expect(r.setups).toEqual([HANDBOOK.room, HANDBOOK.room])
    expect(r.session.failure).toBeNull()
    await expectWhole(r, HANDBOOK.room)
  })
})

describe('a switch that lands', () => {
  it('writes what was typed in the vault being left to its file before that vault is disposed — inside the flush debounce', async () => {
    const r = (live = await rig())
    await r.session.boot(NOTES)
    const notes = r.session.workspace as Workspace
    notes.setLiveViews(new Set(['ideas.md']))
    await settle()

    // Typed, and the switch asked for at once: far inside the 800 ms debounce.
    notes.docForPath('ideas.md')!.transact((t) => t.insert(5, ' typed just now'), 'local')
    const typedAt = Date.now()
    await r.session.boot(HANDBOOK)
    expect(Date.now() - typedAt).toBeLessThan(700)
    expect(r.session.workspace?.room).toBe(HANDBOOK.room)

    expect(dec.decode((await r.adapters[NOTES.room]!.read('ideas.md'))!)).toBe('ideas typed just now\n')
    // …and the vault that was left is out of the index.
    expect(await indexed(r.nav)).toEqual(['onboarding.md', 'policies.md'])
  })
})
