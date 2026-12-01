/**
 * Enter, end to end: every Enter binding the editor installs, run in the
 * order CM6 runs them (keymap precedence), until one takes the key — the same
 * grammar, the same list keys, live preview's table and fence keys, the prose
 * Enter (`@ohhi/editor-lang`'s `enter.ts`) and CM6's default keymap. So each
 * case is what pressing Enter does in a note, not what one command returns.
 *
 * `‸` marks the caret, before and after.
 */
import { defaultKeymap } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, indentUnit } from '@codemirror/language'
import { EditorState, Prec, type Transaction, type TransactionSpec } from '@codemirror/state'
import { keymap, type EditorView } from '@codemirror/view'
import {
  Frontmatter,
  Highlight,
  indentListItem,
  livePreview,
  outdentListItem,
  proseEditing,
  Tag,
  toggleTask,
  WikiLink,
} from '@ohhi/editor-lang'
import { describe, expect, it } from 'vitest'
import { editorKeymap, FORMAT_COMMANDS, toggleBold } from '../src/format.js'

function makeState(marked: string): EditorState {
  const at = marked.indexOf('‸')
  const doc = marked.replace('‸', '')
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    // markdown-editor.ts's set, less the collab binding and the DOM-only
    // pieces (theme, attachments, wrapping), which bind no Enter.
    extensions: [
      Prec.high(
        keymap.of(
          editorKeymap([
            { id: 'edit.toggle-checkbox', run: toggleTask, keys: 'Mod+l' },
            { id: 'edit.indent-list', run: indentListItem, keys: 'Tab' },
            { id: 'edit.outdent-list', run: outdentListItem, keys: 'Shift+Tab' },
            ...FORMAT_COMMANDS,
          ])
        )
      ),
      keymap.of(defaultKeymap),
      markdown({ base: markdownLanguage, extensions: [WikiLink, Tag, Highlight, Frontmatter] }),
      EditorState.tabSize.of(4),
      indentUnit.of('\t'),
      livePreview(),
      proseEditing(),
    ],
  })
  ensureSyntaxTree(state, state.doc.length, 10_000)
  return state.update({}).state
}

/** A view as far as a key binding can tell. */
function fakeView(state: EditorState): EditorView & { transactions: Transaction[] } {
  const view = {
    state,
    composing: false,
    transactions: [] as Transaction[],
    dispatch(arg: Transaction | TransactionSpec) {
      const tr = 'startState' in arg ? (arg as Transaction) : view.state.update(arg)
      view.transactions.push(tr)
      view.state = tr.state
    },
  }
  return view as unknown as EditorView & { transactions: Transaction[] }
}

/** Every binding for `key` with no modifier, in precedence order. */
function bindings(state: EditorState, key: string) {
  return state.facet(keymap).flat().filter((b) => b.key === key && b.run)
}

/** Press `key` on the view: each binding in turn until one takes it. */
function press(view: EditorView, key = 'Enter'): boolean {
  for (const b of bindings(view.state, key)) {
    if (b.run!(view)) return true
  }
  return false
}

function print(state: EditorState): string {
  const doc = state.doc.toString()
  const head = state.selection.main.head
  return doc.slice(0, head) + '‸' + doc.slice(head)
}

/** Press Enter once on a marked doc; the marked result. */
const enter = (marked: string): string => {
  const view = fakeView(makeState(marked))
  press(view)
  return print(view.state)
}

/** Press Enter on a marked doc, then type `text`. */
const enterThenType = (marked: string, text: string): string => {
  const view = fakeView(makeState(marked))
  press(view)
  view.dispatch(view.state.replaceSelection(text))
  return print(view.state)
}

describe('Enter before closing marks', () => {
  it('steps past the closing marks, so the span ends whole on its line', () => {
    expect(enter('hello **bold‸**')).toBe('hello **bold**\n‸')
    expect(enterThenType('hello **bold‸**', 'next')).toBe('hello **bold**\nnext‸')
  })

  it('every inline construct that runs to the end of the line', () => {
    expect(enter('a *it‸*')).toBe('a *it*\n‸')
    expect(enter('a _it‸_')).toBe('a _it_\n‸')
    expect(enter('a `code‸`')).toBe('a `code`\n‸')
    expect(enter('a ~~gone‸~~')).toBe('a ~~gone~~\n‸')
    expect(enter('a ==lit‸==')).toBe('a ==lit==\n‸')
  })

  it('nested: past every closing mark at once', () => {
    expect(enter('***both‸***')).toBe('***both***\n‸')
    expect(enter('**bold *both‸***')).toBe('**bold *both***\n‸')
  })

  it('in a list item: the item stays whole and the list continues', () => {
    expect(enter('- **bold‸**')).toBe('- **bold**\n- ‸')
    expect(enter('1. *it‸*')).toBe('1. *it*\n2. ‸')
    expect(enter('- [ ] `x‸`')).toBe('- [ ] `x`\n- [ ] ‸')
    expect(enter('> **q‸**')).toBe('> **q**\n> ‸')
  })

  it('is one change for one Enter: a selection move, then the newline', () => {
    const view = fakeView(makeState('hello **bold‸**'))
    press(view)
    expect(view.transactions.filter((t) => t.docChanged)).toHaveLength(1)
  })

  it('leaves the caret alone mid-line, and where the marks close nothing', () => {
    expect(enter('**a‸** b')).toBe('**a\n‸** b')
    // `** b**` is not strong: the space after the opener keeps it text.
    expect(enter('a ** b‸**')).toBe('a ** b\n‸**')
    // Marks that open, not close.
    expect(enter('a ‸**b**')).toBe('a \n‸**b**')
  })

  it('is a plain newline inside a fenced code block', () => {
    expect(enter('```\nx **b‸**\n```')).toBe('```\nx **b\n‸**\n```')
  })

  it('in a table row, the table keeps Enter', () => {
    const table = '| a | b |\n| --- | --- |\n| x | **y‸** |'
    const out = enter(table)
    // The table's own Enter (next row) ran; no `**` split across lines.
    expect(out).not.toContain('**y\n')
    const cell = '| a | b |\n| --- | --- |\n| x | **y‸**'
    expect(enter(cell)).not.toContain('**y\n')
  })
})

