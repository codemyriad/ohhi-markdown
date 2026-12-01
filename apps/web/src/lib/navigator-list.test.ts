/** The one-folder list's pure half (`navigation-shaping` N8), and what the device keeps of it. */
import type { FileRow } from '@ohhi/workspace'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  loadConfig,
  navigatorFolder,
  navigatorView,
  purgeRooms,
  removeVault,
  setBrowseLayout,
  setNavigatorFolder,
  setNavigatorView,
} from './config.js'
import { ancestorLevels, listedFolder, renamedFolder } from './navigator-list.js'
import { filesView, resetFilesViewForTest } from './navigator-view.svelte.js'
import { dropStorage, seedStored, useMemStorage } from './storage.fixture.js'
import { buildTree } from './tree-model.js'

const text = (path: string): FileRow => ({ path, guid: `g:${path}`, kind: 'text' })
const TREE = buildTree([
  text('Welcome.md'),
  text('Projects/Plan.md'),
  text('Projects/Plans/2026/Draft.md'),
  { path: 'Projects/Empty', guid: 'g:empty', kind: 'dir' },
])

describe('the folder the list draws', () => {
  it('is the remembered one while it is there — the top, a folder, an empty folder', () => {
    for (const folder of ['', 'Projects', 'Projects/Plans/2026', 'Projects/Empty']) {
      expect(listedFolder(TREE, folder)).toBe(folder)
    }
  })

  it('is the nearest folder above one that is gone, the top at worst', () => {
    expect(listedFolder(TREE, 'Projects/Plans/2027')).toBe('Projects/Plans')
    expect(listedFolder(TREE, 'Projects/Gone/Deeper/Still')).toBe('Projects')
    expect(listedFolder(TREE, 'Archive/Old')).toBe('')
    // A note's path is not a folder.
    expect(listedFolder(TREE, 'Projects/Plan.md')).toBe('Projects')
  })

  it('is the top of an empty vault, whatever was remembered', () => {
    expect(listedFolder([], '')).toBe('')
    expect(listedFolder([], 'Projects')).toBe('')
  })
})

describe('the levels above a folder', () => {
  it('has none at the top of the vault', () => {
    expect(ancestorLevels('', 'Notes')).toEqual([])
  })

  it('is the vault alone for a top-level folder', () => {
    expect(ancestorLevels('Projects', 'Notes')).toEqual([{ name: 'Notes', path: '' }])
  })

  it('lists every level down to the folder around it, however deep, and never the folder itself', () => {
    expect(ancestorLevels('a/b/c/d/e/f', 'Notes')).toEqual([
      { name: 'Notes', path: '' },
      { name: 'a', path: 'a' },
      { name: 'b', path: 'a/b' },
      { name: 'c', path: 'a/b/c' },
      { name: 'd', path: 'a/b/c/d' },
      { name: 'e', path: 'a/b/c/d/e' },
    ])
  })
})

describe('a remembered folder after renames and moves', () => {
  it('goes with the folder itself, and with any folder above it', () => {
    expect(renamedFolder('Projects/Plans', [{ from: 'Projects/Plans', to: 'Projects/Drafts' }])).toBe('Projects/Drafts')
    expect(renamedFolder('Projects/Plans/2026', [{ from: 'Projects', to: 'Archive/Work' }])).toBe('Archive/Work/Plans/2026')
    // In order: a rename, then a move of what it became.
    expect(
      renamedFolder('a/b', [
        { from: 'a', to: 'x' },
        { from: 'x/b', to: 'y' },
      ])
    ).toBe('y')
  })

  it('is left alone by anything else: a sibling, a note, a name that only starts the same, the top', () => {
    const moves = [
      { from: 'Projects/Other', to: 'Elsewhere' },
      { from: 'Projects/Plans/n.md', to: 'Projects/Plans/m.md' },
      { from: 'Proj', to: 'P' },
    ]
    expect(renamedFolder('Projects/Plans', moves)).toBe('Projects/Plans')
    expect(renamedFolder('', [{ from: 'Projects', to: 'P' }])).toBe('')
  })
})

