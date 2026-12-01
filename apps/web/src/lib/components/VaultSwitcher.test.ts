// @vitest-environment jsdom
/**
 * The navigator's vault menu: the rows the picker offers (`vault-switch.ts`,
 * `navigation-shaping` N7), in the picker's order, each saying what the vault
 * is — and a choice handed to the host's one switch path.
 */
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VaultEntry } from '../config.js'
import { dropStorage, useMemStorage } from '../storage.fixture.js'
import VaultSwitcher from './VaultSwitcher.svelte'

const NOTES: VaultEntry = { name: 'Notes', room: 'room-notes', vault: { kind: 'tauri', path: '/vaults/notes' }, lastOpenedAt: 300 }
const HANDBOOK: VaultEntry = { name: 'Team handbook', room: 'room-handbook', vault: { kind: 'opfs', id: 'handbook' }, lastOpenedAt: 100 }
const RECIPES: VaultEntry = { name: 'Recipes', room: 'room-recipes', vault: { kind: 'tauri', path: '/vaults/recipes' }, lastOpenedAt: 200 }

beforeEach(() => void useMemStorage())
afterEach(() => {
  cleanup()
  dropStorage()
})

const text = (el: HTMLElement): string => el.textContent?.replace(/\s+/g, ' ').trim() ?? ''

describe('VaultSwitcher', () => {
  it('names the open vault on its trigger and lists the others, most recently opened first, with what each is', async () => {
    const user = userEvent.setup()
    render(VaultSwitcher, {
      current: { room: NOTES.room, name: NOTES.name },
      vaults: [HANDBOOK, NOTES, RECIPES],
      onSwitch: () => {},
      onManage: () => {},
    })
    const trigger = screen.getByTestId('vault-switcher')
    expect(text(trigger)).toBe('Notes')
    await user.click(trigger)
    await screen.findByRole('menu')
    expect(screen.getAllByRole('menuitem').map(text)).toEqual([
      'Recipes Folder on this device',
      'Team handbook In this browser',
      'Manage vaults…',
    ])
  })

  it('a row switches through the host; Manage vaults… opens the manager', async () => {
    const user = userEvent.setup()
    const onSwitch = vi.fn<(entry: VaultEntry) => void>()
    const onManage = vi.fn<() => void>()
    render(VaultSwitcher, { current: { room: NOTES.room, name: NOTES.name }, vaults: [HANDBOOK, NOTES, RECIPES], onSwitch, onManage })

    await user.click(screen.getByTestId('vault-switcher'))
    await user.click(await screen.findByTestId('switch-vault:room-handbook'))
    expect(onSwitch).toHaveBeenCalledExactlyOnceWith(HANDBOOK)

    await user.click(screen.getByTestId('vault-switcher'))
    await user.click(await screen.findByTestId('manage-vaults'))
    expect(onManage).toHaveBeenCalledTimes(1)
  })
})
