// @vitest-environment jsdom
/**
 * Folding, revealing and the New-note target (`navigation-shaping` N1). The
 * fold arithmetic and the store are `tree-folds.ts`'s and tested there; here
 * it is what a person does to the tree and what they get back.
 */
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dropStorage, useMemStorage } from '../storage.fixture.js'
import { defaultFolds, isFolded, loadFolds, renameStoredFolds, saveFolds, setFolded, unfoldTo } from '../tree-folds.js'
import type { TreeOp } from '../tree-model.js'
import type { FileRow } from '../workspace.svelte.js'
import FileTree from './FileTree.svelte'

beforeEach(() => {
  useMemStorage()
})
afterEach(() => {
  cleanup()
  dropStorage()
})

const VAULT: FileRow[] = [
  { path: 'notes', guid: 'd-notes', kind: 'dir' },
  { path: 'notes/welcome.md', guid: 'g-welcome', kind: 'text' },
  { path: 'notes/deep', guid: 'd-deep', kind: 'dir' },
  { path: 'notes/deep/plan.md', guid: 'g-plan', kind: 'text' },
  { path: 'work', guid: 'd-work', kind: 'dir' },
  { path: 'work/log.md', guid: 'g-log', kind: 'text' },
  { path: 'work/2026', guid: 'd-2026', kind: 'dir' },
  { path: 'work/2026/q1.md', guid: 'g-q1', kind: 'text' },
  { path: 'todo.md', guid: 'g-todo', kind: 'text' },
]

function tree(props: { selected?: string | null; vaultKey?: string } = {}) {
  const onOp = vi.fn<(op: TreeOp) => void>()
  const view = render(FileTree, {
    files: VAULT,
    records: {},
    selected: null,
    mounts: [],
    rootShared: false,
    onSelect: vi.fn(),
    onOp,
    onNotice: vi.fn(),
    ...props,
  })
  return { onOp, view, user: userEvent.setup() }
}

const dir = (path: string): HTMLElement => screen.getByTestId(`dir-item:${path}`)
const expanded = (path: string): string | null => dir(path).getAttribute('aria-expanded')
const shown = (path: string): boolean => screen.queryByTestId(`file-item:${path}`) !== null

