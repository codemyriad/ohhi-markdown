// @vitest-environment jsdom
/**
 * The picker behind `group.add-tab` (`navigation-shaping` N2): a real menu of
 * the groups a tab could join, which answers exactly once — with a group, or
 * with nothing when it is dismissed.
 */
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import type { Group } from '../panes.js'
import AddToGroupMenu from './AddToGroupMenu.svelte'

const t = getLL().web.groups

const group = (id: string, name: string, color: Group['color']): Group => ({
  id,
  name,
  color,
  collapsed: false,
  tabIds: [],
  lastActive: 0,
})
const OPTIONS = [group('g1', 'Edible', 3), group('g2', '', 5)]

afterEach(cleanup)

function show(onPick: (id: string | null) => void): void {
  render(AddToGroupMenu, { options: OPTIONS, name: 'ideas', at: { x: 10, y: 20 }, onPick })
}

describe('AddToGroupMenu', () => {
  it('lists the candidate groups in a menu named after the tab being placed', async () => {
    show(() => {})
    const menu = await screen.findByRole('menu')
    expect(menu).toBeInTheDocument()
    expect(screen.getByRole('group', { name: t.add_menu.heading() })).toBeInTheDocument()
    // A group with no name yet is listed by the label its chip prints.
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent?.trim())).toEqual([
      'Edible',
      t.untitled(),
    ])
    expect(screen.getByLabelText(t.add_menu.label({ name: 'ideas' }))).toBeInTheDocument()
  })

  it('answers with the group that was picked', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    show(onPick)
    await screen.findByRole('menu')
    await user.click(screen.getByTestId('group-add:g2'))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith('g2')
  })

  it('answers with nothing when it is dismissed', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    show(onPick)
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith(null)
  })
})
