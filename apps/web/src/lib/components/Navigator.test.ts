// @vitest-environment jsdom
/**
 * The navigator and the favourites (navigation-shaping N3): the wiring only
 * this host has — the tree's two menu items reach the list and never the file
 * operations, the section is there only while the list holds something, a
 * folder's row asks the tree to show it, and the focus has somewhere to go
 * when the last row leaves.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import { loadConfig, navigatorFolder, navigatorView, setNavigatorView } from '../config.js'
import { createFavourites, type Favourites } from '../favourites.svelte.js'
import { filesView, resetFilesViewForTest, switchFilesView } from '../navigator-view.svelte.js'
import type { Navigation } from '../navigation.svelte.js'
import { fakeViewShell } from '../readouts.fixture.js'
import { viewShellContext, type ViewShell } from '../views.js'
import { devicePersonalStore } from '../personal-store.js'
import type { RevealAsk, ShellLayout } from '../shell-layout.svelte.js'
import { dropStorage, MemStorage, useMemStorage } from '../storage.fixture.js'
import type { Workspace } from '../workspace.svelte.js'
import Navigator from './Navigator.svelte'

const t = getLL().web.favourites

beforeEach(() => void useMemStorage())
afterEach(() => {
  cleanup()
  dropStorage()
  resetFilesViewForTest()
})

/**
 * The layout as the navigator reads it. One object outlives the navigators
 * drawn over it (the drawer closing and reopening), as the real one does.
 */
function fakeLayout(revealDir: RevealAsk | null = null) {
  return {
    treeWidth: 280,
    treeOpen: true,
    revealDir,
    askReveal(path: string, kind: RevealAsk['kind']) {
      this.revealDir = { path, room: 'room-a', kind }
    },
    pinsHonoured: true,
    ownSpec: { regions: { navigator: 'column' } },
    pinned: () => false,
    unpin: vi.fn(),
    commitTreeWidth: vi.fn(),
  }
}
const ask = (path: string, kind: RevealAsk['kind'] = 'show', room = 'room-a'): RevealAsk => ({ path, room, kind })

async function setup(withFavourites = true, shell?: ViewShell, layout = fakeLayout()) {
  const storage = new MemStorage()
  let favourites: Favourites | undefined
  if (withFavourites) {
    favourites = createFavourites({ storeFor: (room) => devicePersonalStore(room, { storage, events: null }) })
    favourites.attach('room-a')
    await Promise.resolve()
    await Promise.resolve()
  }
  const flash = vi.fn()
  const workspace = {
    room: 'room-a',
    user: { name: 'someone' },
    flash,
    ui: {
      files: [
        { path: 'notes', guid: 'g-dir', kind: 'dir' },
        { path: 'notes/welcome.md', guid: 'g-welcome', kind: 'text' },
        { path: 'notes/deep/plan.md', guid: 'g-plan', kind: 'text' },
        { path: 'todo.md', guid: 'g-todo', kind: 'text' },
      ],
      records: {},
      mounts: [],
      linked: false,
      presenceByRoom: {},
      presenceByPath: {},
      events: [],
      selectedPath: null,
    },
  } as unknown as Workspace
  const nav = { registry: { binding: () => '' }, open: vi.fn() } as unknown as Navigation
  const onOp = vi.fn()
  const onOpen = vi.fn()
  render(Navigator, {
    props: {
      workspace,
      nav,
      layout: layout as unknown as ShellLayout,
      vaults: [],
      vaultName: 'Vault',
      onOpen,
      onOp,
      onSwitch: vi.fn(),
      onManage: vi.fn(),
      onSettings: vi.fn(),
      favourites,
    },
    ...(shell ? { context: viewShellContext(shell) } : {}),
  })
  return { favourites, flash, layout, onOp, onOpen }
}

async function treeMenu(testid: string, item: string): Promise<void> {
  await fireEvent.contextMenu(screen.getByTestId(testid), { clientX: 10, clientY: 10 })
  await fireEvent.click(screen.getByTestId(`tree-menu:${item}`))
}

