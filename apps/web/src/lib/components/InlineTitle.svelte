<script lang="ts">
  /**
   * The inline title (foundations round 2, P3): the note's name as an
   * editable heading at the top of its body, as Obsidian draws it. Editing it
   * renames the file — through `file-actions.renameNote`, so the checks, the
   * refusal wording and the journaled rename are the tree's own.
   *
   * It lives OUTSIDE CodeMirror: the pane mounts it into the view's scroller
   * as its first child, above the gutters and the content (`Pane.svelte`), so
   * it scrolls with the note but is never part of the document, the
   * selection or the undo stack — the editor's focus handling and the tab's
   * resume point never see it.
   *
   * A real `<input>` inside an `<h1>` — no `contenteditable` — so it reads as
   * a heading named by the note's title and edits as a text field.
   *   Enter         commit, then into the note's first line
   *   Tab / ↓       the same: the title is the line above line one
   *   Escape        put the name back
   *   blur          commit
   * A refused name (illegal characters, a name already in the folder) is
   * flashed by `renameNote` and the field goes back to the current name.
   *
   * A note that was just made (`naming`, `navigation-shaping` N1) mounts with
   * the focus here and its placeholder name selected: typing replaces it.
   */
  import { tick } from 'svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'

  interface Props {
    /** The note's vault path; the title is its basename without `.md`. */
    path: string
    /** Rename to `name` (no extension). Resolves the new path, or null when refused. */
    onRename: (name: string) => Promise<string | null>
    /** Move the caret into the note's first line. */
    onExit: () => void
    /** The note was just created: take the focus, the whole name selected. */
    naming?: boolean
  }

  let { path, onRename, onExit, naming = false }: Props = $props()

  /** Longer than a closing dialog takes to give the focus back; shorter than a person takes to act. */
  const RECLAIM_MS = 60

  const title = $derived(path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, ''))

  let input = $state<HTMLInputElement>()
  let draft = $state('')
  let editing = $state(false)
  let committing = false
  /** Renamed: this title belongs to a path that no longer exists, and the pane remounts it. */
  let renamed = false

  // The field follows the note's name whenever the person is not typing in it
  // (a rename from the tree, a peer's rename).
  $effect.pre(() => {
    const next = title
    if (!editing) draft = next
  })

  /**
   * Once, at mount, after the flush that puts the name in the field —
   * selecting before it would select nothing.
   *
   * And once more a beat later if the focus was taken away without the
   * person doing anything: a note made from the command palette mounts while
   * the palette is closing, and a closing dialog hands the focus back to
   * whatever had it before — a moment AFTER it closes, which can be after
   * this. A key or a pointer press in between means the person has moved on,
   * and the focus is theirs.
   */
  $effect(() => {
    if (!naming) return
    let theirs = false
    const claim = (): void => {
      if (theirs || !input || document.activeElement === input) return
      input.focus()
      input.select()
    }
    const acted = (): void => {
      theirs = true
    }
    window.addEventListener('keydown', acted, true)
    window.addEventListener('pointerdown', acted, true)
    void tick().then(claim)
    const again = setTimeout(() => {
      claim()
      stop()
    }, RECLAIM_MS)
    function stop(): void {
      clearTimeout(again)
      window.removeEventListener('keydown', acted, true)
      window.removeEventListener('pointerdown', acted, true)
    }
    return stop
  })

  /** True when there is nothing left to do (unchanged, or renamed); false when refused. */
  async function commit(): Promise<boolean> {
    if (committing || renamed) return true
    const name = draft.trim()
    if (!name || name === title) {
      draft = title
      return true
    }
    committing = true
    try {
      const to = await onRename(name)
      if (to === null) {
        draft = title
        input?.select()
        return false
      }
      renamed = to !== path
      return true
    } finally {
      committing = false
    }
  }

  async function leave(): Promise<void> {
    if (await commit()) {
      editing = false
      onExit()
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.isComposing) return
    if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
      e.preventDefault()
      e.stopPropagation()
      void leave()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      draft = title
      editing = false
      input?.blur()
    }
  }
</script>

<!-- svelte-ignore a11y_missing_content -- the field's value is the heading's
     text: an embedded textbox contributes its value to the accessible name -->
<h1 class="ed-inline-title-h" data-testid="inline-title">
  <input
    bind:this={input}
    bind:value={draft}
    data-testid="inline-title-input"
    aria-label={$LL.web.note.inline_title()}
    spellcheck="false"
    autocomplete="off"
    enterkeyhint="done"
    onfocus={() => (editing = true)}
    onblur={() => {
      void commit().then(() => (editing = false))
    }}
    {onkeydown}
  />
</h1>

<style>
  /* The pane puts the title's host into CM6's scroller (a flex row) as its
     first child: wrapping gives it a row of its own above the gutters and
     the text. `order` keeps it first should CM6 ever put a node ahead of it. */
  :global(.cm-scroller.ed-titled) {
    flex-wrap: wrap;
  }
  :global(.ed-inline-title) {
    order: -1;
    flex: 0 0 100%;
    min-width: 0;
  }
  .ed-inline-title-h {
    /* The same column as the text below: the measure, centred, the line's inset. */
    max-width: var(--ed-measure);
    margin: 0 auto;
    padding: 1.5rem 1rem 0;
    font-family: var(--ed-font-prose);
    font-size: var(--ed-h1-size);
    font-weight: var(--ed-heading-weight);
    line-height: 1.25;
    color: var(--ed-title);
  }
  input {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    color: inherit;
    caret-color: var(--ed-caret);
    text-overflow: ellipsis;
    outline: none;
  }
</style>