describe('FileTree folding', () => {
  it('starts with the top level unfolded and the folders below it folded', () => {
    tree()
    expect(expanded('notes')).toBe('true')
    expect(expanded('work')).toBe('true')
    expect(shown('notes/welcome.md')).toBe(true)
    expect(expanded('notes/deep')).toBe('false')
    expect(shown('notes/deep/plan.md')).toBe(false)
  })

  it('folds and unfolds a folder with one click, and makes it where New note creates', async () => {
    const { onOp, user } = tree()

    await user.click(dir('notes'))
    expect(expanded('notes')).toBe('false')
    expect(shown('notes/welcome.md')).toBe(false)
    expect(dir('notes')).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByTestId('new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: 'notes' })

    await user.click(dir('notes'))
    expect(expanded('notes')).toBe('true')
    expect(shown('notes/welcome.md')).toBe(true)
  })

  it('draws the disclosure as an icon that follows the fold', async () => {
    const { user } = tree()
    const chevron = (): SVGElement | null => screen.getByTestId('dir-chevron:notes').querySelector('svg')
    const open = chevron()?.outerHTML
    expect(open).toBeTruthy()
    await user.click(dir('notes'))
    expect(chevron()).not.toBeNull()
    expect(chevron()?.outerHTML).not.toBe(open)
  })

  it('gives folder rows and note rows one height — the note row’s, so no target shrinks', () => {
    tree()
    for (const row of [dir('notes'), screen.getByTestId('file-item:notes/welcome.md'), screen.getByTestId('file-item:todo.md')]) {
      // The scale's row (`navigation-shaping` N6): 32px, 44px under a coarse pointer.
      expect(row).toHaveClass('h-ed-row')
    }
  })

  it('keeps the folds of a folder whose rows arrive late, through every write in between', async () => {
    // Stored on an earlier visit: inside the shared folder, one folder unfolded.
    saveFolds('room-a', unfoldTo(setFolded(defaultFolds(), 'shared', true), 'shared/deep'))
    const SHARED: FileRow[] = [
      { path: 'shared', guid: 'm-shared', kind: 'mount' },
      { path: 'shared/deep', guid: 'd-sdeep', kind: 'dir' },
      { path: 'shared/deep/minutes.md', guid: 'g-minutes', kind: 'text' },
    ]

    // The vault's own rows first: the share has not attached yet.
    const { user, view } = tree({ vaultKey: 'room-a' })
    expect(screen.queryByTestId('dir-item:shared')).toBeNull()
    // Writes while the listing is partial: a fold, a note opened, another fold.
    await user.click(dir('work'))
    await view.rerender({ selected: 'notes/deep/plan.md' })
    await tick()
    await user.click(dir('notes/deep'))

    // The share's rows arrive: its folds are as they were left.
    await view.rerender({ files: [...VAULT, ...SHARED] })
    expect(expanded('shared')).toBe('true')
    expect(expanded('shared/deep')).toBe('true')
    expect(shown('shared/deep/minutes.md')).toBe(true)
    // And they are still in storage for the next launch.
    expect(isFolded(loadFolds('room-a'), 'shared/deep')).toBe(false)
  })

  it('reads the folds again when the host says a rename rewrote them', async () => {
    const { user, view } = tree({ vaultKey: 'room-a' })
    await user.click(dir('notes/deep'))
    expect(expanded('notes/deep')).toBe('true')

    // `notes` is renamed: the host follows it in storage, then the rows change.
    expect(renameStoredFolds('room-a', [{ from: 'notes', to: 'journal' }, { from: 'notes/deep', to: 'journal/deep' }])).toBe(true)
    const renamed = VAULT.map((f) => ({ ...f, path: f.path.replace(/^notes(?=\/|$)/, 'journal') }))
    await view.rerender({ files: renamed, foldsEpoch: 1 })
    expect(expanded('journal')).toBe('true')
    expect(expanded('journal/deep')).toBe('true')
    expect(shown('journal/deep/plan.md')).toBe(true)
  })

  it('starts again for another vault: its own folds, and no folder chosen', async () => {
    saveFolds('room-b', setFolded(defaultFolds(), 'notes', true))
    const { onOp, user, view } = tree({ vaultKey: 'room-a' })
    await user.click(dir('work'))
    expect(dir('work')).toHaveAttribute('aria-selected', 'true')

    await view.rerender({ vaultKey: 'room-b' })
    expect(expanded('work')).toBe('true')
    expect(expanded('notes')).toBe('false')
    // The folder chosen in the other vault is not this vault's New-note target.
    expect(dir('work')).toHaveAttribute('aria-selected', 'false')
    await user.click(screen.getByTestId('new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: '' })
  })

  it('remembers the folds for the vault when the tree is mounted again', async () => {
    const first = tree({ vaultKey: 'room-a' })
    await first.user.click(dir('work'))
    await first.user.click(dir('notes/deep'))
    first.view.unmount()

    // The navigator drawer reopening, or the app relaunched.
    tree({ vaultKey: 'room-a' })
    expect(expanded('work')).toBe('false')
    expect(expanded('notes/deep')).toBe('true')
    expect(shown('notes/deep/plan.md')).toBe(true)
    expect(expanded('notes')).toBe('true')
  })

  it('keeps each vault’s folds to itself', async () => {
    const first = tree({ vaultKey: 'room-a' })
    await first.user.click(dir('work'))
    first.view.unmount()

    tree({ vaultKey: 'room-b' })
    expect(expanded('work')).toBe('true')
  })

  it('collapses everything, and remembers that too', async () => {
    const first = tree({ vaultKey: 'room-a' })
    await first.user.click(screen.getByTestId('collapse-all'))
    expect(expanded('notes')).toBe('false')
    expect(expanded('work')).toBe('false')
    first.view.unmount()

    tree({ vaultKey: 'room-a' })
    expect(expanded('notes')).toBe('false')
    expect(expanded('work')).toBe('false')
  })
})

describe('FileTree revealing the open note', () => {
  it('unfolds that note’s ancestors and nothing else', async () => {
    const { user, view } = tree()
    // Folded by the person, somewhere else in the vault.
    await user.click(dir('notes'))

    await view.rerender({ selected: 'work/2026/q1.md' })
    await tick()
    expect(expanded('work')).toBe('true')
    expect(expanded('work/2026')).toBe('true')
    expect(shown('work/2026/q1.md')).toBe(true)
    expect(expanded('notes')).toBe('false')
  })

  it('leaves an ancestor the person folds folded, until another note is opened', async () => {
    const { user, view } = tree({ selected: 'work/2026/q1.md' })
    await tick()
    expect(expanded('work/2026')).toBe('true')

    await user.click(dir('work'))
    expect(expanded('work')).toBe('false')
    // Other folds do not bring it back…
    await user.click(dir('notes'))
    expect(expanded('work')).toBe('false')

    // …a change of selection does, for the new note's own path.
    await view.rerender({ selected: 'work/log.md' })
    await tick()
    expect(expanded('work')).toBe('true')
  })

  it('does not spring a folded ancestor back open when the tree is mounted again over the same note', async () => {
    const first = tree({ vaultKey: 'room-a', selected: 'work/2026/q1.md' })
    await tick()
    await first.user.click(dir('work'))
    first.view.unmount()

    const second = tree({ vaultKey: 'room-a', selected: 'work/2026/q1.md' })
    await tick()
    expect(expanded('work')).toBe('false')

    // The same note opened again after another is a new selection: shown.
    await second.view.rerender({ selected: 'todo.md' })
    await second.view.rerender({ selected: 'work/2026/q1.md' })
    await tick()
    expect(expanded('work')).toBe('true')
  })
})

describe('FileTree choosing where New note creates', () => {
  it('creates beside the open note until a folder is chosen', async () => {
    const { onOp, user } = tree({ selected: 'notes/welcome.md' })
    await user.click(screen.getByTestId('new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: 'notes' })
  })

  it('goes back to the vault root on a click in the tree’s empty space', async () => {
    const { onOp, user } = tree({ selected: 'notes/welcome.md' })
    await user.click(dir('work'))
    await user.click(screen.getByTestId('new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: 'work' })

    await user.click(screen.getByTestId('tree-root'))
    expect(dir('work')).toHaveAttribute('aria-selected', 'false')
    await user.click(screen.getByTestId('new-file'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-file', dir: '' })
    await user.click(screen.getByTestId('new-folder'))
    expect(onOp).toHaveBeenLastCalledWith({ type: 'new-folder', dir: '' })
  })
})
