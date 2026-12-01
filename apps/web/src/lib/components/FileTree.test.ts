// @vitest-environment jsdom
/**
 * The tree as a DRAG SOURCE (shell-polish P1.2). Arranging files inside the
 * tree is `tree-model.ts`'s job and tested there; what is asserted here is the
 * one thing only the component knows — which rows offer themselves to a PANE.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FileRow } from '../workspace.svelte.js'
import FileTree from './FileTree.svelte'

afterEach(cleanup)

const FILES: FileRow[] = [
  { path: 'notes', guid: 'g-dir', kind: 'dir' },
  { path: 'notes/welcome.md', guid: 'g-welcome', kind: 'text' },
  { path: 'notes/logo.png', guid: 'g-logo', kind: 'binary' },
]

function show(): void {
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
}

/** The types a row's `dragstart` puts on the transfer, in the order it set them. */
function dragTypes(row: HTMLElement): string[] {
  const types: string[] = []
  const event = new Event('dragstart', { bubbles: true })
  Object.defineProperty(event, 'dataTransfer', {
    value: { setData: (type: string) => types.push(type), effectAllowed: '' },
  })
  row.dispatchEvent(event)
  return types
}

describe('FileTree and the favourites (navigation-shaping N3)', () => {
  function withFavourites(isFavourite: ((path: string) => boolean) | undefined) {
    const onOp = vi.fn()
    render(FileTree, {
      files: FILES,
      records: {},
      selected: null,
      mounts: [],
      rootShared: false,
      isFavourite,
      onSelect: vi.fn(),
      onOp,
      onNotice: vi.fn(),
    })
    return onOp
  }

  it('a note’s and a folder’s menu add to the favourites, as the op the host handles', async () => {
    const onOp = withFavourites(() => false)

    await fireEvent.contextMenu(screen.getByTestId('file-item:notes/welcome.md'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:favourite-add'))
    await fireEvent.contextMenu(screen.getByTestId('dir-item:notes'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:favourite-add'))

    expect(onOp.mock.calls).toEqual([
      [{ type: 'favourite', path: 'notes/welcome.md', kind: 'text', on: true }],
      [{ type: 'favourite', path: 'notes', kind: 'dir', on: true }],
    ])
  })

  it('offers the way out for what is a favourite already, and nothing for a binary', async () => {
    const onOp = withFavourites((path) => path === 'notes')

    await fireEvent.contextMenu(screen.getByTestId('dir-item:notes'), { clientX: 10, clientY: 10 })
    expect(screen.queryByTestId('tree-menu:favourite-add')).not.toBeInTheDocument()
    await fireEvent.click(screen.getByTestId('tree-menu:favourite-remove'))
    expect(onOp).toHaveBeenCalledExactlyOnceWith({ type: 'favourite', path: 'notes', kind: 'dir', on: false })

    await fireEvent.contextMenu(screen.getByTestId('file-item:notes/logo.png'), { clientX: 10, clientY: 10 })
    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:favourite-add')).not.toBeInTheDocument()
  })

  it('has no such item when the host keeps no favourites', async () => {
    withFavourites(undefined)

    await fireEvent.contextMenu(screen.getByTestId('file-item:notes/welcome.md'), { clientX: 10, clientY: 10 })

    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:favourite-add')).not.toBeInTheDocument()
  })
})

describe('FileTree and the folder browser (navigation-shaping N5)', () => {
  function withBrowse(browse: boolean | undefined) {
    const onOp = vi.fn()
    render(FileTree, {
      files: FILES,
      records: {},
      selected: null,
      mounts: [],
      rootShared: false,
      browse,
      onSelect: vi.fn(),
      onOp,
      onNotice: vi.fn(),
    })
    return onOp
  }

  it('the header’s Browse opens the top of the vault, then the New-note folder once there is one', async () => {
    const onOp = withBrowse(true)
    const button = screen.getByTestId('tree-browse')
    expect(button).toHaveAccessibleName('Browse the vault')
    await fireEvent.click(button)
    expect(onOp).toHaveBeenLastCalledWith({ type: 'browse', path: '' })

    // One click on a folder makes it the New-note target, and so the Browse target.
    await fireEvent.click(screen.getByTestId('dir-item:notes'))
    expect(screen.getByTestId('tree-browse')).toHaveAccessibleName('Browse notes')
    await fireEvent.click(screen.getByTestId('tree-browse'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'browse', path: 'notes' })
  })

  it('a folder’s menu has Browse this folder; a note’s and the background’s do not', async () => {
    const onOp = withBrowse(true)
    await fireEvent.contextMenu(screen.getByTestId('file-item:notes/welcome.md'), { clientX: 10, clientY: 10 })
    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:browse')).not.toBeInTheDocument()

    await fireEvent.contextMenu(screen.getByTestId('dir-item:notes'), { clientX: 10, clientY: 10 })
    await fireEvent.click(screen.getByTestId('tree-menu:browse'))
    expect(onOp).toHaveBeenCalledExactlyOnceWith({ type: 'browse', path: 'notes' })
  })

  it('a folder row carries a pointer-only Browse mark that opens that folder and nothing else', async () => {
    const onOp = withBrowse(true)
    const mark = screen.getByTestId('dir-browse:notes')
    // Not a second control in the tree: the menu and the command are the keyboard's way.
    expect(mark).toHaveAttribute('aria-hidden', 'true')
    await fireEvent.click(mark)
    // The row under it is not clicked: the folder neither folds nor becomes the New-note target.
    expect(onOp).toHaveBeenCalledExactlyOnceWith({ type: 'browse', path: 'notes' })
    expect(screen.getByTestId('dir-item:notes')).toHaveAttribute('aria-expanded', 'true')
  })

  it('has none of the three where the layout does not offer the browser', async () => {
    withBrowse(undefined)
    expect(screen.queryByTestId('tree-browse')).not.toBeInTheDocument()
    expect(screen.queryByTestId('dir-browse:notes')).not.toBeInTheDocument()
    await fireEvent.contextMenu(screen.getByTestId('dir-item:notes'), { clientX: 10, clientY: 10 })
    expect(screen.getByTestId('tree-menu:rename')).toBeInTheDocument()
    expect(screen.queryByTestId('tree-menu:browse')).not.toBeInTheDocument()
  })
})

describe('FileTree asked to show a folder the filter is hiding', () => {
  it('switches the filter back to All, so the folder is on screen where New note now creates', async () => {
    const user = userEvent.setup()
    // A vault shared as a whole: *Local only* hides every row of it.
    const props = {
      files: FILES,
      records: {},
      selected: null,
      mounts: [],
      rootShared: true,
      onSelect: vi.fn(),
      onOp: vi.fn(),
      onNotice: vi.fn(),
    }
    const view = render(FileTree, props)
    await user.click(screen.getByTestId('tree-filter'))
    await user.click(screen.getByTestId('tree-filter:local'))
    expect(screen.queryByTestId('dir-item:notes')).not.toBeInTheDocument()

    await view.rerender({ ...props, reveal: { path: 'notes' } })

    const dir = await screen.findByTestId('dir-item:notes')
    expect(dir).toHaveAttribute('aria-expanded', 'true')
    expect(dir).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('tree-filter')).toHaveTextContent('All')
  })

  it('leaves the filter alone when the folder is in view under it, or is not in the vault at all', async () => {
    const user = userEvent.setup()
    const props = {
      files: FILES,
      records: {},
      selected: null,
      mounts: [],
      rootShared: true,
      onSelect: vi.fn(),
      onOp: vi.fn(),
      onNotice: vi.fn(),
    }
    const view = render(FileTree, props)
    await user.click(screen.getByTestId('tree-filter'))
    await user.click(screen.getByTestId('tree-filter:shared'))

    await view.rerender({ ...props, reveal: { path: 'notes' } })
    expect(screen.getByTestId('tree-filter')).toHaveTextContent('Shared')

    await user.click(screen.getByTestId('tree-filter'))
    await user.click(screen.getByTestId('tree-filter:local'))
    await view.rerender({ ...props, reveal: { path: 'nowhere' } })
    expect(screen.getByTestId('tree-filter')).toHaveTextContent('Local')
  })
})

describe('FileTree as a drag source', () => {
  it('offers a note to a pane, and a folder or a binary only to the tree', () => {
    show()
    // `application/x-editor-path` is the discriminator a pane reads during
    // `dragover`, where the payload itself is unreadable (P1.2).
    expect(dragTypes(screen.getByTestId('file-item:notes/welcome.md'))).toEqual([
      'text/plain',
      'application/x-editor-path',
    ])
    // A folder and a binary have no doc to open: a tab for one would sit in
    // the strip under its name showing the empty launcher. They stay ordinary
    // tree drags — which is what moves them between folders.
    expect(dragTypes(screen.getByTestId('dir-item:notes'))).toEqual(['text/plain'])
    expect(dragTypes(screen.getByTestId('file-item:notes/logo.png'))).toEqual(['text/plain'])
  })
})
