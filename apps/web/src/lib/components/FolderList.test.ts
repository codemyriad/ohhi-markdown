// @vitest-environment jsdom
/**
 * The navigator's one-folder list (`navigation-shaping` N8): one folder's
 * sub-folders and files in the folder browser's order, moved through by its
 * own controls only (D10), with the tree's menu, marks and ops on its rows.
 */
import { getLL } from '@ohhi/i18n'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navigatorFolder } from '../config.js'
import { filesView, resetFilesViewForTest } from '../navigator-view.svelte.js'
import { dropStorage, useMemStorage } from '../storage.fixture.js'
import type { FileRow, MountInfo } from '../workspace.svelte.js'
import FileTree from './FileTree.svelte'
import FolderList from './FolderList.svelte'

const t = getLL().web.tree
const b = getLL().web.browse
const f = getLL().web.favourites

beforeEach(() => void useMemStorage())
afterEach(() => {
  cleanup()
  dropStorage()
  resetFilesViewForTest()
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
const ROOM = 'room-a'

const mount = (path: string, over: Partial<MountInfo> = {}): MountInfo =>
  ({ path, room: `room:${path}`, provenance: 'carved', link: null, status: 'active', foreign: false, ...over }) as MountInfo

function setup(over: Record<string, unknown> = {}, folder?: string) {
  if (folder !== undefined) filesView.setFolder(ROOM, folder)
  const onSelect = vi.fn()
  const onOp = vi.fn()
  const onNotice = vi.fn()
  const view = render(FolderList, {
    files: FILES,
    records: {},
    selected: null,
    vaultKey: ROOM,
    vaultName: 'Notes',
    mounts: [],
    rootShared: false,
    onSelect,
    onOp,
    onNotice,
    ...over,
  } as never)
  return { view, onSelect, onOp, onNotice, user: userEvent.setup() }
}

/** The rows on show, in order, by testid. */
const rows = (): string[] =>
  [...screen.getByTestId('folder-list-rows').querySelectorAll<HTMLElement>('li > [data-testid]')]
    .map((el) => el.dataset.testid!)
    .filter((id) => /^list-(folder|note|file):/.test(id))
const listed = (): string | undefined => screen.getByTestId('folder-list').dataset.folder
const title = (): HTMLElement => screen.getByTestId('folder-list-title')

describe('the one-folder list: what it shows', () => {
  it('at the top: named after the vault, folders with their note counts and a chevron, then the notes; nothing above', () => {
    setup()
    expect(title()).toHaveTextContent('Notes')
    expect(rows()).toEqual(['list-folder:Projects', 'list-folder:Reading', 'list-note:Welcome.md'])
    const projects = screen.getByTestId('list-folder:Projects')
    expect(projects).toHaveTextContent('Projects')
    expect(screen.getByTestId('list-count:Projects')).toHaveTextContent(b.note_count({ count: 3 }))
    expect(screen.getByTestId('list-count:Reading')).toHaveTextContent(b.note_count({ count: 1 }))
    expect(projects.querySelector('svg')).not.toBeNull()
    expect(screen.queryByTestId('folder-list-up')).toBeNull()
    expect(screen.queryByTestId('folder-list-path')).toBeNull()
  })

  it('inside a folder: the folder browser’s order, a note without its .md, a binary listed and inert', () => {
    setup({}, 'Projects')
    expect(title()).toHaveTextContent('Projects')
    expect(rows()).toEqual([
      'list-folder:Projects/Empty',
      'list-folder:Projects/Plans',
      'list-note:Projects/Budget.base',
      'list-file:Projects/logo.png',
      'list-note:Projects/Plan.md',
    ])
    expect(screen.getByTestId('list-note:Projects/Plan.md')).toHaveTextContent(/^Plan$/)
    const binary = screen.getByTestId('list-file:Projects/logo.png')
    expect(binary.tagName).toBe('DIV')
    expect(binary).toHaveTextContent(t.not_synced())
  })

  it('is a plain list of buttons under one landmark: no tree roles, nothing draggable, no filter', () => {
    setup({}, 'Projects')
    expect(screen.getByRole('navigation', { name: t.files() })).toBe(screen.getByTestId('folder-list'))
    const list = screen.getByRole('list', { name: t.list.contents({ name: 'Projects' }) })
    expect(list.tagName).toBe('UL')
    expect(document.querySelector('[role="tree"], [role="treeitem"]')).toBeNull()
    expect(document.querySelector('[draggable="true"]')).toBeNull()
    expect(screen.queryByTestId('tree-filter')).toBeNull()
    expect(screen.queryByTestId('collapse-all')).toBeNull()
    for (const id of ['list-folder:Projects/Plans', 'list-note:Projects/Plan.md']) {
      expect(screen.getByTestId(id).tagName).toBe('BUTTON')
    }
    // Rows are the scale's, like the tree's.
    expect(screen.getByTestId('list-folder:Projects/Plans').closest('li')).toHaveClass('h-ed-row')
  })

  it('says so when a folder holds nothing', () => {
    setup({}, 'Projects/Empty')
    expect(rows()).toEqual([])
    expect(screen.getByTestId('folder-list-empty')).toHaveTextContent(b.empty())
  })
})

describe('the one-folder list: moving', () => {
  it('a folder’s row lists that folder in place and the keyboard lands on its name; Up goes back out', async () => {
    const { user } = setup()
    await user.click(screen.getByTestId('list-folder:Projects'))
    expect(listed()).toBe('Projects')
    expect(title()).toHaveTextContent('Projects')
    expect(title()).toHaveFocus()

    await user.click(screen.getByTestId('list-folder:Projects/Plans'))
    expect(listed()).toBe('Projects/Plans')
    expect(rows()).toEqual(['list-note:Projects/Plans/Draft.md'])

    // Up keeps the keyboard while there is another Up to press; at the top it goes to the name.
    await user.click(screen.getByRole('button', { name: b.up({ name: 'Projects' }) }))
    expect(listed()).toBe('Projects')
    expect(screen.getByTestId('folder-list-up')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(listed()).toBe('')
    expect(screen.queryByTestId('folder-list-up')).toBeNull()
    expect(title()).toHaveFocus()
  })

  it('takes no focus for a move the person did not make here: files arriving, a folder gone, another surface', async () => {
    const { view } = setup({ files: [] }, 'Projects/Plans')
    expect(listed()).toBe('')
    // The files arrive after launch and the remembered folder is applied.
    await view.rerender({ files: FILES })
    await tick()
    expect(listed()).toBe('Projects/Plans')
    expect(document.body).toHaveFocus()

    // The folder is deleted under it.
    await view.rerender({ files: FILES.filter((row) => !row.path.startsWith('Projects/Plans')) })
    await tick()
    expect(listed()).toBe('Projects')
    expect(document.body).toHaveFocus()

    // A command or a favourite moves it while the keyboard is in the list: it stays on its row.
    screen.getByTestId('list-note:Projects/Plan.md').focus()
    filesView.setFolder(ROOM, '')
    await tick()
    expect(listed()).toBe('')
    expect(title()).not.toHaveFocus()
  })

  it('the target button keeps the keyboard when it moves the list', async () => {
    const { user } = setup({ selected: 'Reading/Notes.md' }, 'Projects')
    await user.click(screen.getByTestId('folder-list-locate'))
    expect(listed()).toBe('Reading')
    expect(screen.getByTestId('folder-list-locate')).toHaveFocus()
  })

  it('the path line names every level above, the vault first, and each one goes there', async () => {
    const { user } = setup({}, 'Projects/Plans')
    const path = screen.getByRole('list', { name: t.list.path({ name: 'Plans' }) })
    expect(within(path).getAllByRole('button').map((el) => el.textContent?.trim())).toEqual(['Notes', 'Projects'])

    await user.click(within(path).getByRole('button', { name: 'Projects' }))
    expect(listed()).toBe('Projects')
    expect(
      within(screen.getByTestId('folder-list-path'))
        .getAllByRole('button')
        .map((el) => el.textContent?.trim())
    ).toEqual(['Notes'])

    await user.click(screen.getByTestId('folder-list-level:'))
    expect(listed()).toBe('')
    expect(screen.queryByTestId('folder-list-path')).toBeNull()
  })

  it('stays where it was left when another note takes the focus; only the target button goes to it (D10)', async () => {
    const { user, view } = setup({ selected: 'Welcome.md' }, 'Projects')
    await view.rerender({ selected: 'Reading/Notes.md' })
    await tick()
    expect(listed()).toBe('Projects')

    await user.click(screen.getByRole('button', { name: t.list.note_folder() }))
    expect(listed()).toBe('Reading')
    expect(screen.getByTestId('list-note:Reading/Notes.md')).toHaveAttribute('aria-current', 'true')

    // A note at the top of the vault: its folder is the top.
    await view.rerender({ selected: 'Welcome.md' })
    await user.click(screen.getByTestId('folder-list-locate'))
    expect(listed()).toBe('')
  })

  it('the target button has nowhere to go with no note open', () => {
    setup({}, 'Projects')
    expect(screen.getByTestId('folder-list-locate')).toBeDisabled()
  })
})

describe('the one-folder list: notes', () => {
  it('a note opens as a tree row opens it; Mod+click in the background', async () => {
    const { user, onSelect } = setup({}, 'Projects')
    await user.click(screen.getByTestId('list-note:Projects/Plan.md'))
    expect(onSelect).toHaveBeenLastCalledWith('Projects/Plan.md', { background: false })
    await fireEvent.click(screen.getByTestId('list-note:Projects/Plan.md'), { ctrlKey: true })
    expect(onSelect).toHaveBeenLastCalledWith('Projects/Plan.md', { background: true })
    await fireEvent.click(screen.getByTestId('list-note:Projects/Budget.base'), { metaKey: true })
    expect(onSelect).toHaveBeenLastCalledWith('Projects/Budget.base', { background: true })
    // Opening a note does not move the list.
    expect(listed()).toBe('Projects')
  })

  it('marks the focused note’s row current, and no other', () => {
    setup({ selected: 'Projects/Plan.md' }, 'Projects')
    expect(screen.getByTestId('list-note:Projects/Plan.md')).toHaveAttribute('aria-current', 'true')
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1)
  })
})

describe('the one-folder list: the header', () => {
  it('New note and New folder create in the folder on show', async () => {
    const { user, onOp } = setup({}, 'Projects')
    await user.click(screen.getByRole('button', { name: t.new_note_in({ dir: 'Projects' }) }))
    await user.click(screen.getByRole('button', { name: t.new_folder_in({ dir: 'Projects' }) }))
    expect(onOp.mock.calls).toEqual([[{ type: 'new-file', dir: 'Projects' }], [{ type: 'new-folder', dir: 'Projects' }]])
  })

  it('at the top they create at the top of the vault; Browse is there only when the layout offers it', async () => {
    const { user, onOp, view } = setup()
    await user.click(screen.getByRole('button', { name: t.new_note() }))
    await user.click(screen.getByRole('button', { name: t.new_folder() }))
    expect(onOp.mock.calls).toEqual([[{ type: 'new-file', dir: '' }], [{ type: 'new-folder', dir: '' }]])
    expect(screen.queryByTestId('tree-browse')).toBeNull()

    await view.rerender({ browse: true })
    await user.click(screen.getByRole('button', { name: t.browse() }))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'browse', path: '' })
  })
})

