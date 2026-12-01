/**
 * Tab and Shift+Tab SET the selection (E2, Chris 2026-10-10: the caret
 * flashed before the bullet on Tab). The caret is moved by what was inserted
 * before it and kept on the text side of the drawn marker — `assoc: 1`, tied
 * to the text after it rather than the widget before it.
 */
import { indentUnit } from '@codemirror/language'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { indentListItem, insertIndent, outdentListItem } from '../src/index.js'
import { markerEnd, selectionAfterListEdit } from '../src/preview/commands.js'
import { makeState } from './support.js'

const editor = [indentUnit.of('\t'), EditorState.tabSize.of(4)]

function run(doc: string, at: number | { anchor: number; head: number }, cmd = indentListItem) {
  let current = makeState(doc, { at, extensions: editor })
  let explicit = false
  const view = {
    get state() {
      return current
    },
    dispatch(spec: TransactionSpec) {
      explicit ||= spec.selection !== undefined
      current = current.update(spec).state
    },
  } as unknown as EditorView
  cmd(view)
  const main = current.selection.main
  return { doc: current.doc.toString(), main, explicit, state: current }
}

describe('markerEnd', () => {
  it('is where an item\'s text starts: indent, markers, a task box and its space', () => {
    expect(markerEnd('- a')).toBe(2)
    expect(markerEnd('\t\t- deep')).toBe(4)
    expect(markerEnd('- [ ] todo')).toBe(6)
    expect(markerEnd('\t- [x] done')).toBe(7)
    expect(markerEnd('12. twelve')).toBe(4)
    expect(markerEnd('- - nested on one line')).toBe(4)
    expect(markerEnd('plain')).toBe(0)
  })
})

describe('Tab sets the selection on the text side of the bullet', () => {
  it('moves a caret after the marker by the inserted unit, associated forward', () => {
    const r = run('- a\n- item\n', 6) // right after the second `- `
    expect(r.doc).toBe('- a\n\t- item\n')
    expect(r.explicit).toBe(true)
    expect(r.main.head).toBe(7)
    expect(r.main.assoc).toBe(1)
  })

  it('keeps a caret in the text where it was in the text', () => {
    const r = run('- a\n- item\n', 8) // `- it|em`
    expect(r.main.head).toBe(9)
  })

  it('puts a caret that was in the marker after it, at the text', () => {
    for (const at of [4, 5]) {
      const r = run('- a\n- item\n', at) // before or inside `- `
      expect(r.main.head, `caret at ${at}`).toBe(7)
    }
  })

  it('lands after an empty item\'s marker — the third-level case Chris hit', () => {
    const r = run('- a\n\t- b\n\t- \n', 12)
    expect(r.doc).toBe('- a\n\t- b\n\t\t- \n')
    expect(r.main.head - r.state.doc.lineAt(r.main.head).from).toBe(4)
  })

  it('lands after a task\'s box', () => {
    const r = run('- a\n- [ ] todo\n', 4)
    expect(r.doc).toBe('- a\n\t- [ ] todo\n')
    expect(r.main.head).toBe(4 + 7)
  })

  it('moves a range by the unit at both ends and keeps its direction', () => {
    const r = run('- a\n- b\n- c\n', { anchor: 10, head: 6 })
    expect(r.doc).toBe('- a\n\t- b\n\t- c\n')
    expect(r.main.anchor).toBe(12)
    expect(r.main.head).toBe(7)
  })

  it('leaves the selection alone when nothing could nest', () => {
    const r = run('- a\n- b\n', 2)
    expect(r.doc).toBe('- a\n- b\n')
    expect(r.explicit).toBe(false)
    expect(r.main.head).toBe(2)
  })
})

describe('Shift+Tab sets the selection the same way', () => {
  it('moves a caret back by the removed unit, still after the marker', () => {
    const r = run('- a\n\t- b\n', 7, outdentListItem) // after `\t- `
    expect(r.doc).toBe('- a\n- b\n')
    expect(r.main.head).toBe(6)
    expect(r.main.assoc).toBe(1)
  })

  it('collapses a caret inside the removed indent to the text', () => {
    const r = run('- a\n    - b\n', 6, outdentListItem) // two spaces into the indent
    expect(r.doc).toBe('- a\n- b\n')
    expect(r.main.head).toBe(6)
  })

  it('shifts positions on later lines by every edit above them', () => {
    const r = run('- a\n\t- b\n\t- c\n', { anchor: 8, head: 13 }, outdentListItem)
    expect(r.doc).toBe('- a\n- b\n- c\n')
    expect(r.main.anchor).toBe(7)
    expect(r.main.head).toBe(11)
  })
})

describe('selectionAfterListEdit', () => {
  it('is a function of the old state and the edits only', () => {
    const state = makeState('- a\n- b\n', { at: 6, extensions: editor })
    const sel = selectionAfterListEdit(state, [{ line: state.doc.line(2), delta: 1 }])
    expect(sel.main.head).toBe(7)
    // The state is untouched.
    expect(state.selection.main.head).toBe(6)
  })
})

