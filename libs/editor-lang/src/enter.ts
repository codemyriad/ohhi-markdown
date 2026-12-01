/**
 * Enter, where markdown's own binding does the wrong thing for prose.
 *
 * `@codemirror/lang-markdown` continues lists and quotes on Enter, and that
 * stays. Three cases it gets wrong for someone writing notes, each answered
 * here first (`Prec.highest`) and each declining everywhere else:
 *
 * 1. **Closing marks.** `Mod-b` writes `**|**`, and after typing the caret
 *    sits before the closing `**`. A plain newline there splits the pair:
 *    `**bold` on one line, `next**` on the next, both broken. The caret steps
 *    past the closing marks first, so the bold ends on its own line. A pair
 *    with nothing in it (`**|**`) is taken away instead of left behind.
 * 2. **An empty list item.** Markdown's binding sometimes makes the list
 *    loose instead — a blank line above the item, the bullet kept — where
 *    every outliner moves a nested item out one level and ends the list on a
 *    top-level one. Enter on an empty nested item is Shift-Tab; on an empty
 *    top-level item it takes the marker away.
 * 3. **An empty quote line.** Markdown's binding writes another `> ` line
 *    under it, and only a second empty line ends the quote (taking both
 *    lines away), which reads as the key doing nothing. Enter on a line that
 *    holds only its quote marks, under a quoted line, ends the quote there —
 *    one level of it, so `> > ` steps out to `> `. As with a list, Enter on
 *    the empty line is the way out.
 *
 * In all three the document is left for markdown's own Enter (or the default
 * newline) to act on where that is what should happen next: this only puts
 * the caret, or the line, in the state from which a newline is right.
 */
import { completionStatus } from '@codemirror/autocomplete'
import { Prec, type EditorState, type Extension } from '@codemirror/state'
import { keymap, type Command } from '@codemirror/view'
import { outdentListItem } from './preview/commands.js'
import { ancestorNamed, treeAt } from './tree.js'

/** Blocks whose text is literal: Enter there is a newline and nothing else. */
const LITERAL = new Set(['FencedCode', 'CodeBlock', 'Frontmatter', 'HTMLBlock'])

/** A table row: Enter is the table's (`tableKeymap`), never a mark step. */
const TABLE = new Set(['Table'])

const LIST_ITEM = new Set(['ListItem'])

/** The mark nodes that close an inline construct. */
const CLOSING_MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark', 'HighlightMark'])

