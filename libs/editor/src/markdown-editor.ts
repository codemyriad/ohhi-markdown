/**
 * Plain-markdown CM6 editor factory. Framework-free: the Svelte wrapper
 * (MarkdownEditor.svelte) manages lifecycle only; CM6 owns the editing
 * surface and the DOM under `parent`.
 *
 * All colour comes from --ed-* custom properties (see theme.ts). Everything
 * a host can change at runtime lives in a Compartment, so the view is
 * reconfigured rather than recreated — recreating it would tear down the
 * Y.Text binding and lose cursor, scroll and undo history.
 */
import { defaultKeymap, indentLess } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { indentUnit } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import type { Awareness } from 'y-protocols/awareness'
import type { EngineDoc } from '@ohhi/sync'
import {
  fenceLanguages,
  Frontmatter,
  Highlight,
  indentListItem,
  insertIndent,
  livePreview,
  outdentListItem,
  previewMode,
  proseEditing,
  Tag,
  toggleTask,
  type ViewMode,
  WikiLink,
  wikiLinkExtensions,
} from '@ohhi/editor-lang'
import { attachmentDrop } from './attachments.js'
import {
  createCollabExtensions,
  createUndoManager,
  localAwareness,
  type CollabUndoManager,
  type CollabUser,
} from './binding.js'
import { editorKeymap, FORMAT_COMMANDS, type EditorKey, type FormatBindings } from './format.js'
import { editorTheme, themeModeCompartment } from './theme.js'
import { typewriterCompartment, typewriterExtension } from './typewriter.js'
import { sameTypingAids, TYPING_DEFAULTS, typingCompartment, typingExtension, type TypingAids } from './typing.js'

/**
 * The fenced-code grammars, less the one that evaluates code: the legacy Pug
 * mode test-compiles attribute values with `Function(…)`, which the Content
 * Security Policy forbids (no 'unsafe-eval'; docs/desktop-builds.md), so a
 * ```pug fence logged a CSP violation on every highlight. A Pug fence is
 * plain code now.
 */
const CODE_LANGUAGES = languages.filter((l) => l.name !== 'Pug')

/** Host-supplied extensions (wikilinks, completion, …), swappable at runtime. */
const hostCompartment = new Compartment()

/**
 * The Y.Text binding and its remote cursors, reconfigured when the doc's
 * awareness changes (`setAwareness`) so a new awareness for the SAME doc never
 * costs the view: a rebuild puts the caret at 0 and the scroll at the top.
 */
const collabCompartment = new Compartment()

/**
 * The host's read-only switch (`setReadOnly`), apart from Reading mode's: a
 * surgery that moves the note's doc holds the view still without rebuilding it.
 */
const readOnlyCompartment = new Compartment()

function readOnlyExtension(on: boolean): Extension[] {
  // Only ever `true` facets: both combine first-value-wins, so a `false` here
  // would override Reading mode's `true`.
  return on ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []
}

/**
 * The editor's own keys (`Mod-l` + the format table), reconfigured when the
 * host's resolved keymap changes (quiet-shell F10) — a rebind or a `[]` in a
 * keymap file reaches CM6, not only the shell's capture-phase handler.
 */
const keysCompartment = new Compartment()

/** Every key the editor binds itself, by the id a host's keymap rebinds it with. */
const EDITOR_KEYS: readonly EditorKey[] = [
  { id: 'edit.toggle-checkbox', run: toggleTask, keys: 'Mod+l' },
  // Only on a list line; anywhere else they return false and Tab is untouched.
  { id: 'edit.indent-list', run: indentListItem, keys: 'Tab' },
  { id: 'edit.outdent-list', run: outdentListItem, keys: 'Shift+Tab' },
  ...FORMAT_COMMANDS,
]

function editorKeys(bindings: FormatBindings | undefined): Extension {
  // Above defaultKeymap, and explicitly so: a binding that only wins by
  // sitting earlier in the array is one refactor away from not winning.
  // Above defaultKeymap: Mod-i is its selectParentSyntax.
  return Prec.high(keymap.of(editorKeymap(EDITOR_KEYS, bindings)))
}

