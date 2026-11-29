/**
 * Home's field (`navigation-shaping` N5): what it lists for a query. The
 * matching is the index's; what is decided here is when a note may be
 * created, from the vault's file list and never from "nothing matched".
 */
import { describe, expect, it } from 'vitest'
import { fieldList, fieldQuery, notesNamed, optionKey, type FieldOption } from './home-field.js'

const FILES = [
  { path: 'inbox.md', kind: 'text' },
  { path: 'Projects/Plan.md', kind: 'text' },
  { path: 'Projects/Planning notes.md', kind: 'text' },
  { path: 'Reading/Plan.base', kind: 'text' },
  { path: 'Reading/Todo.png', kind: 'binary' },
  { path: 'Archive', kind: 'dir' },
]
const keys = (options: FieldOption[]): string[] => options.map(optionKey)

describe('the query', () => {
  it('is the typed text without the spaces around it', () => {
    expect(fieldQuery('  Plan ')).toBe('Plan')
    expect(fieldQuery('   ')).toBe('')
  })

  it('of spaces lists nothing: no rows, nothing to create, nothing pending', () => {
    expect(fieldList('   ', [{ path: 'inbox.md' }], '', FILES)).toEqual({ options: [], pending: false })
  })
})

describe('a note of that name', () => {
  it('is found by its name alone, case ignored, with or without .md, in any folder', () => {
    expect(notesNamed('plan', FILES)).toEqual(['Projects/Plan.md'])
    expect(notesNamed('PLAN.md', FILES)).toEqual(['Projects/Plan.md'])
    expect(notesNamed('inbox', FILES)).toEqual(['inbox.md'])
  })

  it('is never a collection, a binary or a folder of that name', () => {
    expect(notesNamed('Todo', FILES)).toEqual([])
    expect(notesNamed('Archive', FILES)).toEqual([])
    expect(notesNamed('Plan.base', FILES)).toEqual([])
  })
})

describe('the list', () => {
  it('a partial match still offers to create, as the last row', () => {
    const rows = [{ path: 'Projects/Planning notes.md' }, { path: 'Projects/Plan.md' }]
    const list = fieldList('Plann', rows, 'Plann', FILES)
    expect(keys(list.options)).toEqual(['note:Projects/Planning notes.md', 'note:Projects/Plan.md', 'create'])
    expect(list.options.at(-1)).toEqual({ kind: 'create', name: 'Plann' })
    expect(list.pending).toBe(false)
  })

  it('a note of exactly that name goes first, and nothing offers a second one', () => {
    const rows = [{ path: 'Projects/Planning notes.md' }, { path: 'Projects/Plan.md', spans: [{ from: 9, to: 13 }] }]
    const list = fieldList(' plan ', rows, 'plan', FILES)
    expect(keys(list.options)).toEqual(['note:Projects/Plan.md', 'note:Projects/Planning notes.md'])
    // The matcher's own row for it, hit marks and all.
    expect(list.options[0]).toEqual({ kind: 'note', path: 'Projects/Plan.md', spans: [{ from: 9, to: 13 }] })
  })

  it('an index that has not filled answers nothing: the note is still found, and not made twice', () => {
    const list = fieldList('Plan', [], 'Plan', FILES)
    expect(keys(list.options)).toEqual(['note:Projects/Plan.md'])
  })

  it('nothing matches and no note has the name: the one row creates it', () => {
    expect(fieldList('Meeting notes', [], 'Meeting notes', FILES).options).toEqual([
      { kind: 'create', name: 'Meeting notes' },
    ])
  })

  it('rows that answer an older query are not listed, and the list says it is pending', () => {
    const stale = [{ path: 'inbox.md' }]
    const list = fieldList('Plan', stale, 'Pla', FILES)
    expect(list.pending).toBe(true)
    expect(keys(list.options)).toEqual(['note:Projects/Plan.md'])
    expect(fieldList('Meeting', stale, null, FILES)).toEqual({
      options: [{ kind: 'create', name: 'Meeting' }],
      pending: true,
    })
  })
})
