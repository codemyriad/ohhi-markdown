import { describe, expect, it } from 'vitest'
import { noteContext } from './dock-note.js'
import { displayName, nameAndFolder, pickerName, pickerPath, splitPath } from './path-names.js'

describe('splitting a path', () => {
  it('gives the folder and the file name, at the root and below it', () => {
    expect(splitPath('notes/deep/Plan.md')).toEqual({ folder: 'notes/deep', base: 'Plan.md' })
    expect(splitPath('Plan.md')).toEqual({ folder: '', base: 'Plan.md' })
  })
})

describe('what a tab or a title calls a file', () => {
  it('drops .md and .base, and nothing else', () => {
    expect(displayName('notes/Plan.md')).toBe('Plan')
    expect(displayName('Team/Projects.base')).toBe('Projects')
    expect(displayName('notes/logo.png')).toBe('logo.png')
    expect(displayName('Plan.MD')).toBe('Plan')
  })

  it('names a note with its folder for the dock, the same way', () => {
    expect(nameAndFolder('notes/deep/Plan.md')).toEqual({ name: 'Plan', folder: 'notes/deep' })
    expect(nameAndFolder('Projects.base')).toEqual({ name: 'Projects', folder: '' })
    expect(noteContext('notes/deep/Plan.md')).toEqual(nameAndFolder('notes/deep/Plan.md'))
  })
})

describe('what a picker calls a file (navigation-shaping N1)', () => {
  it('drops a note’s .md and keeps every other extension', () => {
    expect(pickerName('notes/Plan.md')).toBe('Plan')
    expect(pickerName('Plan.MD')).toBe('Plan')
    expect(pickerName('notes/logo.png')).toBe('logo.png')
    expect(pickerPath('notes/deep/Plan.md')).toBe('notes/deep/Plan')
    // A folder named like a note is not a note.
    expect(pickerPath('archive.md/logo.png')).toBe('archive.md/logo.png')
  })

  it('keeps a note and a collection of the same name apart', () => {
    expect(pickerPath('Team/Projects.md')).toBe('Team/Projects')
    expect(pickerPath('Team/Projects.base')).toBe('Team/Projects.base')
    expect(pickerName('Team/Projects.base')).toBe('Projects.base')
  })

  it('is a prefix of the path, so match spans into the path still fit', () => {
    for (const path of ['notes/deep/Plan.md', 'Plan.md', 'a/b.base', 'a/b.png']) {
      expect(path.startsWith(pickerPath(path))).toBe(true)
      expect(pickerPath(path).endsWith(pickerName(path))).toBe(true)
    }
  })
})