/**
 * The view mode (read-shaping B3): Live / Source / Reading are one view
 * reconfigured, never three views. Reading is the only mode that changes
 * editability; the decorations read `previewMode` for the rest.
 */
const modeCompartment = new Compartment()

function modeExtensions(mode: ViewMode): Extension[] {
  const ext: Extension[] = [previewMode.of(mode)]
  if (mode === 'reading') ext.push(EditorState.readOnly.of(true), EditorView.editable.of(false))
  return ext
}

/**
 * The scroller's bottom padding, as a scroll margin. A host pads
 * `.cm-scroller` at the bottom so the last line can scroll clear of what
 * floats over the editor (the web shell's format bar), but CM6 keeps the caret
 * in view against the scroller's whole box, padding included — so the line
 * being typed could sit behind the bar. As a margin, the caret is kept above
 * it. Read on every measure, so it follows the padding as the bar comes and
 * goes; one computed-style read, during CM6's measure phase, when layout is
 * being read anyway. Nothing when there is no padding.
 */
export function scrollerPaddingMargin(view: EditorView): { bottom: number } | null {
  const bottom = Number.parseFloat(getComputedStyle(view.scrollDOM).paddingBottom)
  return bottom > 0 ? { bottom } : null
}

export interface MarkdownEditorOptions {
  doc: EngineDoc
  awareness: Awareness | null
  user: CollabUser
  readOnly?: boolean
  /** Initial view mode; `setMode` changes it in place. Default `live`. */
  mode?: ViewMode
  /** Drives only CM6's own dark/light base rules; all colours come from CSS. */
  dark?: boolean
  /**
   * Extra CM6 extensions from the host (language extras, decorations,
   * completion sources). Reconfigurable via `setExtensions` — pass a STABLE
   * array or the caller will churn the compartment on every render.
   */
  extensions?: Extension[]
  /**
   * The doc's undo manager, owned by the host so the stack outlives this view
   * (tab-groups B2: a tab switch destroys the view, not the history). Omit it
   * and the view makes a view-lifetime one.
   */
  undoManager?: CollabUndoManager
  /**
   * The host's resolved bindings for the `format.*` commands (absent id =
   * default, `[]` = unbound); `setFormatBindings` changes them in place.
   */
  formatBindings?: FormatBindings
  /**
   * Keep the caret's line vertically centred while typing (quiet-shell
   * Decision 5, the layout's `editor.typewriter`); `setTypewriter` toggles it.
   */
  typewriter?: boolean
  /**
   * Spell checking, autocorrect and sentence capitalisation (Settings ›
   * Editor); `setTyping` changes them in place. Default: all on.
   */
  typing?: TypingAids
}

/**
 * Where a view was when it went away: enough to put a tab back exactly where
 * its reader left it (tab-groups B2). Plain data — it is persisted with the
 * pane tree, so it must survive JSON.
 */
export interface EditorResumeState {
  cursor: { anchor: number; head: number }
  /** `scrollDOM.scrollTop`, in pixels. */
  scroll: number
}

export interface MarkdownEditorHandle {
  view: EditorView
  /**
   * Bind the remote cursors to another awareness of the same doc (null: a
   * local one) — the Y.Text binding, the caret, the scroll and the undo stack
   * stay as they are.
   */
  setAwareness(awareness: Awareness | null): void
  /** The host's read-only switch — one dispatch, no rebuild. */
  setReadOnly(on: boolean): void
  /** One dispatch: no teardown, no Y.Text rebind. */
  setDark(dark: boolean): void
  /** Swap the host extension set in place. */
  setExtensions(extensions: Extension[]): void
  /** Live / Source / Reading — one dispatch, same document, same scroll. */
  setMode(mode: ViewMode): void
  /** Typewriter scrolling on or off — one dispatch, no rebuild. */
  setTypewriter(on: boolean): void
  /** Spell checking, autocorrect and capitalisation — one dispatch, no rebuild. */
  setTyping(aids: TypingAids): void
  /** Re-key the format commands (quiet-shell F10) — one dispatch. */
  setFormatBindings(bindings: FormatBindings): void
  /**
   * Put the caret at `offset` and scroll it into view — what a search result
   * does on Enter. Clamped to the document, so a stale offset (the note
   * changed since the hit was computed) lands at the end rather than throwing.
   */
  reveal(offset: number): void
  /**
   * The resume point of this view — read it BEFORE the view is destroyed
   * (tab-groups B2).
   */
  capture(): EditorResumeState
  /** Put a captured resume point back. Clamped to the current document. */
  restore(state: EditorResumeState): void
  destroy(): void
}

