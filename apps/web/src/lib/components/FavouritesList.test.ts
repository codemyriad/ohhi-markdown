// @vitest-environment jsdom
/**
 * The navigator's favourites (`navigation-shaping` N3): what a row does when
 * it is clicked, what its menu and its keys do, and how a row whose target is
 * not in the file list is drawn. The list's own rules are
 * `favourites.test.ts`'s.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { getLL } from '@ohhi/i18n'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFavourites, type Favourite, type Favourites } from '../favourites.svelte.js'
import { devicePersonalStore } from '../personal-store.js'
import { MemStorage } from '../storage.fixture.js'
import FavouritesList from './FavouritesList.svelte'

afterEach(cleanup)

const t = getLL().web.favourites

const FILES = [
  { path: 'Reading.md', kind: 'text' },
  { path: 'Projects', kind: 'dir' },
  { path: 'Projects/Plan.md', kind: 'text' },
  { path: 'Projects/Board.base', kind: 'text' },
]

async function listOf(...items: Favourite[]): Promise<Favourites> {
  const storage = new MemStorage()
  const favourites = createFavourites({ storeFor: (room) => devicePersonalStore(room, { storage, events: null }) })
  favourites.attach('room-a')
  await Promise.resolve()
  await Promise.resolve()
  for (const item of items) favourites.add(item)
  return favourites
}

async function show(items: Favourite[], files = FILES, selected: string | null = null) {
  const favourites = await listOf(...items)
  const onOpen = vi.fn()
  const onReveal = vi.fn()
  const onNotice = vi.fn()
  const onEmptied = vi.fn()
  render(FavouritesList, { favourites, files, selected, onOpen, onReveal, onNotice, onEmptied })
  return { favourites, onOpen, onReveal, onNotice, onEmptied }
}

const names = (): string[] =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((li) => within(li).getAllByRole('button')[0]!.textContent!.trim())

describe('the favourites list', () => {
  it('is a labelled section holding a list, a note named without its extension', async () => {
    await show([
      { path: 'Reading.md', kind: 'note' },
      { path: 'Projects', kind: 'folder' },
      { path: 'Projects/Board.base', kind: 'note' },
    ])

    expect(screen.getByRole('region', { name: t.heading() })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: t.heading() })).toBeInTheDocument()
    expect(names()).toEqual(['Reading', 'Projects', 'Board'])
    expect(screen.getByTestId('favourite:Projects')).toHaveAttribute('data-kind', 'folder')
  })

  it('opens a note on click, in the background with Mod held, and marks the open one', async () => {
    const { onOpen, onReveal } = await show([{ path: 'Reading.md', kind: 'note' }], FILES, 'Reading.md')
    const row = screen.getByTestId('favourite:Reading.md')

    await fireEvent.click(row)
    await fireEvent.click(row, { ctrlKey: true })

    expect(onOpen.mock.calls).toEqual([
      ['Reading.md', { background: false }],
      ['Reading.md', { background: true }],
    ])
    expect(onReveal).not.toHaveBeenCalled()
    expect(row).toHaveAttribute('aria-current', 'true')
  })

  it('asks the tree to show a folder', async () => {
    const { onOpen, onReveal } = await show([{ path: 'Projects', kind: 'folder' }])

    await fireEvent.click(screen.getByTestId('favourite:Projects'))

    expect(onReveal).toHaveBeenCalledExactlyOnceWith('Projects')
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('keeps a favourite whose target is not in the file list: marked missing, inert, removable', async () => {
    const { favourites, onOpen } = await show([
      { path: 'Shared/Late.md', kind: 'note' },
      { path: 'Reading.md', kind: 'note' },
    ])
    const row = screen.getByTestId('favourite:Shared/Late.md')

    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(row).toHaveTextContent(t.missing())
    expect(screen.getByTestId('favourite:Reading.md')).not.toHaveAttribute('aria-disabled')
    await fireEvent.click(row)
    expect(onOpen).not.toHaveBeenCalled()
    // Still listed: only the person removes it.
    expect(favourites.has('Shared/Late.md')).toBe(true)

    await fireEvent.click(screen.getByRole('button', { name: t.remove_named({ name: 'Late' }) }))
    expect(favourites.has('Shared/Late.md')).toBe(false)
    expect(names()).toEqual(['Reading'])
  })

  it('is no longer missing once its file arrives', async () => {
    const favourites = await listOf({ path: 'Shared/Late.md', kind: 'note' })
    const props = { favourites, selected: null, onOpen: vi.fn(), onReveal: vi.fn() }
    const view = render(FavouritesList, { ...props, files: FILES })
    expect(screen.getByTestId('favourite:Shared/Late.md')).toHaveAttribute('aria-disabled', 'true')

    await view.rerender({ ...props, files: [...FILES, { path: 'Shared/Late.md', kind: 'text' }] })

    expect(screen.getByTestId('favourite:Shared/Late.md')).not.toHaveAttribute('aria-disabled')
  })

  it('has a menu per row — from a right-click and from the keyboard — that removes and reorders', async () => {
    const user = userEvent.setup()
    const { favourites } = await show([
      { path: 'Reading.md', kind: 'note' },
      { path: 'Projects', kind: 'folder' },
      { path: 'Projects/Plan.md', kind: 'note' },
    ])

    // Right-click the middle row: both moves are open to it.
    await fireEvent.contextMenu(screen.getByTestId('favourite:Projects'), { clientX: 40, clientY: 60 })
    expect(screen.getByTestId('favourite-menu:up')).not.toHaveAttribute('aria-disabled')
    await user.click(screen.getByRole('menuitem', { name: t.move_up() }))
    expect(names()).toEqual(['Projects', 'Reading', 'Plan'])
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    // Shift+F10 on what is now the first row: it cannot move further up.
    screen.getByTestId('favourite:Projects').focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByTestId('favourite-menu:up')).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('menuitem', { name: t.move_down() }))
    expect(names()).toEqual(['Reading', 'Projects', 'Plan'])

    await fireEvent.contextMenu(screen.getByTestId('favourite:Reading.md'), { clientX: 40, clientY: 30 })
    await user.click(screen.getByRole('menuitem', { name: t.remove() }))
    expect(favourites.items.map((f) => f.path)).toEqual(['Projects', 'Projects/Plan.md'])
  })

  it('removes the focused row from the list on Delete, and says so', async () => {
    const user = userEvent.setup()
    const { favourites, onNotice } = await show([
      { path: 'Reading.md', kind: 'note' },
      { path: 'Projects', kind: 'folder' },
    ])

    screen.getByTestId('favourite:Reading.md').focus()
    await user.keyboard('{Delete}')

    expect(favourites.items).toEqual([{ path: 'Projects', kind: 'folder' }])
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(t.removed({ name: 'Reading' }))
  })

  it('gives the focus back to the row when its menu is closed with Escape', async () => {
    const user = userEvent.setup()
    await show([
      { path: 'Reading.md', kind: 'note' },
      { path: 'Projects', kind: 'folder' },
    ])
    const row = screen.getByTestId('favourite:Projects')

    row.focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    await waitFor(() => expect(row).toHaveFocus())
  })
})

describe('where the focus goes when a row is removed', () => {
  const THREE: Favourite[] = [
    { path: 'Reading.md', kind: 'note' },
    { path: 'Projects', kind: 'folder' },
    { path: 'Projects/Plan.md', kind: 'note' },
  ]

  it('Delete: to the row that takes its place, else the one before, else the host’s choice', async () => {
    const user = userEvent.setup()
    const { onEmptied } = await show(THREE)

    screen.getByTestId('favourite:Projects').focus()
    await user.keyboard('{Delete}')
    await waitFor(() => expect(screen.getByTestId('favourite:Projects/Plan.md')).toHaveFocus())

    // The last row: nothing after it, so the one before.
    await user.keyboard('{Delete}')
    await waitFor(() => expect(screen.getByTestId('favourite:Reading.md')).toHaveFocus())
    expect(onEmptied).not.toHaveBeenCalled()

    // The only row: the list is about to leave the page.
    await user.keyboard('{Delete}')
    await waitFor(() => expect(onEmptied).toHaveBeenCalledOnce())
  })

  it('the menu’s Remove: to the next row, not to nowhere', async () => {
    const user = userEvent.setup()
    await show(THREE)

    screen.getByTestId('favourite:Reading.md').focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    await user.click(screen.getByRole('menuitem', { name: t.remove() }))

    await waitFor(() => expect(screen.getByTestId('favourite:Projects')).toHaveFocus())
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('a missing row’s remove button: to the next row', async () => {
    const user = userEvent.setup()
    await show([{ path: 'Shared/Late.md', kind: 'note' }, ...THREE])

    await user.click(screen.getByRole('button', { name: t.remove_named({ name: 'Late' }) }))

    await waitFor(() => expect(screen.getByTestId('favourite:Reading.md')).toHaveFocus())
  })
})