describe('the one-folder list: the tree’s menu and keys', () => {
  /** Every item of a row's menu, in order, with the op picking it asks for (none for an inert one). */
  async function menuOps(row: string, onOp: ReturnType<typeof vi.fn>): Promise<[string, unknown][]> {
    await fireEvent.contextMenu(screen.getByTestId(row), { clientX: 10, clientY: 10 })
    const actions = [...screen.getByTestId('tree-context-menu').querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
      (el) => el.dataset.testid!
    )
    await fireEvent.keyDown(screen.getByTestId('tree-context-menu'), { key: 'Escape' })
    const out: [string, unknown][] = []
    for (const action of actions) {
      onOp.mockClear()
      await fireEvent.contextMenu(screen.getByTestId(row), { clientX: 10, clientY: 10 })
      await fireEvent.click(screen.getByTestId(action))
      if (screen.queryByTestId('tree-context-menu')) await fireEvent.keyDown(screen.getByTestId('tree-context-menu'), { key: 'Escape' })
      out.push([action, onOp.mock.calls[0]?.[0] ?? null])
    }
    return out
  }

  const SHARED = { mounts: [mount('Reading')], isFavourite: (path: string) => path === 'Welcome.md', browse: true }

  it('a row’s menu offers what the tree’s offers and asks for the same ops', async () => {
    const tree = { onOp: vi.fn() }
    const treeView = render(FileTree, {
      files: FILES,
      records: {},
      selected: null,
      rootShared: false,
      onSelect: vi.fn(),
      onOp: tree.onOp,
      onNotice: vi.fn(),
      ...SHARED,
    })
    const fromTree = {
      folder: await menuOps('dir-item:Projects', tree.onOp),
      shared: await menuOps('dir-item:Reading', tree.onOp),
      note: await menuOps('file-item:Welcome.md', tree.onOp),
    }
    treeView.unmount()

    const { onOp } = setup(SHARED)
    expect(await menuOps('list-folder:Projects', onOp)).toEqual(fromTree.folder)
    expect(await menuOps('list-folder:Reading', onOp)).toEqual(fromTree.shared)
    expect(await menuOps('list-note:Welcome.md', onOp)).toEqual(fromTree.note)

    // And they are the actions the slice names, not an empty agreement.
    expect(Object.fromEntries(fromTree.folder)).toMatchObject({
      'tree-menu:new-file': { type: 'new-file', dir: 'Projects' },
      'tree-menu:new-folder': { type: 'new-folder', dir: 'Projects' },
      'tree-menu:rename': { type: 'rename', path: 'Projects', kind: 'dir' },
      'tree-menu:move': { type: 'move', path: 'Projects', kind: 'dir' },
      'tree-menu:share': { type: 'share-folder', path: 'Projects' },
      'tree-menu:favourite-add': { type: 'favourite', path: 'Projects', kind: 'dir', on: true },
      'tree-menu:browse': { type: 'browse', path: 'Projects' },
      'tree-menu:delete': { type: 'delete', path: 'Projects', kind: 'dir' },
    })
    expect(Object.fromEntries(fromTree.note)).toMatchObject({
      'tree-menu:favourite-remove': { type: 'favourite', path: 'Welcome.md', kind: 'text', on: false },
    })
  })

  it('a binary’s menu renames, moves and deletes it; the list’s empty space is the folder on show', async () => {
    const { onOp } = setup({}, 'Projects')
    expect(await menuOps('list-file:Projects/logo.png', onOp)).toEqual([
      ['tree-menu:rename', { type: 'rename', path: 'Projects/logo.png', kind: 'binary' }],
      ['tree-menu:move', { type: 'move', path: 'Projects/logo.png', kind: 'binary' }],
      ['tree-menu:delete', { type: 'delete', path: 'Projects/logo.png', kind: 'binary' }],
    ])

    onOp.mockClear()
    await fireEvent.contextMenu(screen.getByTestId('folder-list-rows'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: 'Projects' })
  })

  it('a menu opened on the list’s empty space gives the keyboard to the folder’s name when it closes', async () => {
    const user = userEvent.setup()
    setup({}, 'Projects')
    await fireEvent.contextMenu(screen.getByTestId('folder-list-rows'), { clientX: 10, clientY: 10 })
    expect(screen.getByTestId('tree-context-menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('tree-context-menu')).toBeNull()
    expect(title()).toHaveFocus()
  })

  it('the menu gives the focus back to its row; F2 and Delete ask as the tree’s do, and a shared folder’s root says why not', async () => {
    const user = userEvent.setup()
    const { onOp, onNotice } = setup({ mounts: [mount('Reading')] })
    const row = screen.getByTestId('list-folder:Projects')

    row.focus()
    await user.keyboard('{Shift>}{F10}{/Shift}')
    expect(screen.getByRole('menu', { name: t.actions_for({ path: 'Projects' }) })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(row).toHaveFocus()

    await user.keyboard('{F2}')
    await user.keyboard('{Delete}')
    expect(onOp.mock.calls).toEqual([
      [{ type: 'rename', path: 'Projects', kind: 'dir' }],
      [{ type: 'delete', path: 'Projects', kind: 'dir' }],
    ])

    onOp.mockClear()
    screen.getByTestId('list-folder:Reading').focus()
    await user.keyboard('{Delete}')
    expect(onOp).not.toHaveBeenCalled()
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(
      'warn',
      getLL().web.mounts.reason.mount_root_delete({ path: 'Reading' }),
      'Reading'
    )
  })
})

describe('the one-folder list: the star', () => {
  it('a folder’s and a note’s row carry one, named for the row; a press asks for the favourite op', async () => {
    const { user, onOp } = setup({ isFavourite: (path: string) => path === 'Welcome.md' })

    const folder = screen.getByRole('button', { name: f.add_named({ name: 'Projects' }) })
    expect(folder).toHaveAttribute('aria-pressed', 'false')
    await user.click(folder)
    expect(onOp).toHaveBeenLastCalledWith({ type: 'favourite', path: 'Projects', kind: 'dir', on: true })

    const note = screen.getByRole('button', { name: f.remove_named({ name: 'Welcome' }) })
    expect(note).toHaveAttribute('aria-pressed', 'true')
    await user.click(note)
    expect(onOp).toHaveBeenLastCalledWith({ type: 'favourite', path: 'Welcome.md', kind: 'text', on: false })
    // A star never opens or enters its row.
    expect(listed()).toBe('')
  })

  it('is hidden until the row is under the pointer or holds the focus, shown once on, and always under a finger', () => {
    setup({ isFavourite: (path: string) => path === 'Welcome.md' })
    const off = screen.getByTestId('list-favourite:Projects').parentElement!
    expect(off).toHaveClass('opacity-0', 'group-hover/card:opacity-100', 'group-focus-within/card:opacity-100', 'pointer-coarse:opacity-100')
    expect(off.closest('li')).toHaveClass('group/card')
    expect(screen.getByTestId('list-favourite:Welcome.md').parentElement).not.toHaveClass('opacity-0')
  })

  it('no star on a binary, and none at all when the host keeps no favourites', () => {
    const first = setup({ isFavourite: () => false }, 'Projects')
    expect(screen.getByTestId('list-favourite:Projects/Plan.md')).toBeInTheDocument()
    expect(screen.queryByTestId('list-favourite:Projects/logo.png')).toBeNull()
    first.view.unmount()

    setup({}, 'Projects')
    expect(document.querySelector('[data-testid^="list-favourite:"]')).toBeNull()
  })
})

describe('the one-folder list: a shared folder’s row', () => {
  const record = (over: Record<string, boolean> = {}) => ({
    connected: true,
    synced: true,
    pendingLocal: false,
    diskMatchesCrdt: true,
    diverged: false,
    ...over,
  })

  it('carries the tree’s marks: its people, its sync rollup and whose share it is', () => {
    setup({
      mounts: [mount('Reading')],
      records: { '//folder:room:Reading': record(), 'g:Reading/Notes.md': record({ pendingLocal: true }) },
      presenceByRoom: { 'room:Reading': ['Ada', 'me'] },
      self: 'me',
    })
    const row = screen.getByTestId('list-folder:Reading')
    expect(within(row).getByTestId('mount-presence:Reading')).toHaveAttribute('title', 'Ada')
    // The rollup as the tree computes it: the worst of the folder doc and its notes.
    expect(within(row).getByTestId('sync-pill:Reading')).toHaveAttribute('data-status', 'yellow')
    expect(within(row).getByTestId('mount-badge:Reading')).toHaveTextContent(t.shared_by_you())
    // A folder that is not shared carries none of it.
    const plain = screen.getByTestId('list-folder:Projects')
    expect(plain.querySelector('[data-testid^="sync-pill:"], [data-testid^="mount-badge:"]')).toBeNull()
  })

  it('a share this device holds no link for says so, and claims no sync state', () => {
    setup({ mounts: [mount('Reading', { status: 'needs-token', provenance: 'joined', foreign: true })] })
    const row = screen.getByTestId('list-folder:Reading')
    expect(within(row).getByTestId('mount-badge:Reading')).toHaveAttribute('data-state', 'needs-token')
    expect(within(row).queryByTestId('sync-pill:Reading')).toBeNull()
  })

  it('inside a shared folder the head says that share’s state: its people and pill, at any depth', () => {
    const shared = {
      files: [...FILES, text('Reading/Deep/Inner.md')],
      mounts: [mount('Reading')],
      records: { '//folder:room:Reading': record(), 'g:Reading/Notes.md': record({ pendingLocal: true }) },
      presenceByRoom: { 'room:Reading': ['Ada', 'me'] },
      self: 'me',
    }
    const first = setup(shared, 'Reading')
    const head = screen.getByTestId('folder-list-head')
    expect(within(head).getByTestId('mount-presence:Reading')).toHaveAttribute('title', 'Ada')
    expect(within(head).getByTestId('sync-pill:Reading')).toHaveAttribute('data-status', 'yellow')
    expect(within(head).getByTestId('mount-badge:Reading')).toHaveTextContent(t.shared_by_you())
    first.view.unmount()

    // A folder inside the share: still that share's.
    const deeper = setup(shared, 'Reading/Deep')
    expect(within(screen.getByTestId('folder-list-head')).getByTestId('sync-pill:Reading')).toBeInTheDocument()
    deeper.view.unmount()

    // Outside any share, and at the top of the vault: nothing.
    setup(shared, 'Projects')
    expect(screen.getByTestId('folder-list-head').querySelector('[data-testid^="sync-pill:"], [data-testid^="mount-badge:"]')).toBeNull()
  })

  it('inside a share this device holds no link for, the head shows the missing link and no pill', () => {
    setup({ mounts: [mount('Reading', { status: 'needs-token', provenance: 'joined', foreign: true })] }, 'Reading')
    const head = screen.getByTestId('folder-list-head')
    expect(within(head).getByTestId('mount-badge:Reading')).toHaveAttribute('data-state', 'needs-token')
    expect(within(head).queryByTestId('sync-pill:Reading')).toBeNull()
  })

  it('a note inside one shows its pill only when it is not in sync, as in the tree', () => {
    setup(
      {
        mounts: [mount('Reading')],
        records: { 'g:Reading/Notes.md': record({ connected: false }) },
        presence: { 'Reading/Notes.md': [{ name: 'Ada', slot: 1 }] },
        changed: new Set(['Reading/Notes.md']),
      },
      'Reading'
    )
    const row = screen.getByTestId('list-note:Reading/Notes.md')
    expect(within(row).getByTestId('sync-pill:Reading/Notes.md')).toHaveAttribute('data-status', 'offline')
    expect(within(row).getByTestId('tree-presence:Reading/Notes.md')).toBeInTheDocument()
    expect(within(row).getByTestId('change-tick:Reading/Notes.md')).toBeInTheDocument()
  })
})

describe('the Files header in a narrow column', () => {
  it('the heading keeps its width and the controls wrap under it, in the list and in the tree', () => {
    const check = (root: HTMLElement): void => {
      const heading = within(root).getByTestId('files-heading')
      expect(heading).toHaveTextContent(t.files())
      expect(heading).toHaveClass('shrink-0')
      expect(heading).not.toHaveClass('truncate')
      expect(heading).not.toHaveClass('min-w-0')
      expect(heading.parentElement).toHaveClass('flex-wrap')
      // Every control is in one group that wraps as a whole, then inside itself.
      const controls = within(root).getByTestId('files-controls')
      expect(controls).toHaveClass('flex-wrap', 'min-w-0')
      expect(controls.previousElementSibling).toBe(heading)
      expect(within(controls).getByTestId('new-file')).toBeInTheDocument()
      expect(within(controls).getByTestId('new-folder')).toBeInTheDocument()
    }
    const list = setup({}, 'Projects')
    check(screen.getByTestId('folder-list'))
    list.view.unmount()

    render(FileTree, {
      files: FILES,
      records: {},
      selected: null,
      mounts: [],
      rootShared: false,
      onSelect: vi.fn(),
      onOp: vi.fn(),
      onNotice: vi.fn(),
    })
    check(screen.getByTestId('file-tree'))
    expect(within(screen.getByTestId('files-controls')).getByTestId('tree-filter')).toBeInTheDocument()
  })
})

describe('the one-folder list: what the device remembers', () => {
  it('comes back on the folder it was left on, per vault', async () => {
    const first = setup()
    await first.user.click(screen.getByTestId('list-folder:Projects'))
    await first.user.click(screen.getByTestId('list-folder:Projects/Plans'))
    expect(navigatorFolder(ROOM)).toBe('Projects/Plans')
    first.view.unmount()
    // A reload: nothing live is left, only what was stored.
    resetFilesViewForTest()

    const again = setup()
    expect(listed()).toBe('Projects/Plans')
    again.view.unmount()

    // Another vault has its own place: the top, until it is moved.
    setup({ vaultKey: 'room-b' })
    expect(listed()).toBe('')
  })

  it('a remembered folder that is gone falls back to the nearest one above it that is there', () => {
    setup({}, 'Projects/Gone/Deeper')
    expect(listed()).toBe('Projects')
    expect(title()).toHaveTextContent('Projects')
    // What was stored is left alone: the file list may still be filling.
    expect(navigatorFolder(ROOM)).toBe('Projects/Gone/Deeper')
  })

  it('follows the rows as they change under it: a folder deleted while on show steps up', async () => {
    const { view } = setup({}, 'Projects/Plans')
    expect(listed()).toBe('Projects/Plans')
    await view.rerender({ files: FILES.filter((row) => !row.path.startsWith('Projects/Plans')) })
    expect(listed()).toBe('Projects')
  })
})
