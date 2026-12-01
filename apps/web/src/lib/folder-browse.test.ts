import type { FileRow } from '@ohhi/workspace'
import { describe, expect, it } from 'vitest'
import { folderContents, nearestFolder, notesUnder, pathCrumbs, PATH_MAX_LEVELS } from './folder-browse.js'
import { buildTree } from './tree-model.js'

const text = (path: string): FileRow => ({ path, guid: `g:${path}`, kind: 'text' })
const rows: FileRow[] = [
  text('Welcome.md'),
  text('Projects/Plan.md'),
  text('Projects/Budget.base'),
  text('Projects/Plans/Draft.md'),
  text('Projects/Plans/Old/Archive.md'),
  { path: 'Projects/logo.png', guid: 'g:logo', kind: 'binary' },
  { path: 'Projects/Empty', guid: 'g:empty', kind: 'dir' },
  text('Reading/Notes.md'),
  { path: 'Shared', guid: 'room', kind: 'mount' },
  text('Shared/Agenda.md'),
]
const tree = buildTree(rows)

describe('a folder as the browser shows it (navigation-shaping N4)', () => {
  it('lists the top of the vault: folders first, then files, as the tree orders them', () => {
    const top = folderContents(tree, '')
    expect(top.exists).toBe(true)
    expect(top.folders.map((f) => f.path)).toEqual(['Projects', 'Reading', 'Shared'])
    expect(top.files).toEqual([{ name: 'Welcome', path: 'Welcome.md', kind: 'text' }])
    // The same order the tree's own roots are in.
    expect([...top.folders, ...top.files].map((e) => e.path)).toEqual(tree.map((n) => n.path))
  })

  it('counts the notes under a folder at any depth: collections count, binaries do not', () => {
    const top = folderContents(tree, '')
    expect(top.folders.map((f) => f.notes)).toEqual([4, 1, 1])
    expect(folderContents(tree, 'Projects').folders).toEqual([
      { name: 'Empty', path: 'Projects/Empty', notes: 0 },
      { name: 'Plans', path: 'Projects/Plans', notes: 2 },
    ])
    expect(notesUnder(tree[0])).toBe(4)
  })

  it('names a note without its .md, keeps a collection’s extension, and lists a binary as one', () => {
    expect(folderContents(tree, 'Projects').files).toEqual([
      { name: 'Budget.base', path: 'Projects/Budget.base', kind: 'text' },
      { name: 'logo.png', path: 'Projects/logo.png', kind: 'binary' },
      { name: 'Plan', path: 'Projects/Plan.md', kind: 'text' },
    ])
  })

  it('shows an empty folder as empty, and a folder that is not there as missing', () => {
    expect(folderContents(tree, 'Projects/Empty')).toEqual({ exists: true, folders: [], files: [] })
    expect(folderContents(tree, 'Projects/Gone')).toEqual({ exists: false, folders: [], files: [] })
    expect(folderContents(tree, 'Welcome.md').exists).toBe(false)
    expect(folderContents([], '').exists).toBe(true)
  })

  it('finds the nearest folder still there, the top at worst', () => {
    expect(nearestFolder(tree, 'Projects/Plans/Gone/Deeper')).toBe('Projects/Plans')
    expect(nearestFolder(tree, 'Gone')).toBe('')
    expect(nearestFolder(tree, '')).toBe('')
  })
})

describe('the path readout’s crumbs (navigation-shaping N4, D5)', () => {
  it('starts at the vault and lists every folder down to the one given', () => {
    expect(pathCrumbs('Projects/Plans', 'Notes')).toEqual({
      shown: [
        { name: 'Notes', path: '' },
        { name: 'Projects', path: 'Projects' },
        { name: 'Plans', path: 'Projects/Plans' },
      ],
      menu: null,
    })
  })

  it('is the vault’s name alone at the top, narrow or not', () => {
    expect(pathCrumbs('', 'Notes')).toEqual({ shown: [{ name: 'Notes', path: '' }], menu: null })
    expect(pathCrumbs('', 'Notes', { narrow: true }).menu).toBeNull()
  })

  it('collapses to the nearest folder when narrow, every level behind the menu, top first', () => {
    const crumbs = pathCrumbs('Projects/Plans', 'Notes', { narrow: true })
    expect(crumbs.shown).toEqual([{ name: 'Plans', path: 'Projects/Plans' }])
    expect(crumbs.menu?.map((l) => l.path)).toEqual(['', 'Projects', 'Projects/Plans'])
  })

  it('collapses a path deeper than the bar has room for, wide or not', () => {
    expect(pathCrumbs('a/b/c', 'Notes').menu).toBeNull()
    const deep = pathCrumbs('a/b/c/d', 'Notes')
    expect(deep.shown).toEqual([{ name: 'd', path: 'a/b/c/d' }])
    expect(deep.menu).toHaveLength(PATH_MAX_LEVELS + 1)
  })
})
