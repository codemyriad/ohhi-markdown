// @vitest-environment jsdom
/**
 * The palette's `vaults` mode (`vault.switch`, `navigation-shaping` N7): the
 * rows the host's source offers, filtered by what is typed, and a pick handed
 * back to the source — never opened by the palette itself.
 */
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { createNavigation, type Navigation, type VaultSource } from './navigation.svelte.js'

const flush = async (): Promise<void> => {
  flushSync()
  await new Promise<void>((r) => setTimeout(r, 0))
  flushSync()
}

const ROWS = [
  { id: 'room-notes', title: 'Notes', subtitle: 'Folder on this device · /vaults/notes', current: true },
  { id: 'room-handbook', title: 'Team handbook', subtitle: 'In this browser · shared with you' },
  { id: 'room-recipes', title: 'Recipes', subtitle: 'In this browser' },
  { id: ':manage', title: 'Manage vaults…' },
]

function setup(): { nav: Navigation; source: VaultSource & { pick: ReturnType<typeof vi.fn<(id: string) => void>> }; stop(): void } {
  let nav!: Navigation
  const source = { rows: () => ROWS, pick: vi.fn<(id: string) => void>() }
  const stop = $effect.root(() => {
    nav = createNavigation()
    nav.setVaults(source)
  })
  return { nav, source, stop }
}

describe('the vault picker (the palette’s `vaults` mode)', () => {
  it('lists the source’s rows with the open vault marked, under the picker’s own words', async () => {
    const { nav, stop } = setup()
    nav.open('vaults')
    await flush()
    expect(nav.meta).toEqual({ placeholder: 'Switch vault…', testid: 'vault-picker', empty: 'No vault matches' })
    expect(nav.palette.rows).toEqual([
      { id: 'room-notes', title: 'Notes', subtitle: 'Folder on this device · /vaults/notes', hint: 'open now' },
      { id: 'room-handbook', title: 'Team handbook', subtitle: 'In this browser · shared with you' },
      { id: 'room-recipes', title: 'Recipes', subtitle: 'In this browser' },
      { id: ':manage', title: 'Manage vaults…' },
    ])
    stop()
  })

  it('typing filters on the name and on what the vault is', async () => {
    const { nav, stop } = setup()
    nav.open('vaults')
    nav.setQuery('hand')
    await flush()
    expect(nav.palette.rows.map((r) => r.title)).toEqual(['Team handbook'])
    nav.setQuery('browser')
    await flush()
    expect(nav.palette.rows.map((r) => r.title)).toEqual(['Team handbook', 'Recipes'])
    nav.setQuery('manage')
    await flush()
    expect(nav.palette.rows.map((r) => r.id)).toEqual([':manage'])
    nav.setQuery('nothing by this name')
    await flush()
    expect(nav.palette.rows).toEqual([])
    stop()
  })

  it('a pick closes the picker and is the source’s to act on', async () => {
    const { nav, source, stop } = setup()
    nav.open('vaults')
    await flush()
    nav.pick(nav.palette.rows[1]!)
    expect(nav.palette.mode).toBeNull()
    expect(source.pick).toHaveBeenCalledExactlyOnceWith('room-handbook')
    stop()
  })
})