/** Only the characters inline marks are made of. */
const MARKS_ONLY = /^[*_~=`]+$/

/** A list line with a marker (and a task box) and no text. */
const EMPTY_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]*)?$/

/** A line that holds only quote marks. */
const EMPTY_QUOTE = /^(?:[ \t]{0,3}>[ \t]?)+$/

/** The last quote level of a line of quote marks, with its spacing. */
const LAST_QUOTE = /[ \t]{0,3}>[ \t]?$/

/**
 * Is `[from, to)` made up entirely of closing marks of inline nodes — each
 * the LAST child of its parent — so that stepping over it leaves every one of
 * those constructs closed behind the caret?
 */
function closingMarksOnly(state: EditorState, from: number, to: number): boolean {
  let covered = 0
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (!CLOSING_MARKS.has(node.name) || node.from < from || node.to > to) return
      const parent = node.node.parent
      if (parent && parent.lastChild?.from === node.from && parent.from < from) covered += node.to - node.from
    },
  })
  return covered === to - from
}

/**
 * What Enter should do first at the caret, as a pure function of the state:
 *
 * - `step`: move the caret to `to` (past the closing marks), then newline;
 * - `drop`: delete `[from, to)` (an empty pair of marks), then newline;
 * - `outdent`: the empty nested item moves out a level, no newline;
 * - `unlist`: the empty top-level item `[from, to)` loses its marker, no
 *   newline;
 * - `unquote`: the empty quote line `[from, to)` becomes `keep` (its outer
 *   quote levels, or nothing), no newline;
 * - null: nothing here is ours.
 */
export type EnterFix =
  | { kind: 'step'; to: number }
  | { kind: 'drop'; from: number; to: number }
  | { kind: 'outdent' }
  | { kind: 'unlist'; from: number; to: number }
  | { kind: 'unquote'; from: number; to: number; keep: string }

/**
 * The list item that starts on `pos`'s line, by the tree: `nested` when it is
 * inside another list item, `top` when it is not, null when the line is not
 * a list item at all (a `- ` the grammar reads as something else).
 */
function itemOnLine(state: EditorState, pos: number): 'nested' | 'top' | null {
  const item = ancestorNamed(state, pos, LIST_ITEM, -1)
  if (!item || item.from < state.doc.lineAt(pos).from) return null
  for (let n = item.parent; n; n = n.parent) if (n.name === 'ListItem') return 'nested'
  return 'top'
}

export function enterFix(state: EditorState): EnterFix | null {
  const { ranges, main } = state.selection
  if (ranges.length !== 1 || !main.empty) return null
  const pos = main.head
  if (ancestorNamed(state, pos, LITERAL)) return null
  const line = state.doc.lineAt(pos)
  const rest = line.text.slice(pos - line.from)

  if (rest === '') {
    // Nested by the tree, not only by the indent: an item inside another one.
    // (A top-level item written with a space before its marker is not, and
    // markdown's own Enter ends the list there.)
    // A top-level one ends the list: the marker goes and the caret stays on
    // the line. (Markdown's own Enter does that only for some items; after a
    // first item with text it put a blank line above and kept the bullet.)
    if (EMPTY_ITEM.test(line.text)) {
      const item = itemOnLine(state, pos)
      if (item === 'nested') return { kind: 'outdent' }
      return item === 'top' ? { kind: 'unlist', from: line.from, to: line.to } : null
    }
    if (EMPTY_QUOTE.test(line.text) && line.number > 1 && /^[ \t]{0,3}>/.test(state.doc.line(line.number - 1).text)) {
      // One level at a time: `> > ` is left as `> `, still in the outer quote.
      const outer = line.text.replace(LAST_QUOTE, '')
      return { kind: 'unquote', from: line.from, to: line.to, keep: outer === '' ? '' : `${outer.trimEnd()} ` }
    }
    return null
  }

  if (!MARKS_ONLY.test(rest) || ancestorNamed(state, pos, TABLE)) return null
  if (closingMarksOnly(state, pos, line.to)) return { kind: 'step', to: line.to }
  // An empty pair: the same run of marks on both sides of the caret, which
  // the grammar does not read as a construct (there is nothing inside it).
  const before = line.text.slice(0, pos - line.from)
  if (before.endsWith(rest) && !closingMarksOnly(state, pos - rest.length, pos)) {
    const lead = before.slice(0, before.length - rest.length)
    // Mid-word marks are text (`a**|**` after "a" is still an empty pair, but
    // `2**|**` could be arithmetic): only at a word boundary.
    if (lead === '' || /\s$/.test(lead)) return { kind: 'drop', from: pos - rest.length, to: pos + rest.length }
  }
  return null
}

/**
 * Enter's first step (see the file comment). Returns false after `step` and
 * `drop` on purpose: the next Enter binding — markdown's list continuation,
 * then the default newline — runs on the state this left.
 */
export const proseEnter: Command = (view) => {
  const { state } = view
  if (state.readOnly || view.composing) return false
  // An open completion list owns Enter.
  if (completionStatus(state) === 'active') return false
  const fix = enterFix(state)
  if (!fix) return false
  switch (fix.kind) {
    case 'step':
      view.dispatch({ selection: { anchor: fix.to }, userEvent: 'select' })
      return false
    case 'drop':
      view.dispatch({ changes: { from: fix.from, to: fix.to }, userEvent: 'delete' })
      // The line the pair left may itself be ours — an item that is empty
      // now. (No loop: nothing follows the caret any more, so no second drop.)
      return proseEnter(view)
    case 'outdent':
      return outdentListItem(view)
    case 'unlist':
      view.dispatch({
        changes: { from: fix.from, to: fix.to },
        selection: { anchor: fix.from },
        userEvent: 'delete',
      })
      return true
    case 'unquote':
      view.dispatch({
        changes: { from: fix.from, to: fix.to, insert: fix.keep },
        selection: { anchor: fix.from + fix.keep.length },
        userEvent: 'delete',
      })
      return true
  }
}

/** `proseEnter` above markdown's own Enter and the default one. */
export function proseEnterKeymap(): Extension {
  return Prec.highest(keymap.of([{ key: 'Enter', run: proseEnter }]))
}