describe('Tab off a list line (insertIndent)', () => {
  it('inserts the indent unit at the caret, and the caret follows it', () => {
    const r = run('plain text\n', 5, insertIndent)
    expect(r.doc).toBe('plain\t text\n')
    expect(r.main.head).toBe(6)
  })

  it('is what Tab falls through to: the list command declines a paragraph', () => {
    expect(run('plain\n', 2).doc).toBe('plain\n')
    expect(run('```\ncode\n```\n', 6, insertIndent).doc).toBe('```\nco\tde\n```\n')
  })

  it('indents every selected line when text is selected', () => {
    const r = run('one\ntwo\nthree\n', { anchor: 1, head: 6 }, insertIndent)
    expect(r.doc).toBe('\tone\n\ttwo\nthree\n')
  })

  it('declines in a read-only view, so Tab is the browser\'s in Reading', () => {
    let current = makeState('plain\n', { at: 2, extensions: [...editor, EditorState.readOnly.of(true)] })
    const view = { get state() { return current }, dispatch: (s: TransactionSpec) => { current = current.update(s).state } }
    expect(insertIndent(view as unknown as EditorView)).toBe(false)
  })
})

/**
 * Tab and Shift+Tab renumber ordered items in the same transaction: an item
 * moved into a nested list is numbered for where it lands, and the list it
 * left closes the gap. `‸` marks the caret; `‹…›` a selection.
 */
describe('Tab and Shift+Tab renumber an ordered list', () => {
  function marked(text: string): { doc: string; at: number | { anchor: number; head: number } } {
    const open = text.indexOf('‹')
    if (open >= 0) {
      const doc = text.replace('‹', '').replace('›', '')
      return { doc, at: { anchor: open, head: text.indexOf('›') - 1 } }
    }
    return { doc: text.replace('‸', ''), at: text.indexOf('‸') }
  }
  function press(text: string, cmd = indentListItem) {
    const { doc, at } = marked(text)
    let current = makeState(doc, { at, extensions: editor })
    const start = current
    const transactions: ReturnType<EditorState['update']>[] = []
    const view = {
      get state() {
        return current
      },
      dispatch(spec: TransactionSpec) {
        const tr = current.update(spec)
        transactions.push(tr)
        current = tr.state
      },
    } as unknown as EditorView
    cmd(view)
    const out = current.doc.toString()
    const head = current.selection.main.head
    return { out: current.selection.main.empty ? out.slice(0, head) + '‸' + out.slice(head) : out, transactions, start, end: current }
  }
  const tab = (text: string) => press(text).out
  const untab = (text: string) => press(text, outdentListItem).out

  it('an indented item starts its nested list at 1, and the rest close the gap', () => {
    expect(tab('1. one\n2. two\n3. sub‸\n4. four')).toBe('1. one\n2. two\n\t1. sub‸\n3. four')
  })

  it('an item tabbed under a nested list continues its numbers', () => {
    expect(tab('1. a\n\t1. x\n2. y‸\n3. b')).toBe('1. a\n\t1. x\n\t2. y‸\n2. b')
  })

  it('outdent puts it back in sequence', () => {
    expect(untab('1. one\n2. two\n\t1. sub‸\n3. four')).toBe('1. one\n2. two\n3. sub‸\n4. four')
    expect(untab('1. a\n\t1. b\n\t2. c‸\n\t3. d\n2. e')).toBe('1. a\n\t1. b\n2. c‸\n\t1. d\n3. e')
  })

  it('a multi-line selection moves and numbers every line', () => {
    const r = press('1. a\n2. b\n‹3. c\n4. d›\n5. e')
    expect(r.end.doc.toString()).toBe('1. a\n2. b\n\t1. c\n\t2. d\n3. e')
    expect(r.end.sliceDoc(r.end.selection.main.from, r.end.selection.main.to)).toBe('1. c\n\t2. d')
  })

  it('leaves a list that is not in sequence as its author wrote it', () => {
    expect(tab('1. a\n1. b\n1. c‸\n1. d')).toBe('1. a\n1. b\n\t1. c‸\n1. d')
    expect(tab('1. a\n3. b‸\n7. c')).toBe('1. a\n\t1. b‸\n7. c')
  })

  it('keeps the number a list starts at', () => {
    expect(tab('5. a\n6. b‸\n7. c')).toBe('5. a\n\t1. b‸\n6. c')
    expect(untab('5. a\n\t1. b‸\n6. c')).toBe('5. a\n6. b‸\n7. c')
  })

  it('a number that gains or loses a digit keeps the caret in the text', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `${i + 1}. i${i + 1}`).join('\n')
    expect(untab(`${nine}\n\t1. x‸\n10. j`)).toBe(`${nine}\n10. x‸\n11. j`)
    expect(tab(`${nine}\n10. j‸\n11. k`)).toBe(`${nine}\n\t1. j‸\n10. k`)
    // A caret in the marker lands after it, past the new digits.
    expect(untab(`${nine}\n\t‸1. x`)).toBe(`${nine}\n10. ‸x`)
  })

  it('bullets and ordered items mixed: each list numbered on its own', () => {
    expect(tab('1. a\n\t- x\n\t- y\n2. b‸\n3. c')).toBe('1. a\n\t- x\n\t- y\n\t1. b‸\n2. c')
    expect(tab('- a\n- b‸\n\n1. one\n2. two')).toBe('- a\n\t- b‸\n\n1. one\n2. two')
  })

  it('stops at a blank line', () => {
    expect(tab('1. a\n2. b‸\n\n3. c')).toBe('1. a\n\t1. b‸\n\n3. c')
  })

  it('is one transaction, so one undo restores every number', () => {
    const r = press('1. one\n2. two\n3. sub‸\n4. four')
    expect(r.transactions).toHaveLength(1)
    const undone = r.transactions[0].changes.invert(r.start.doc).apply(r.end.doc)
    expect(undone.toString()).toBe('1. one\n2. two\n3. sub\n4. four')
  })
})
