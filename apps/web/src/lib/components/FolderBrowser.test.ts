// @vitest-environment jsdom
import { getLL } from '@ohhi/i18n'
import type { FileRow } from '@ohhi/workspace'
import { cleanup, render, screen, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tick } from 'svelte'
import { resetBrowsePrefForTest } from '../browse-layout.svelte.js'
import { browseLayout } from '../config.js'
import { createFavourites, favouritesContext } from '../favourites.svelte.js'
import { devicePersonalStore } from '../personal-store.js'
import type { Tab } from '../panes.js'
import { fakeViewShell } from '../readouts.fixture.js'
import { dropStorage, MemStorage, useMemStorage } from '../storage.fixture.js'
import { viewShellContext } from '../views.js'
import type { Workspace } from '../workspace.svelte.js'
import FolderBrowser from './FolderBrowser.svelte'

const t = getLL().web.browse

beforeEach(() => useMemStorage())
afterEach(() => {
  cleanup()
  dropStorage()
  resetBrowsePrefForTest()
})

const text = (path: string): FileRow => ({ path, guid: `g:${path}`, kind: 'text' })
const FILES: FileRow[] = [
  text('Welcome.md'),
  text('Projects/Plan.md'),
  text('Projects/Budget.base'),
  text('Projects/Plans/Draft.md'),
  { path: 'Projects/logo.png', guid: 'g:logo', kind: 'binary' },
  { path: 'Projects/Empty', guid: 'g:empty', kind: 'dir' },
  text('Reading/Notes.md'),
]

function setup(folder?: string, files: FileRow[] = FILES) {
  const shell = fakeViewShell()
  const tab = { id: 't1', path: null, view: 'browse', ...(folder === undefined ? {} : { viewArg: folder }) } as Tab
  const view = render(FolderBrowser, {
    props: { workspace: { ui: { files } } as unknown as Workspace, tab },
    context: viewShellContext(shell),
  })
  const testids = (list: string): string[] =>
    [...screen.getByTestId(list).querySelectorAll<HTMLElement>('[data-testid]')].map((el) => el.dataset.testid!)
  return { shell, view, testids, user: userEvent.setup() }
}

describe('the folder browser (navigation-shaping N4)', () => {
  it('at the top: named after the vault, folders first with their note counts, then the notes', () => {
    const { testids } = setup()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Notes')
    expect(testids('browse-folders')).toEqual(['browse-folder:Projects', 'browse-folder:Reading'])
    expect(testids('browse-notes')).toEqual(['browse-note:Welcome.md'])
    const projects = screen.getByTestId('browse-folder:Projects')
    expect(projects).toHaveTextContent('Projects')
    expect(projects).toHaveTextContent(t.note_count({ count: 3 }))
    expect(screen.getByTestId('browse-folder:Reading')).toHaveTextContent(t.note_count({ count: 1 }))
    // Nothing above the top.
    expect(screen.queryByTestId('browse-up')).toBeNull()
  })

  it('inside a folder: the tree’s order, a note without its .md, a collection with its extension, a binary inert', () => {
    const { testids } = setup('Projects')
    expect(screen.getByTestId('browse-title')).toHaveTextContent('Projects')
    expect(testids('browse-folders')).toEqual(['browse-folder:Projects/Empty', 'browse-folder:Projects/Plans'])
    expect(testids('browse-notes')).toEqual([
      'browse-note:Projects/Budget.base',
      'browse-file:Projects/logo.png',
      'browse-note:Projects/Plan.md',
    ])
    expect(screen.getByTestId('browse-note:Projects/Plan.md')).toHaveTextContent(/^Plan$/)
    expect(screen.getByTestId('browse-note:Projects/Budget.base')).toHaveTextContent('Budget.base')
    const binary = screen.getByTestId('browse-file:Projects/logo.png')
    expect(binary.tagName).toBe('DIV')
    expect(binary).toHaveTextContent(getLL().web.tree.not_synced())
  })

  it('a folder goes in place, in this tab; Up goes to the folder around it', async () => {
    const { shell, user } = setup('Projects')
    await user.click(screen.getByTestId('browse-folder:Projects/Plans'))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects/Plans', { tabId: 't1' })
    await user.click(screen.getByRole('button', { name: t.up({ name: 'Notes' }) }))
    expect(shell.browse).toHaveBeenLastCalledWith('', { tabId: 't1' })
  })

  it('a note opens as a tree row opens it; Mod+click in the background', async () => {
    const { shell, user } = setup('Projects')
    await user.click(screen.getByTestId('browse-note:Projects/Plan.md'))
    expect(shell.openPath).toHaveBeenLastCalledWith('Projects/Plan.md', { background: false })
    await user.keyboard('{Control>}')
    await user.click(screen.getByTestId('browse-note:Projects/Budget.base'))
    await user.keyboard('{/Control}')
    expect(shell.openPath).toHaveBeenLastCalledWith('Projects/Budget.base', { background: true })
  })

  it('every entry is a named button the keyboard reaches', async () => {
    const { shell, user } = setup('Reading')
    const note = screen.getByRole('button', { name: 'Notes' })
    note.focus()
    await user.keyboard('{Enter}')
    expect(shell.openPath).toHaveBeenCalledWith('Reading/Notes.md', { background: false })
  })

  it('grid or list: a labelled pair of toggles, the choice kept on the device', async () => {
    const { user, view } = setup()
    const group = screen.getByRole('group', { name: t.layout() })
    const grid = within(group).getByRole('button', { name: t.grid() })
    const list = within(group).getByRole('button', { name: t.list() })
    expect(grid).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('folder-browser').dataset.layout).toBe('grid')
    await user.click(list)
    expect(list).toHaveAttribute('aria-pressed', 'true')
    expect(grid).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('folder-browser').dataset.layout).toBe('list')
    expect(browseLayout()).toBe('list')
    // The next browser opened on this device starts as a list.
    view.unmount()
    setup('Projects')
    expect(screen.getByTestId('folder-browser').dataset.layout).toBe('list')
  })

  it('two browsers share the choice at once, without a remount', async () => {
    const { user } = setup('Projects')
    setup('Reading')
    const [first, second] = screen.getAllByTestId('folder-browser')
    await user.click(within(second!).getByRole('button', { name: t.list() }))
    expect(first!.dataset.layout).toBe('list')
    expect(second!.dataset.layout).toBe('list')
  })

  it('a folder change starts at the top with the keyboard on the folder’s name', async () => {
    const { view, user } = setup('Projects')
    const section = screen.getByTestId('folder-browser')
    section.scrollTop = 240
    const pressed = screen.getByTestId('browse-folder:Projects/Plans')
    await user.click(pressed)
    expect(pressed).toHaveFocus()
    // The shell moves the tab; the button that was pressed goes with its folder.
    await view.rerender({
      workspace: { ui: { files: FILES } } as unknown as Workspace,
      tab: { id: 't1', path: null, view: 'browse', viewArg: 'Projects/Plans' } as Tab,
    })
    await tick()
    const heading = screen.getByRole('heading', { level: 2 })
    expect(heading).toHaveTextContent('Plans')
    expect(heading).toHaveAttribute('tabindex', '-1')
    expect(heading).toHaveFocus()
    expect(section.scrollTop).toBe(0)
  })

  it('a folder change driven from outside (Back in the toolbar) leaves the focus where it is', async () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    const { view } = setup('Projects/Plans')
    outside.focus()
    await view.rerender({
      workspace: { ui: { files: FILES } } as unknown as Workspace,
      tab: { id: 't1', path: null, view: 'browse', viewArg: 'Projects' } as Tab,
    })
    await tick()
    expect(screen.getByTestId('browse-title')).toHaveTextContent('Projects')
    expect(outside).toHaveFocus()
    outside.remove()
  })

  it('an empty folder says so', () => {
    setup('Projects/Empty')
    expect(screen.getByTestId('browse-empty')).toHaveTextContent(t.empty())
    expect(screen.queryByTestId('browse-folders')).toBeNull()
  })

  it('a folder that is no longer there: a missing state with a way up to the nearest one that is', async () => {
    const { shell, user } = setup('Projects/Gone/Deeper')
    const missing = screen.getByTestId('browse-missing')
    expect(missing).toHaveTextContent(t.missing.title())
    expect(missing).toHaveTextContent('Projects/Gone/Deeper')
    await user.click(within(missing).getByRole('button', { name: t.missing.up({ name: 'Projects' }) }))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects', { tabId: 't1' })
  })

  it('follows the file list: a note that arrives is listed', async () => {
    const { view } = setup('Reading')
    expect(screen.queryByTestId('browse-note:Reading/Later.md')).toBeNull()
    await view.rerender({
      workspace: { ui: { files: [...FILES, text('Reading/Later.md')] } } as unknown as Workspace,
      tab: { id: 't1', path: null, view: 'browse', viewArg: 'Reading' } as Tab,
    })
    expect(screen.getByTestId('browse-note:Reading/Later.md')).toBeInTheDocument()
  })
})