describe('the navigator and the favourites', () => {
  it('draws no section until there is a favourite; the tree’s menu adds one and takes it out again', async () => {
    const { favourites, onOp } = await setup()
    expect(screen.queryByTestId('favourites')).not.toBeInTheDocument()

    await treeMenu('file-item:notes/welcome.md', 'favourite-add')
    await treeMenu('dir-item:notes', 'favourite-add')

    expect(favourites!.items).toEqual([
      { path: 'notes/welcome.md', kind: 'note' },
      { path: 'notes', kind: 'folder' },
    ])
    expect(await screen.findByRole('region', { name: t.heading() })).toBeInTheDocument()
    expect(screen.getByTestId('favourite:notes/welcome.md')).toHaveTextContent('welcome')

    await treeMenu('file-item:notes/welcome.md', 'favourite-remove')
    await treeMenu('dir-item:notes', 'favourite-remove')

    expect(favourites!.items).toEqual([])
    await waitFor(() => expect(screen.queryByTestId('favourites')).not.toBeInTheDocument())
    // A favourite is this column's list, never a file operation.
    expect(onOp).not.toHaveBeenCalled()
  })

  it('still hands every other tree op to the host', async () => {
    const { onOp } = await setup()

    await treeMenu('file-item:notes/welcome.md', 'rename')

    expect(onOp).toHaveBeenCalledExactlyOnceWith({ type: 'rename', path: 'notes/welcome.md', kind: 'text' })
  })

  it('has neither the section nor the menu items when it is handed no favourites', async () => {
    await setup(false)

    await fireEvent.contextMenu(screen.getByTestId('file-item:notes/welcome.md'), { clientX: 10, clientY: 10 })

    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:favourite-add')).not.toBeInTheDocument()
    expect(screen.queryByTestId('favourites')).not.toBeInTheDocument()
  })

  it('a note’s row opens it; a folder’s row asks the tree to show the folder', async () => {
    const { favourites, layout, onOpen } = await setup()
    favourites!.add({ path: 'notes/welcome.md', kind: 'note' })
    favourites!.add({ path: 'notes', kind: 'folder' })

    await fireEvent.click(await screen.findByTestId('favourite:notes/welcome.md'))
    await fireEvent.click(screen.getByTestId('favourite:notes'))

    expect(onOpen).toHaveBeenCalledExactlyOnceWith('notes/welcome.md', { background: false })
    expect(layout.revealDir).toEqual({ path: 'notes', room: 'room-a', kind: 'show' })
  })

  it('Delete on the last favourite says what happened and puts the focus on the tree’s first row', async () => {
    const user = userEvent.setup()
    const { favourites, flash } = await setup()
    favourites!.add({ path: 'notes/welcome.md', kind: 'note' })

    ;(await screen.findByTestId('favourite:notes/welcome.md')).focus()
    await user.keyboard('{Delete}')

    expect(favourites!.items).toEqual([])
    expect(flash).toHaveBeenCalledExactlyOnceWith({ level: 'info', text: t.removed({ name: 'welcome' }) })
    await waitFor(() => expect(screen.getByTestId('dir-item:notes')).toHaveFocus())
    expect(screen.queryByTestId('favourites')).not.toBeInTheDocument()
  })
})

describe('the navigator and the folder browser (navigation-shaping N5)', () => {
  it('the tree’s Browse button and a folder’s menu open the browser, never a file operation', async () => {
    const shell = fakeViewShell()
    const { onOp } = await setup(true, shell)
    const tree = getLL().web.tree

    // Nothing is the New-note target yet: the button means the top of the vault.
    await fireEvent.click(screen.getByRole('button', { name: tree.browse() }))
    expect(shell.browse).toHaveBeenLastCalledWith('')

    await treeMenu('dir-item:notes', 'browse')
    expect(shell.browse).toHaveBeenLastCalledWith('notes')
    expect(onOp).not.toHaveBeenCalled()
  })

  it('has neither door in a layout that does not offer the browser, or with no shell to open it', async () => {
    await setup(true, fakeViewShell(0, { offersView: () => false }))
    expect(screen.queryByTestId('tree-browse')).not.toBeInTheDocument()
    await fireEvent.contextMenu(screen.getByTestId('dir-item:notes'), { clientX: 10, clientY: 10 })
    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:browse')).not.toBeInTheDocument()

    cleanup()
    await setup()
    expect(screen.queryByTestId('tree-browse')).not.toBeInTheDocument()
  })
})

