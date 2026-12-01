<script lang="ts">
  /**
   * One overlay, three providers: quick-open (Mod+O), command palette
   * (Mod+Shift+P) and vault search (Mod+Shift+F) differ only in what fills the
   * list and what Enter does. Building three overlays would have meant three
   * keyboard models and three focus bugs.
   *
   * Everything it renders is already in memory — the index answers in under a
   * millisecond on the real vault — so there is no debounce, no spinner and no
   * loading state. That absence is the feature (parent R4.1).
   */
  import type { Snippet } from 'svelte'
  import { LL } from '@ohhi/i18n/i18n-svelte'
  import { segments, type Span } from '../highlight.js'
  import type { RootId } from '../resources.svelte.js'
  import Dialog from '../ui/Dialog.svelte'
  import RootPill from './RootPill.svelte'

  export interface PaletteRow {
    /** Stable key AND what Enter acts on. */
    id: string
    title: string
    /** Highlight ranges into `title`. */
    spans?: Span[]
    subtitle?: string
    /** Right-aligned hint: a key binding, a match count. */
    hint?: string
    /** The resource root a file row comes from (settings-shaping ST6): drawn as its pill. */
    root?: RootId
    /** Short words beside the pill ("shadows built in", "can’t be used"). */
    tags?: { text: string; error?: boolean }[]
    /** Extra lines under the row (search snippets). */
    detail?: { text: string; spans: Span[] }[]
    /** Character offset to land the caret on when this row is picked. */
    offset?: number
  }

  interface Props {
    placeholder: string
    testid: string
    rows: PaletteRow[]
    /** Shown instead of the list when there are no rows. */
    empty?: string
    query: string
    onQuery: (q: string) => void
    /** Search results carry snippets; the switcher does not need the room. */
    width?: 'md' | 'lg'
    /** `background` = Mod+Enter / Mod+click: open a tab but stay here (B5). */
    onPick: (row: PaletteRow, opts?: { background?: boolean }) => void
    onClose: () => void
    footer?: Snippet
  }

  let {
    placeholder,
    testid,
    rows,
    empty,
    query,
    onQuery,
    width = 'md',
    onPick,
    onClose,
    footer,
  }: Props = $props()

  let active = $state(0)
  let listEl = $state<HTMLUListElement>()

  // Any change to the result set puts the cursor back on the best match —
  // otherwise typing one more character silently moves the selection.
  $effect(() => {
    rows.length
    active = 0
  })

  function move(delta: number): void {
    if (rows.length === 0) return
    active = (active + delta + rows.length) % rows.length
    listEl?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) {
      e.preventDefault()
      move(1)
    } else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const row = rows[active]
      if (row) onPick(row, { background: e.metaKey || e.ctrlKey })
    } else if (e.key === 'Home') {
      e.preventDefault()
      active = 0
    } else if (e.key === 'End') {
      e.preventDefault()
      active = Math.max(rows.length - 1, 0)
    }
  }

</script>

<Dialog
  layer="palette"
  align="top"
  title={placeholder}
  hideTitle
  flush
  {testid}
  width={width === 'lg' ? 'xl' : 'md'}
  {onClose}
>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div onkeydown={onKeydown} role="none">
    <input
      data-testid="{testid}-input"
      value={query}
      oninput={(e) => onQuery(e.currentTarget.value)}
      {placeholder}
      aria-label={placeholder}
      autocomplete="off"
      spellcheck="false"
      class="w-full border-b border-base-300 bg-transparent px-4 py-3 text-sm text-base-content
        placeholder:text-base-content/70 focus:outline-none"
    />

    {#if rows.length === 0}
      <p data-testid="{testid}-empty" class="px-4 py-6 text-center text-xs text-base-content/70">
        {empty ?? $LL.web.palette.no_matches()}
      </p>
    {:else}
      <ul
        bind:this={listEl}
        data-testid="{testid}-results"
        class="max-h-[52vh] overflow-y-auto py-1"
      >
        {#each rows as row, i (row.id)}
          <li data-row={i}>
            <button
              type="button"
              data-testid="{testid}-row"
              data-row-id={row.id}
              aria-current={i === active}
              onclick={(e) => onPick(row, { background: e.metaKey || e.ctrlKey })}
              onmousemove={() => (active = i)}
              class="flex min-h-ed-row w-full flex-col justify-center gap-0.5 px-4 py-2 text-left
                {i === active ? 'bg-primary/15' : 'hover:bg-base-200'}"
            >
              <span class="flex w-full items-baseline gap-2">
                <span class="min-w-0 flex-1 truncate text-sm text-base-content">
                  {#each segments(row.title, row.spans) as seg}{#if seg.hit}<mark
                        class="bg-transparent font-semibold text-primary">{seg.text}</mark
                      >{:else}{seg.text}{/if}{/each}
                </span>
                {#if row.root}
                  <span class="flex shrink-0 items-center gap-1.5 text-[11px]" data-testid="{testid}-source">
                    <RootPill root={row.root} />
                    {#each row.tags ?? [] as tag (tag.text)}
                      <span class={tag.error ? 'text-error' : 'text-base-content/80'}>{tag.text}</span>
                    {/each}
                  </span>
                {/if}
                {#if row.hint}
                  <span class="shrink-0 font-ed-mono text-[10px] text-base-content/70"
                    >{row.hint}</span
                  >
                {/if}
              </span>
              {#if row.subtitle}
                <span class="truncate text-xs text-base-content/70">{row.subtitle}</span>
              {/if}
              {#each row.detail ?? [] as line}
                <span class="truncate font-ed-mono text-[11px] text-base-content/70">
                  {#each segments(line.text, line.spans) as seg}{#if seg.hit}<mark
                        class="rounded-sm bg-primary/25 text-base-content">{seg.text}</mark
                      >{:else}{seg.text}{/if}{/each}
                </span>
              {/each}
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if footer}
      <div class="border-t border-base-300 px-4 py-2 text-[11px] text-base-content/70">
        {@render footer()}
      </div>
    {/if}
  </div>
</Dialog>
