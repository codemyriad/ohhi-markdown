/**
 * Switching vault (`vault-switch.ts`, `navigation-shaping` N7): the order,
 * what a row says a vault is, what the picker does with a choice, and the
 * three commands — all of them through one `switchTo`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from './commands.js'
import { addShare, setRoomToken, type VaultEntry } from './config.js'
import { dropStorage, useMemStorage } from './storage.fixture.js'
import {
  MANAGE_ROW_ID,
  otherVaults,
  pickVault,
  joinedShare,
  previousVault,
  switchOrder,
  vaultCommands,
  vaultKindText,
  vaultOpenCommands,
  vaultPickerRows,
  type VaultSwitchHost,
} from './vault-switch.js'

const NOTES: VaultEntry = { name: 'Notes', room: 'room-notes', vault: { kind: 'tauri', path: '/vaults/notes' }, lastOpenedAt: 300 }
const HANDBOOK: VaultEntry = { name: 'Team handbook', room: 'room-handbook', vault: { kind: 'opfs', id: 'handbook' }, lastOpenedAt: 200 }
const RECIPES: VaultEntry = { name: 'Recipes', room: 'room-recipes', vault: { kind: 'opfs', id: 'recipes' }, lastOpenedAt: 100 }
const DRAFTS: VaultEntry = { name: 'Drafts', room: 'room-drafts', vault: { kind: 'tauri', path: '/vaults/drafts' } }

function host(over: { vaults?: VaultEntry[]; current?: string | null } = {}) {
  const state = {
    vaults: over.vaults ?? [RECIPES, DRAFTS, NOTES, HANDBOOK],
    current: over.current === undefined ? NOTES.room : over.current,
  }
  const switchTo = vi.fn<(entry: VaultEntry) => void>()
  const manage = vi.fn<() => void>()
  const h: VaultSwitchHost = {
    list: () => state.vaults,
    currentRoom: () => state.current,
    switchTo,
    manage,
  }
  return { h, state, switchTo, manage }
}

beforeEach(() => void useMemStorage())
afterEach(() => dropStorage())

describe('the order vaults are offered in', () => {
  it('the open vault first, then the others most recently opened first, never-opened last', () => {
    const vaults = [RECIPES, DRAFTS, NOTES, HANDBOOK]
    expect(switchOrder(vaults, HANDBOOK.room).map((v) => v.name)).toEqual(['Team handbook', 'Notes', 'Recipes', 'Drafts'])
    expect(otherVaults(vaults, HANDBOOK.room).map((v) => v.name)).toEqual(['Notes', 'Recipes', 'Drafts'])
    // The registry's own list is left as it was.
    expect(vaults.map((v) => v.name)).toEqual(['Recipes', 'Drafts', 'Notes', 'Team handbook'])
  })

  it('with no vault open, every vault by recency', () => {
    expect(switchOrder([RECIPES, NOTES], null).map((v) => v.name)).toEqual(['Notes', 'Recipes'])
  })

  it('the previous vault is the most recently opened other one — never one that was not opened here', () => {
    expect(previousVault([RECIPES, DRAFTS, NOTES, HANDBOOK], NOTES.room)?.name).toBe('Team handbook')
    expect(previousVault([NOTES, DRAFTS], NOTES.room)).toBeNull()
    expect(previousVault([NOTES], NOTES.room)).toBeNull()
  })
})

describe('what a row says a vault is', () => {
  it('a folder on this device, with its path only where there is room for one', () => {
    expect(vaultKindText(NOTES)).toBe('Folder on this device')
    expect(vaultKindText(NOTES, { path: true })).toBe('Folder on this device · /vaults/notes')
  })

  it('a browser vault — "on this phone" in the mobile app', () => {
    expect(vaultKindText(HANDBOOK)).toBe('In this browser')
    expect(vaultKindText(HANDBOOK, { mobile: true })).toBe('On this phone')
  })

  it('says "shared with you" for a folder share opened as a vault — and never guesses "on your devices"', () => {
    expect(joinedShare(HANDBOOK)).toBe(false)
    expect(vaultKindText(HANDBOOK)).toBe('In this browser')

    // A device credential or a relay on the entry may be left over from a
    // vault that was unlinked: neither is a reason to say anything.
    setRoomToken(HANDBOOK.room, 'token-1', 'wss://relay.example', 'device')
    expect(vaultKindText(HANDBOOK)).toBe('In this browser')
    expect(vaultKindText({ ...NOTES, relay: { url: 'wss://relay.example', token: 'token-0' } })).toBe('Folder on this device')

    // A folder share's credential, or a remembered share: someone else's folder.
    setRoomToken(RECIPES.room, 'token-2', 'wss://relay.example', 'folder')
    expect(vaultKindText(RECIPES)).toBe('In this browser · shared with you')
    addShare({ link: 'https://app.example/#share', room: DRAFTS.room, label: 'Drafts' })
    expect(vaultKindText(DRAFTS)).toBe('Folder on this device · shared with you')
  })

  it('a memory vault says nothing', () => {
    expect(vaultKindText({ name: 'Scratch', room: 'room-scratch', vault: { kind: 'memory' } })).toBe('')
  })
})

describe('the picker', () => {
  it('lists the open vault first and marked, the rest by recency, and Manage vaults… last', () => {
    const { h } = host()
    expect(vaultPickerRows(h)).toEqual([
      { id: NOTES.room, title: 'Notes', subtitle: 'Folder on this device · /vaults/notes', current: true },
      { id: HANDBOOK.room, title: 'Team handbook', subtitle: 'In this browser' },
      { id: RECIPES.room, title: 'Recipes', subtitle: 'In this browser' },
      { id: DRAFTS.room, title: 'Drafts', subtitle: 'Folder on this device · /vaults/drafts' },
      { id: MANAGE_ROW_ID, title: 'Manage vaults…' },
    ])
  })

  it('a choice goes through the one switch path; the open vault and Manage do not', () => {
    const { h, switchTo, manage } = host()
    pickVault(h, RECIPES.room)
    expect(switchTo).toHaveBeenCalledExactlyOnceWith(RECIPES)
    pickVault(h, NOTES.room) // already open: nothing to boot
    pickVault(h, 'room-gone') // removed while the picker was open
    expect(switchTo).toHaveBeenCalledTimes(1)
    expect(manage).not.toHaveBeenCalled()
    pickVault(h, MANAGE_ROW_ID)
    expect(manage).toHaveBeenCalledTimes(1)
    expect(switchTo).toHaveBeenCalledTimes(1)
  })
})

describe('the commands', () => {
  it('vault.switch opens the picker; vault.last goes back to the previously open vault', () => {
    const { h, switchTo } = host()
    const openPicker = vi.fn<() => void>()
    const [pick, last] = vaultCommands(h, openPicker)
    expect([pick!.id, last!.id]).toEqual(['vault.switch', 'vault.last'])
    expect([pick!.keys, last!.keys]).toEqual([undefined, undefined])
    void pick!.run()
    expect(openPicker).toHaveBeenCalledTimes(1)
    void last!.run()
    expect(switchTo).toHaveBeenCalledExactlyOnceWith(HANDBOOK)
  })

  it('vault.last is the back-and-forth toggle: after the switch it names the vault just left', () => {
    const { h, state, switchTo } = host({ vaults: [NOTES, HANDBOOK, RECIPES] })
    const last = vaultCommands(h, () => {})[1]!
    void last.run()
    expect(switchTo).toHaveBeenLastCalledWith(HANDBOOK)
    // What a successful boot does to the registry: stamps the vault and makes it the open one.
    state.vaults = [NOTES, { ...HANDBOOK, lastOpenedAt: 400 }, RECIPES]
    state.current = HANDBOOK.room
    void last.run()
    expect(switchTo).toHaveBeenLastCalledWith(NOTES)
  })

  it('vault.last after a FAILED switch still names the vault before it: a failure stamps nothing', () => {
    const { h, switchTo } = host({ vaults: [NOTES, HANDBOOK, RECIPES] })
    // Notes is open; a switch to Recipes failed — the registry is unchanged.
    void vaultCommands(h, () => {})[1]!.run()
    expect(switchTo).toHaveBeenLastCalledWith(HANDBOOK)
  })

  it('neither is offered with no vault open, and vault.last not without a vault to go back to', () => {
    const none = vaultCommands(host({ current: null }).h, () => {})
    expect(none.map((c) => c.when?.())).toEqual([false, false])
    const alone = host({ vaults: [NOTES, DRAFTS] })
    const commands = vaultCommands(alone.h, () => {})
    expect(commands.map((c) => c.when?.())).toEqual([true, false])
    void commands[1]!.run()
    expect(alone.switchTo).not.toHaveBeenCalled()
  })

  it('one vault.open:<room> per registered vault — the open one too — named by the vault', () => {
    const { h, switchTo } = host()
    const rows = vaultOpenCommands(h)
    expect(rows.map((c) => [c.id, c.title])).toEqual([
      ['vault.open:room-notes', 'Open vault: Notes'],
      ['vault.open:room-handbook', 'Open vault: Team handbook'],
      ['vault.open:room-recipes', 'Open vault: Recipes'],
      ['vault.open:room-drafts', 'Open vault: Drafts'],
    ])
    void rows[2]!.run()
    expect(switchTo).toHaveBeenCalledExactlyOnceWith(RECIPES)
    // With no vault open they are still there to be bound, and not offered.
    const closed = vaultOpenCommands(host({ current: null }).h)
    expect(closed).toHaveLength(4)
    expect(closed.map((c) => c.when?.())).toEqual([false, false, false, false])
  })

  it('the open vault’s key is listed, can be cleared and takes part in clash detection', () => {
    const { h, switchTo } = host({ vaults: [NOTES, HANDBOOK] })
    const registry = new CommandRegistry(false)
    registry.register({ id: 'nav.search', title: 'Search', keys: 'Mod+Shift+f', run: () => {} })
    registry.addProvider(() => vaultOpenCommands(h), { bindable: true })
    registry.setKeymap({ 'vault.open:room-notes': ['Mod+Shift+f'] })

    const row = registry.bindings().find((b) => b.id === 'vault.open:room-notes')
    expect(row).toMatchObject({ title: 'Open vault: Notes', keys: 'Mod+Shift+f', conflicts: ['Search'] })
    expect(registry.bindings().find((b) => b.id === 'nav.search')?.conflicts).toEqual(['Open vault: Notes'])
    // Pressed while Notes is open, it goes through the one switch path — which shows the open vault.
    void registry.match({ key: 'f', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false })?.run()
    expect(switchTo).toHaveBeenCalledExactlyOnceWith(NOTES)

    registry.setKeymap({ 'vault.open:room-notes': [] })
    expect(registry.bindings().find((b) => b.id === 'vault.open:room-notes')).toMatchObject({ keys: '', conflicts: [] })
  })

  it('as a bindable provider: found in the palette by name, bound from a keymap, and in step with the registry', () => {
    const { h, state, switchTo } = host({ vaults: [NOTES, HANDBOOK] })
    const registry = new CommandRegistry(false)
    registry.addProvider(() => vaultOpenCommands(h), { bindable: true })
    registry.setKeymap({ 'vault.open:room-handbook': ['Mod+Alt+2'], 'vault.open:room-recipes': ['Mod+Alt+3'] })
    const press = (key: string) => registry.match({ key, ctrlKey: true, altKey: true, metaKey: false, shiftKey: false })

    expect(registry.available().map((c) => c.title)).toEqual(['Open vault: Notes', 'Open vault: Team handbook'])
    void press('2')?.run()
    expect(switchTo).toHaveBeenCalledExactlyOnceWith(HANDBOOK)
    // A vault that is not registered has no command, whatever the keymap says…
    expect(press('3')).toBeNull()
    // …until it is: no re-registration, the provider is asked again.
    state.vaults = [NOTES, HANDBOOK, RECIPES]
    expect(press('3')?.id).toBe('vault.open:room-recipes')
    // Renamed: the palette row follows.
    state.vaults = [NOTES, { ...HANDBOOK, name: 'Handbook' }]
    expect(registry.available().map((c) => c.title)).toEqual(['Open vault: Notes', 'Open vault: Handbook'])
    // With no vault open nothing is offered, and the key falls through.
    state.current = null
    expect(registry.available()).toEqual([])
    expect(press('2')).toBeNull()
  })
})