describe('what the device keeps of the Files view', () => {
  beforeEach(() => void useMemStorage())
  afterEach(() => {
    dropStorage()
    resetFilesViewForTest()
  })

  it('defaults to the tree, at the top of every vault', () => {
    expect(navigatorView()).toBe('tree')
    expect(navigatorFolder('room-a')).toBe('')
    expect(filesView.view).toBe('tree')
    expect(filesView.folder('room-a')).toBe('')
  })

  it('remembers the view, and one folder per vault', () => {
    setNavigatorView('list')
    setNavigatorFolder('room-a', 'Projects/Plans')
    setNavigatorFolder('room-b', 'Reading')
    expect(navigatorView()).toBe('list')
    expect(navigatorFolder('room-a')).toBe('Projects/Plans')
    expect(navigatorFolder('room-b')).toBe('Reading')
    expect(navigatorFolder('room-c')).toBe('')
    // Back to the top is a place too, not a forgotten one.
    setNavigatorFolder('room-a', '')
    expect(loadConfig().navigator).toEqual({ view: 'list', folders: { 'room-a': '', 'room-b': 'Reading' } })
  })

  it('reads anything else that was stored as the default', () => {
    seedStored('editor:config', { ...loadConfig(), navigator: { view: 'columns', folders: { 'room-a': 7 } } })
    expect(navigatorView()).toBe('tree')
    expect(navigatorFolder('room-a')).toBe('')
    seedStored('editor:config', { ...loadConfig(), navigator: { folders: 'Projects' } })
    expect(navigatorFolder('room-a')).toBe('')
  })

  it('writes its own fields and leaves the rest of the config alone', () => {
    setBrowseLayout('list')
    seedStored('editor:config', { ...loadConfig(), navigator: { view: 'tree', later: 1 } })
    setNavigatorView('list')
    setNavigatorFolder('room-a', 'Projects')
    expect(loadConfig().navigator).toEqual({ view: 'list', later: 1, folders: { 'room-a': 'Projects' } })
    expect(loadConfig().browse).toEqual({ layout: 'list' })
  })

  it('the live value is what was stored, and a change is stored at once', () => {
    setNavigatorView('list')
    setNavigatorFolder('room-a', 'Projects')
    expect(filesView.view).toBe('list')
    expect(filesView.folder('room-a')).toBe('Projects')

    filesView.view = 'tree'
    filesView.setFolder('room-a', 'Reading')
    expect(navigatorView()).toBe('tree')
    expect(navigatorFolder('room-a')).toBe('Reading')
    // One vault's move is not another's.
    expect(filesView.folder('room-b')).toBe('')
  })

  it('still answers with no storage at all', () => {
    dropStorage()
    expect(filesView.view).toBe('tree')
    filesView.view = 'list'
    filesView.setFolder('room-a', 'Projects')
    expect(filesView.view).toBe('list')
    expect(filesView.folder('room-a')).toBe('Projects')
  })
})

describe('the listed folder over the life of a vault', () => {
  beforeEach(() => void useMemStorage())
  afterEach(() => {
    dropStorage()
    resetFilesViewForTest()
  })

  it('follows a rename in its own vault, live and stored, and no other vault’s', () => {
    filesView.setFolder('room-a', 'Projects/Plans')
    setNavigatorFolder('room-b', 'Projects/Plans')

    filesView.renamed('room-a', [{ from: 'Projects', to: 'Work' }])
    expect(filesView.folder('room-a')).toBe('Work/Plans')
    expect(navigatorFolder('room-a')).toBe('Work/Plans')
    expect(navigatorFolder('room-b')).toBe('Projects/Plans')

    // A vault still opening reports its renames while another is on screen: its stored folder follows.
    filesView.renamed('room-b', [{ from: 'Projects/Plans', to: 'Plans' }])
    expect(navigatorFolder('room-b')).toBe('Plans')
    // Nothing of it moved: nothing is written.
    const before = JSON.stringify(loadConfig().navigator)
    filesView.renamed('room-c', [{ from: 'Projects', to: 'Work' }])
    expect(JSON.stringify(loadConfig().navigator)).toBe(before)
  })

  it('is forgotten with its vault: removed from the registry, or purged', () => {
    setNavigatorView('list')
    setNavigatorFolder('room-a', 'Projects')
    setNavigatorFolder('room-b', 'Reading')
    setNavigatorFolder('room-c', 'Later')

    removeVault('room-a')
    expect(loadConfig().navigator).toEqual({ view: 'list', folders: { 'room-b': 'Reading', 'room-c': 'Later' } })
    purgeRooms(['room-b', 'room-x'])
    expect(loadConfig().navigator).toEqual({ view: 'list', folders: { 'room-c': 'Later' } })
  })
})
