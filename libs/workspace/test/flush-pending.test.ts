/**
 * Tearing a mount down inside the flush debounce (`navigation-shaping` N7: a
 * vault switch is one key, so this is routine). Two facts, pinned:
 *
 *  - `dispose` alone cancels the pending flush: the note's FILE keeps its old
 *    bytes. The text is not lost — the doc blob is flushed by dispose's tail,
 *    and the next boot over the same stores materializes it — but until then
 *    the file every other tool reads is stale (golden rule 1).
 *  - `flushPending` first, and the file has the text before the mount goes.
 */
import { describe, expect, it } from 'vitest'
import { MemStoreDir } from '@ohhi/vault'
import { bootVault, diskSnapshot, seedAdapter, yieldMacro } from './fixture.js'

const ROOM = 'root-room'
const FILES = { 'a.md': 'alpha\n', 'b.md': 'bravo\n' }

const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await yieldMacro()
}

describe('a mount torn down inside the flush debounce', () => {
  it('dispose alone: the file is stale until the next boot materializes the text (late, not lost)', async () => {
    const base = await seedAdapter(FILES)
    const dir = new MemStoreDir()
    const vault = await bootVault(base, dir, ROOM)
    vault.root.setOpenPaths(new Set(['a.md']))
    await yieldMacro()

    vault.root.docForPath('a.md')!.transact((t) => t.insert(5, ' typed'), 'local')
    // Well inside the 800 ms debounce.
    vault.clock.advance(100)
    vault.dispose()
    await settle()
    expect((await diskSnapshot(base))['a.md']).toBe('alpha\n')

    // The same stores, opened again: the reopen's reconcile writes the file.
    const again = await bootVault(base, dir, ROOM)
    try {
      await settle()
      expect(again.root.docForPath('a.md')!.getText()).toBe('alpha typed\n')
      expect((await diskSnapshot(base))['a.md']).toBe('alpha typed\n')
      expect(again.events.reviews).toEqual([])
    } finally {
      again.dispose()
    }
  })

  it('flushPending first: an open note and a closed one are both on disk before the mount goes', async () => {
    const base = await seedAdapter(FILES)
    const vault = await bootVault(base, new MemStoreDir(), ROOM)
    vault.root.setOpenPaths(new Set(['a.md']))
    await yieldMacro()

    vault.root.docForPath('a.md')!.transact((t) => t.insert(5, ' typed'), 'local')
    vault.root.docForPath('b.md')!.transact((t) => t.insert(5, ' changed'), 'local')
    vault.clock.advance(10)
    await vault.root.flushPending()
    expect(await diskSnapshot(base)).toMatchObject({ 'a.md': 'alpha typed\n', 'b.md': 'bravo changed\n' })
    vault.dispose()

    // Nothing is left armed: the debounce that was pending never fires.
    vault.clock.advance(5_000)
    await settle()
    expect(vault.events.errors).toEqual([])
    expect(await diskSnapshot(base)).toMatchObject({ 'a.md': 'alpha typed\n', 'b.md': 'bravo changed\n' })
  })

  it('flushPending with nothing pending, and after teardown, does nothing', async () => {
    const base = await seedAdapter(FILES)
    const vault = await bootVault(base, new MemStoreDir(), ROOM)
    await vault.root.flushPending()
    vault.dispose()
    await vault.root.flushPending()
    expect(vault.events.errors).toEqual([])
    expect(await diskSnapshot(base)).toMatchObject(FILES)
  })
})