describe('the navigator’s two views of Files (navigation-shaping N8)', () => {
  const tree = getLL().web.tree
  const pressed = (view: 'tree' | 'list'): string | null =>
    screen.getByTestId(`files-view:${view}`).getAttribute('aria-pressed')

  it('draws the tree until the switch is pressed, and the tree is all there with it', async () => {
    await setup()
    expect(screen.getByTestId('navigator-files')).toHaveAttribute('data-view', 'tree')
    expect(screen.queryByTestId('folder-list')).not.toBeInTheDocument()

    // The tree as it was: its landmark, its rows, every control of its header.
    const nav = screen.getByRole('navigation', { name: tree.files() })
    expect(nav).toBe(screen.getByTestId('file-tree'))
    expect(screen.getByRole('tree', { name: tree.root_label() })).toBeInTheDocument()
    expect(screen.getAllByRole('treeitem').map((el) => el.dataset.testid)).toEqual([
      'dir-item:notes',
      'dir-item:notes/deep',
      'file-item:notes/welcome.md',
      'file-item:todo.md',
    ])
    for (const id of ['new-file', 'new-folder', 'collapse-all', 'tree-filter']) {
      expect(within(nav).getByTestId(id)).toBeInTheDocument()
    }
    expect(screen.getByTestId('dir-item:notes')).toHaveAttribute('draggable', 'true')

    // The switch: a named pair in the header, the view on show pressed.
    const pair = within(nav).getByRole('group', { name: tree.view.label() })
    expect(within(pair).getAllByRole('button').map((el) => el.getAttribute('aria-label'))).toEqual([
      tree.view.tree(),
      tree.view.list(),
    ])
    expect(pressed('tree')).toBe('true')
    expect(pressed('list')).toBe('false')
  })

  it('the switch swaps the view, keeps the keyboard on the switch, and the device remembers', async () => {
    const user = userEvent.setup()
    await setup()

    await user.click(screen.getByRole('button', { name: tree.view.list() }))
    expect(screen.getByTestId('navigator-files')).toHaveAttribute('data-view', 'list')
    expect(screen.getByTestId('folder-list')).toBeInTheDocument()
    expect(screen.queryByTestId('file-tree')).not.toBeInTheDocument()
    expect(pressed('list')).toBe('true')
    expect(pressed('tree')).toBe('false')
    await waitFor(() => expect(screen.getByTestId('files-view:list')).toHaveFocus())
    expect(navigatorView()).toBe('list')

    await user.click(screen.getByRole('button', { name: tree.view.tree() }))
    expect(screen.getByTestId('file-tree')).toBeInTheDocument()
    expect(screen.queryByTestId('folder-list')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('files-view:tree')).toHaveFocus())
    expect(navigatorView()).toBe('tree')
  })

  it('comes up in the view the device was left in, on the folder it was left on', async () => {
    setNavigatorView('list')
    filesView.setFolder('room-a', 'notes')
    resetFilesViewForTest()

    await setup()
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', 'notes')
    expect(screen.getByTestId('folder-list-title')).toHaveTextContent('notes')
    // The top of the vault is called what the vault is.
    expect(screen.getByTestId('folder-list-level:')).toHaveTextContent('Vault')
  })

  it('in the list a note opens through the host, and the star and Browse stay this column’s', async () => {
    const shell = fakeViewShell()
    setNavigatorView('list')
    const { favourites, onOp, onOpen } = await setup(true, shell)

    await fireEvent.click(screen.getByTestId('list-note:todo.md'))
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('todo.md', { background: false })

    await fireEvent.click(screen.getByTestId('list-favourite:notes'))
    expect(favourites!.items).toEqual([{ path: 'notes', kind: 'folder' }])
    await fireEvent.contextMenu(screen.getByTestId('list-folder:notes'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:browse'))
    expect(shell.browse).toHaveBeenLastCalledWith('notes')
    expect(onOp).not.toHaveBeenCalled()

    // Every other op goes to the host, as the tree's do.
    await fireEvent.contextMenu(screen.getByTestId('list-folder:notes'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:rename'))
    await fireEvent.click(screen.getByTestId('new-file'))
    expect(onOp.mock.calls).toEqual([[{ type: 'rename', path: 'notes', kind: 'dir' }], [{ type: 'new-file', dir: '' }]])
  })

  it('a folder the navigator is asked to show is listed, once: the list is not put back there later', async () => {
    setNavigatorView('list')
    const layout = fakeLayout(ask('notes/deep'))
    await setup(true, undefined, layout)
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', 'notes/deep')
    expect(navigatorFolder('room-a')).toBe('notes/deep')
    // Answered, so taken back.
    expect(layout.revealDir).toBeNull()

    // The person moves on; the navigator is drawn anew (the drawer reopening) over the same layout.
    await fireEvent.click(screen.getByTestId('folder-list-level:'))
    cleanup()
    await setup(true, undefined, layout)
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', '')
  })

  it('an ask answered by the tree is not replayed: not by the list, and not by the tree drawn again', async () => {
    const user = userEvent.setup()
    const layout = fakeLayout(ask('notes/deep'))
    await setup(true, undefined, layout)
    // The tree answered: unfolded to it, and it is where New note creates.
    expect(screen.getByTestId('dir-item:notes/deep')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: tree.new_note_in({ dir: 'notes/deep' }) })).toBeInTheDocument()
    expect(layout.revealDir).toBeNull()

    // The person folds it and picks the vault root again.
    await user.click(screen.getByTestId('dir-item:notes/deep'))
    await user.click(screen.getByTestId('tree-root'))
    expect(screen.getByTestId('dir-item:notes/deep')).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getByTestId('files-view:list'))
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', '')
    await user.click(screen.getByTestId('files-view:tree'))
    expect(screen.getByTestId('dir-item:notes/deep')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: tree.new_note() })).toBeInTheDocument()
  })

  it('an ask made in another vault is dropped: neither view answers it, and nothing is written for this vault', async () => {
    setNavigatorView('list')
    const layout = fakeLayout(ask('notes/deep', 'show', 'room-other'))
    await setup(true, undefined, layout)
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', '')
    expect(loadConfig().navigator?.folders ?? {}).toEqual({})
    expect(layout.revealDir).toBeNull()

    cleanup()
    setNavigatorView('tree')
    resetFilesViewForTest()
    await setup(true, undefined, fakeLayout(ask('notes/deep', 'show', 'room-other')))
    expect(screen.getByTestId('dir-item:notes/deep')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: tree.new_note() })).toBeInTheDocument()
  })

  it('a folder just made does not move the list: it stays on the folder it was made in, the new row in view', async () => {
    setNavigatorView('list')
    filesView.setFolder('room-a', 'notes')
    const layout = fakeLayout(ask('notes/deep', 'created'))
    await setup(true, undefined, layout)
    expect(screen.getByTestId('folder-list')).toHaveAttribute('data-folder', 'notes')
    expect(navigatorFolder('room-a')).toBe('notes')
    expect(layout.revealDir).toBeNull()
    await waitFor(() => expect(screen.getByTestId('list-folder:notes/deep')).toHaveFocus())

    // The tree's answer to the same ask is what it was: the new folder shown, and the New-note target.
    cleanup()
    setNavigatorView('tree')
    resetFilesViewForTest()
    await setup(true, undefined, fakeLayout(ask('notes/deep', 'created')))
    expect(screen.getByRole('button', { name: tree.new_note_in({ dir: 'notes/deep' }) })).toBeInTheDocument()
  })

  it('one switch for the toggle and the command: run over a tree row, the keyboard lands on the new view’s toggle', async () => {
    await setup()
    screen.getByTestId('file-item:todo.md').focus()
    await switchFilesView()
    expect(screen.getByTestId('folder-list')).toBeInTheDocument()
    expect(screen.getByTestId('files-view:list')).toHaveFocus()

    screen.getByTestId('list-note:todo.md').focus()
    await switchFilesView('tree')
    expect(screen.getByTestId('files-view:tree')).toHaveFocus()

    // A focus that was somewhere else stays there.
    screen.getByTestId('open-settings').focus()
    await switchFilesView()
    expect(screen.getByTestId('folder-list')).toBeInTheDocument()
    expect(screen.getByTestId('open-settings')).toHaveFocus()
  })

  it('with the last favourite gone, the focus goes to the list’s first row', async () => {
    const user = userEvent.setup()
    setNavigatorView('list')
    const { favourites } = await setup()
    favourites!.add({ path: 'todo.md', kind: 'note' })

    ;(await screen.findByTestId('favourite:todo.md')).focus()
    await user.keyboard('{Delete}')

    await waitFor(() => expect(screen.getByTestId('list-folder:notes')).toHaveFocus())
  })
})
