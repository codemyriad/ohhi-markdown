/**
 * The prose Enter (`enter.ts`) as a pure decision over the state, and the
 * command's own guards. What a whole Enter press does — this, then markdown's
 * list continuation, then the default newline — is tested end to end in
 * libs/editor (`test/enter.test.ts`), where CM6's default keymap is installed.
 */
import { EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { indentUnit } from '@codemirror/language'
import { describe, expect, it, vi } from 'vitest'
import { enterFix, proseEnter } from '../src/index.js'
import { makeState } from './support.js'

// The completion list's state needs a view to open; the command only asks
// `completionStatus`, so that is what a test switches.
const completion = vi.hoisted(() => ({ active: false }))
vi.mock('@codemirror/autocomplete', async (importOriginal) => {
  const real = await importOriginal<typeof import('@codemirror/autocomplete')>()
  return {
    ...real,
    completionStatus: (state: EditorState) => (completion.active ? 'active' : real.completionStatus(state)),
  }
})

const editor = [indentUnit.of('\t'), EditorState.tabSize.of(4)]

const at = (marked: string) => makeState(marked.replace('‸', ''), { at: marked.indexOf('‸'), extensions: editor })
const fix = (marked: string) => enterFix(at(marked))

function press(marked: string, opts: { composing?: boolean; readOnly?: boolean } = {}) {
  let current = makeState(marked.replace('‸', ''), {
    at: marked.indexOf('‸'),
    extensions: [...editor, opts.readOnly ? EditorState.readOnly.of(true) : []],
  })
  let dispatches = 0
  const view = {
    get state() {
      return current
    },
    composing: opts.composing ?? false,
    dispatch(spec: TransactionSpec) {
      dispatches++
      current = current.update(spec).state
    },
  } as unknown as EditorView
  const ran = proseEnter(view)
  const doc = current.doc.toString()
  const head = current.selection.main.head
  return { ran, dispatches, out: doc.slice(0, head) + '‸' + doc.slice(head) }
}

describe('enterFix: closing marks', () => {
  it('steps past the closing marks of a construct that ends the line', () => {
    expect(fix('hello **bold‸**')).toEqual({ kind: 'step', to: 14 })
    expect(fix('a *it‸*')).toEqual({ kind: 'step', to: 6 })
    expect(fix('a `c‸`')).toEqual({ kind: 'step', to: 5 })
    expect(fix('a ~~s‸~~')).toEqual({ kind: 'step', to: 7 })
    expect(fix('a ==h‸==')).toEqual({ kind: 'step', to: 7 })
    expect(fix('***x‸***')).toEqual({ kind: 'step', to: 7 })
    expect(fix('- **b‸**')).toEqual({ kind: 'step', to: 7 })
  })

  it('declines mid-line, before marks that close nothing, and before opening marks', () => {
    expect(fix('**a‸** b')).toBeNull()
    expect(fix('a ** b‸**')).toBeNull()
    expect(fix('a ‸**b**')).toBeNull()
    expect(fix('a b‸')).toBeNull()
  })

  it('declines in literal blocks and table rows', () => {
    expect(fix('```\nx **b‸**\n```')).toBeNull()
    expect(fix('---\ntitle: **a‸**\n---\n')).toBeNull()
    expect(fix('| a | b |\n| --- | --- |\n| x | **y‸**')).toBeNull()
  })

  it('declines with a selection or more than one caret', () => {
    const s = makeState('**bold**', { at: { anchor: 2, head: 6 } })
    expect(enterFix(s)).toBeNull()
  })
})

describe('enterFix: an empty pair', () => {
  it('drops a pair at a word boundary', () => {
    expect(fix('**‸**')).toEqual({ kind: 'drop', from: 0, to: 4 })
    expect(fix('say `‸`')).toEqual({ kind: 'drop', from: 4, to: 6 })
    expect(fix('- **‸**')).toEqual({ kind: 'drop', from: 2, to: 6 })
  })

  it('leaves marks mid-word, and runs that are not a pair', () => {
    expect(fix('2**‸**')).toBeNull()
    expect(fix('**‸*')).toBeNull()
  })
})

describe('enterFix: empty items and quote lines', () => {
  it('outdents an empty item nested in another', () => {
    expect(fix('- one\n\t- ‸')).toEqual({ kind: 'outdent' })
    expect(fix('1. a\n\t1. b\n\t2. ‸')).toEqual({ kind: 'outdent' })
    expect(fix('- a\n\t- [ ] ‸')).toEqual({ kind: 'outdent' })
  })

  it('ends the list on a top-level empty item, even one indented by a space', () => {
    expect(fix('- one\n- ‸')).toEqual({ kind: 'unlist', from: 6, to: 8 })
    expect(fix('- one\n - ‸')).toEqual({ kind: 'unlist', from: 6, to: 9 })
    expect(fix('1. one\n2. ‸')).toEqual({ kind: 'unlist', from: 7, to: 10 })
    expect(fix('- one\n\t- sub‸')).toBeNull()
  })

  it('ends a quote from an empty quote line under a quoted one, one level at a time', () => {
    expect(fix('> q\n> ‸')).toEqual({ kind: 'unquote', from: 4, to: 6, keep: '' })
    expect(fix('> q\n>‸')).toEqual({ kind: 'unquote', from: 4, to: 5, keep: '' })
    expect(fix('> > q\n> > ‸')).toEqual({ kind: 'unquote', from: 6, to: 10, keep: '> ' })
    expect(fix('> [!note] T\n> body\n> ‸')).toEqual({ kind: 'unquote', from: 19, to: 21, keep: '' })
  })

  it('leaves a quote line with no quote above it, and one with text', () => {
    expect(fix('para\n\n> ‸')).toBeNull()
    expect(fix('> ‸')).toBeNull()
    expect(fix('> q‸')).toBeNull()
  })
})

describe('proseEnter', () => {
  it('steps, then hands Enter on (false), so the newline is the next binding\'s', () => {
    expect(press('hello **bold‸**')).toEqual({ ran: false, dispatches: 1, out: 'hello **bold**‸' })
  })

  it('takes the key for an outdent and an unquote', () => {
    expect(press('- one\n\t- ‸')).toEqual({ ran: true, dispatches: 1, out: '- one\n- ‸' })
    expect(press('> q\n> ‸')).toEqual({ ran: true, dispatches: 1, out: '> q\n‸' })
  })

  it('stands aside while a completion list is open, while composing, and when read-only', () => {
    completion.active = true
    try {
      expect(press('hello **bold‸**')).toEqual({ ran: false, dispatches: 0, out: 'hello **bold‸**' })
    } finally {
      completion.active = false
    }
    expect(press('hello **bold‸**', { composing: true }).dispatches).toBe(0)
    expect(press('hello **bold‸**', { readOnly: true }).dispatches).toBe(0)
  })
})