describe('Enter in an empty pair', () => {
  it('takes the pair away, then the newline', () => {
    expect(enter('**‸**')).toBe('\n‸')
    expect(enter('say **‸**')).toBe('say \n‸')
    expect(enter('say `‸`')).toBe('say \n‸')
  })

  it('after a list marker: the item is empty, so Enter ends the list as on any empty item', () => {
    expect(enter('- **‸**')).toBe(enter('- ‸'))
    expect(enter('- a\n- **‸**')).toBe(enter('- a\n- ‸'))
  })

  it('mid-word marks are text', () => {
    expect(enter('2**‸**')).toBe('2**\n‸**')
  })

  it('Mod-b, Enter: no stray marks', () => {
    const view = fakeView(makeState('say ‸'))
    toggleBold(view)
    expect(print(view.state)).toBe('say **‸**')
    press(view)
    expect(print(view.state)).toBe('say \n‸')
  })
})

describe('Enter on an empty nested list item', () => {
  it('moves the item out one level', () => {
    expect(enter('- one\n\t- sub\n\t- ‸')).toBe('- one\n\t- sub\n- ‸')
    expect(enter('- one\n\t- ‸')).toBe('- one\n- ‸')
    expect(enter('- one\n\t- sub\n\t\t- ‸')).toBe('- one\n\t- sub\n\t- ‸')
  })

  it('ordered: out a level, numbered for where it lands', () => {
    expect(enter('1. a\n\t1. b\n\t2. ‸')).toBe('1. a\n\t1. b\n2. ‸')
    expect(enter('1. a\n2. b\n\t1. c\n\t2. ‸')).toBe('1. a\n2. b\n\t1. c\n3. ‸')
  })

  it('a task item keeps its box', () => {
    expect(enter('- [ ] a\n\t- [ ] ‸')).toBe('- [ ] a\n- [ ] ‸')
  })

  it('a top-level empty item ends the list, right after a first item too', () => {
    // Markdown's own Enter put a blank line above this one and kept the bullet.
    expect(enter('- one\n- ‸')).toBe('- one\n‸')
    expect(enter('1. one\n2. ‸')).toBe('1. one\n‸')
    expect(enter('- [ ] one\n- [ ] ‸')).toBe('- [ ] one\n‸')
    expect(enter('- one\n- two\n- ‸')).toBe('- one\n- two\n‸')
    expect(enter('para\n\n- ‸')).toBe('para\n\n‸')
    // Indented by a space, but not inside another item: markdown's Enter.
    expect(enter('- one\n- two\n - ‸')).toBe('- one\n- two\n‸')
  })

  it('an item with text still continues the list', () => {
    expect(enter('- one\n\t- sub‸')).toBe('- one\n\t- sub\n\t- ‸')
  })
})

describe('Enter on an empty quote line', () => {
  it('leaves the quote', () => {
    expect(enter('> q\n> ‸')).toBe('> q\n‸')
    expect(enterThenType('> q\n> ‸', 'out')).toBe('> q\nout‸')
  })

  it('a quote line with text continues the quote', () => {
    expect(enter('> q‸')).toBe('> q\n> ‸')
  })

  it('a nested quote leaves one level at a time', () => {
    expect(enter('> > q\n> > ‸')).toBe('> > q\n> ‸')
  })

  it('a callout body too', () => {
    expect(enter('> [!note] Title\n> body\n> ‸')).toBe('> [!note] Title\n> body\n‸')
  })

  it('a fresh `> ` with no quote above is left to markdown', () => {
    const view = fakeView(makeState('para\n\n> ‸'))
    press(view)
    expect(view.state.doc.toString()).not.toBe('para\n\n')
  })
})