describe('the folder browser’s stars (navigation-shaping N3)', () => {
  async function withFavourites() {
    const storage = new MemStorage()
    const favourites = createFavourites({ storeFor: (room) => devicePersonalStore(room, { storage, events: null }) })
    favourites.attach('room-a')
    await Promise.resolve()
    await Promise.resolve()
    const tab = { id: 't1', path: null, view: 'browse', viewArg: 'Projects' } as Tab
    render(FolderBrowser, {
      props: { workspace: { ui: { files: FILES } } as unknown as Workspace, tab },
      context: new Map<symbol, unknown>([...viewShellContext(fakeViewShell()), ...favouritesContext(favourites)]),
    })
    return { favourites, user: userEvent.setup() }
  }

  it('a folder and a note are added to the favourites from their cards, and taken out again', async () => {
    const { favourites, user } = await withFavourites()
    const f = getLL().web.favourites

    const folder = screen.getByTestId('browse-favourite:Projects/Plans')
    expect(folder).toHaveAccessibleName(f.add_named({ name: 'Plans' }))
    expect(folder).toHaveAttribute('aria-pressed', 'false')
    await user.click(folder)
    expect(favourites.items).toEqual([{ path: 'Projects/Plans', kind: 'folder' }])
    expect(screen.getByTestId('browse-favourite:Projects/Plans')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('browse-favourite:Projects/Plans')).toHaveAccessibleName(f.remove_named({ name: 'Plans' }))

    await user.click(screen.getByTestId('browse-favourite:Projects/Plan.md'))
    expect(favourites.items).toEqual([
      { path: 'Projects/Plans', kind: 'folder' },
      { path: 'Projects/Plan.md', kind: 'note' },
    ])

    await user.click(screen.getByTestId('browse-favourite:Projects/Plans'))
    expect(favourites.has('Projects/Plans')).toBe(false)
  })

  it('a file that is not a note has no star, and no card has one where the shell keeps no favourites', async () => {
    await withFavourites()
    expect(screen.queryByTestId('browse-favourite:Projects/logo.png')).toBeNull()
    cleanup()
    setup('Projects')
    expect(screen.queryByTestId('browse-favourite:Projects/Plans')).toBeNull()
  })
})
