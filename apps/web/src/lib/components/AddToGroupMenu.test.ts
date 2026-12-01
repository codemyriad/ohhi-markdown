// @vitest-environment jsdom
/**
 * The picker behind `group.add-tab` (`navigation-shaping` N2): a real menu of
 * the groups a tab could join, which answers exactly once — with a group, or
 * with nothing when it is dismissed.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/svelte'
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
const OPTIONS = [group('g1', 'Research', 3), group('g2', '', 5)]

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

/**
 * Mounted the way the shell mounts it: the answer is what takes the menu off
 * the page (`group-ui` clears the request), trigger and all.
 */
function show(onPick: (id: string | null) => void, focusAfter?: () => HTMLElement | null): void {
  const { unmount } = render(AddToGroupMenu, {
    options: OPTIONS,
    name: 'ideas',
    at: { x: 10, y: 20 },
    onPick: (id: string | null) => {
      onPick(id)
      queueMicrotask(unmount)
    },
    focusAfter,
  })
}

/** A focusable stand-in for something on the page: a tab, the editor. */
function button(label: string): HTMLButtonElement {
  const el = document.createElement('button')
  el.textContent = label
  document.body.append(el)
  return el
}

describe('AddToGroupMenu', () => {
  it('lists the candidate groups in a menu named after the tab being placed', async () => {
    show(() => {})
    const menu = await screen.findByRole('menu')
    expect(menu).toBeInTheDocument()
    expect(screen.getByRole('group', { name: t.add_menu.heading() })).toBeInTheDocument()
    // A group with no name yet is listed by the label its chip prints.
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent?.trim())).toEqual([
      'Research',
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

  it('hands the keyboard to the placed tab once it has answered', async () => {
    const user = userEvent.setup()
    // The tab is rebuilt when it joins a group, so the host is asked for it
    // only after the answer — this one does not exist until then.
    let tab: HTMLButtonElement | null = null
    show(
      () => {
        tab = button('ideas')
      },
      () => tab
    )
    await screen.findByRole('menu')
    await user.click(screen.getByTestId('group-add:g1'))
    await waitFor(() => expect(document.activeElement).toBe(tab))
  })

  it('gives focus to the tab when dismissed too, never to the body', async () => {
    const user = userEvent.setup()
    const tab = button('ideas')
    show(
      () => {},
      () => tab
    )
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(document.activeElement).toBe(tab))
  })

  it('falls back to whoever held focus at mount, unless that element is gone', async () => {
    const user = userEvent.setup()
    // No strip, no editor to name: the opener is the next best place.
    const opener = button('opener')
    opener.focus()
    show(() => {})
    await screen.findByRole('menu')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(document.activeElement).toBe(opener))

    // The palette's input is the usual opener, and it is unmounted by the time
    // the menu answers: focusing it would be focusing nothing.
    const gone = button('palette input')
    gone.focus()
    const focus = vi.spyOn(gone, 'focus')
    show(() => {})
    await screen.findByRole('menu')
    gone.remove()
    await user.keyboard('{Escape}')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(focus).not.toHaveBeenCalled()
  })
})
