// @vitest-environment jsdom
/**
 * The navigator and the favourites (navigation-shaping N3): the wiring only
 * this host has — the tree's two menu items reach the list and never the file
 * operations, the section is there only while the list holds something, a
 * folder's row asks the tree to show it, and the focus has somewhere to go
 * when the last row leaves.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import { createFavourites, type Favourites } from '../favourites.svelte.js'
import type { Navigation } from '../navigation.svelte.js'
import { fakeViewShell } from '../readouts.fixture.js'
import { viewShellContext, type ViewShell } from '../views.js'
import { devicePersonalStore } from '../personal-store.js'
import type { ShellLayout } from '../shell-layout.svelte.js'
import { dropStorage, MemStorage, useMemStorage } from '../storage.fixture.js'
import type { Workspace } from '../workspace.svelte.js'
import Navigator from './Navigator.svelte'

const t = getLL().web.favourites

beforeEach(() => void useMemStorage())
afterEach(() => {
  cleanup()
  dropStorage()
})

async function setup(withFavourites = true, shell?: ViewShell) {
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
  const layout = {
    treeWidth: 280,
    treeOpen: true,
    revealDir: null as { path: string } | null,
    pinsHonoured: true,
    ownSpec: { regions: { navigator: 'column' } },
    pinned: () => false,
    unpin: vi.fn(),
    commitTreeWidth: vi.fn(),
  }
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
    expect(layout.revealDir).toEqual({ path: 'notes' })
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