export function createMarkdownEditor(
  parent: HTMLElement,
  opts: MarkdownEditorOptions
): MarkdownEditorHandle {
  // The awareness the cursors are bound to; `own` is the local one this view
  // made when the host had none, and is this view's to destroy.
  let awareness = opts.awareness
  let own: Awareness | null = null
  // The undo manager outlives an awareness swap: without the host's, one is
  // made here once, rather than yCollab minting a new one per binding.
  const undoManager = opts.undoManager ?? createUndoManager(opts.doc)
  const collab = (aw: Awareness | null): Extension[] => {
    own?.destroy()
    own = aw ? null : localAwareness(opts.doc)
    return createCollabExtensions(opts.doc, aw ?? own, opts.user, undoManager)
  }
  const extensions = [
    // Collab FIRST: in CM6 earlier array entries have HIGHER precedence, so
    // this is what actually makes yUndo win over @codemirror/commands' undo.
    // (It also works today only because history() is not installed; do not
    // rely on position alone when adding keymaps — use Prec.high.)
    collabCompartment.of(collab(opts.awareness)),
    hostCompartment.of(opts.extensions ?? []),
    modeCompartment.of(modeExtensions(opts.mode ?? 'live')),
    typewriterCompartment.of(typewriterExtension(opts.typewriter ?? false)),
    typingCompartment.of(typingExtension(opts.typing ?? TYPING_DEFAULTS)),
    // The format keys (Mod-b/i/k) live here too, so they work in any host
    // that mounts this editor. In the shell the registry's capture-phase
    // handler sees the chord first and stops it, so it never fires twice;
    // these answer when the registry does not (no shell, a pane mode, or a
    // chord the registry let through). The shell hands its resolved keymap
    // over, so a cleared binding is cleared here too.
    keysCompartment.of(editorKeys(opts.formatBindings)),
    // Tab off a list line (E2): a tab at the caret, Shift+Tab outdents —
    // below the list keys (Prec.high, which take a list line) and below the
    // completion's own Tab while its list is open. Not in Reading (both
    // decline when read-only). Escape-then-Tab still leaves the editor: that
    // is CM6's tab-focus mode, which a Tab binding does not disable.
    keymap.of([{ key: 'Tab', run: insertIndent, shift: indentLess }]),
    keymap.of(defaultKeymap),
    // GFM is the base because the vault is GFM: tables, task lists,
    // strikethrough and bare URLs (3,005 of them) do not parse without it.
    // Wikilinks are part of the language here too, not an optional extra: 29%
    // of the notes carry one. The BEHAVIOUR (resolve/open/create) is what
    // varies per host, and that arrives through the wikiLinkHost facet — see
    // the host compartment above.
    markdown({
      base: markdownLanguage,
      extensions: [WikiLink, Tag, Highlight, Frontmatter],
      // Lazy-loaded grammars for fenced code: js/rust/bash/jsx/ts alone are
      // 369 of the vault's 527 fences.
      codeLanguages: CODE_LANGUAGES,
    }),
    // The same list names a fence's language in completion and on the code
    // card's chip (E3): name + aliases, the two fields completion reads.
    fenceLanguages.of(CODE_LANGUAGES.map((l) => ({ name: l.name, alias: l.alias }))),
    // The vault indents lists with tabs and reads them at four columns, and a
    // rendered bullet has to sit where the tab put it (read-shaping B1).
    EditorState.tabSize.of(4),
    indentUnit.of('\t'),
    ...wikiLinkExtensions(),
    // After the wikilink extensions: live preview's plain-click rule only
    // applies where a link is RENDERED, and V2c's Mod-click keeps the rest.
    ...livePreview(),
    // Pasting and dropping pictures (E5): inert until the host provides
    // `attachmentHost`, and then before CM6's own paste/drop (which would read
    // the file as text) because domEventHandlers run in precedence order.
    attachmentDrop(),
    // Bracket pairs ( [ { ` — never quotes — and `*` `_` `=` `~` wrapping a
    // selection (E2).
    proseEditing(),
    EditorView.lineWrapping,
    EditorView.scrollMargins.of(scrollerPaddingMargin),
    // CM6 renders the content as role="textbox"; without a name it is an
    // unlabelled input to assistive tech (and to the axe gate).
    EditorView.contentAttributes.of({ 'aria-label': 'Note text' }),
    editorTheme(opts.dark ?? false),
  ]
  extensions.push(readOnlyCompartment.of(readOnlyExtension(opts.readOnly ?? false)))
  const view = new EditorView({
    // Initial doc must mirror the Y.Text — ySync only relays subsequent deltas.
    state: EditorState.create({ doc: opts.doc.getText(), extensions }),
    parent,
  })
  // What the mode compartment is actually configured for. The wrapper applies
  // the `mode` prop through an effect that also runs on mount, so without this
  // every view would reconfigure itself once for the mode it already has.
  let current = opts.mode ?? 'live'
  let typewriter = opts.typewriter ?? false
  let typing = opts.typing ?? TYPING_DEFAULTS
  let readOnly = opts.readOnly ?? false
  return {
    view,
    setAwareness(next) {
      if (next === awareness) return
      const previous = awareness
      awareness = next
      // Two steps. CM6 keeps a plugin instance across a reconfigure that still
      // lists it, and y-codemirror's plugins read their awareness once, when
      // they are constructed: emptying the compartment first is what makes
      // the second step construct them over the new one. Both dispatches are
      // synchronous, so no Y.Text change can fall between them.
      view.dispatch({ effects: collabCompartment.reconfigure([]) })
      view.dispatch({ effects: collabCompartment.reconfigure(collab(next)) })
      // Our caret is not in the old one any more (a destroyed one has no state).
      if (previous?.getLocalState()) previous.setLocalStateField('cursor', null)
    },
    setReadOnly(on) {
      if (on === readOnly) return
      readOnly = on
      view.dispatch({ effects: readOnlyCompartment.reconfigure(readOnlyExtension(on)) })
    },
    setDark(dark) {
      view.dispatch({
        effects: themeModeCompartment.reconfigure(EditorView.darkTheme.of(dark)),
      })
    },
    setExtensions(next) {
      view.dispatch({ effects: hostCompartment.reconfigure(next) })
    },
    setFormatBindings(bindings) {
      view.dispatch({ effects: keysCompartment.reconfigure(editorKeys(bindings)) })
    },
    setTypewriter(on) {
      if (on === typewriter) return
      typewriter = on
      view.dispatch({ effects: typewriterCompartment.reconfigure(typewriterExtension(on)) })
    },
    setTyping(aids) {
      if (sameTypingAids(aids, typing)) return
      typing = { ...aids }
      view.dispatch({ effects: typingCompartment.reconfigure(typingExtension(typing)) })
    },
    setMode(mode) {
      if (mode === current) return
      current = mode
      view.dispatch({ effects: modeCompartment.reconfigure(modeExtensions(mode)) })
    },
    reveal(offset) {
      const pos = Math.max(0, Math.min(offset, view.state.doc.length))
      view.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: 'center' }),
        scrollIntoView: false,
      })
      view.focus()
    },
    capture() {
      const { anchor, head } = view.state.selection.main
      return { cursor: { anchor, head }, scroll: view.scrollDOM.scrollTop }
    },
    restore(state) {
      const max = view.state.doc.length
      const clamp = (n: number): number => Math.max(0, Math.min(n, max))
      view.dispatch({
        selection: { anchor: clamp(state.cursor.anchor), head: clamp(state.cursor.head) },
        // The saved scroll is the resume point, not the caret: scrolling to
        // the selection here would fight the assignment below.
        scrollIntoView: false,
      })
      // A view mounted this tick has no measured height yet, so assigning
      // scrollTop now would clamp to 0. requestMeasure runs after layout.
      view.requestMeasure({
        read: () => state.scroll,
        write: (top) => {
          view.scrollDOM.scrollTop = top
        },
      })
    },
    destroy: () => {
      view.destroy()
      own?.destroy()
      own = null
      if (!opts.undoManager) undoManager.destroy()
    },
  }
}
