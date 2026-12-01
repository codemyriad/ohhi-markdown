// @vitest-environment jsdom
/**
 * Home (`navigation-shaping` N5). What it has to get right is the shape, not
 * the matching: one field that finds a note or names a new one, the folder
 * shelf in the order the usage counts give, favourites and tab groups cut at
 * six rows, and a Recent list that stays FOLDED until asked. The matcher
 * itself is the index's, tested there; the counts are `folder-usage.test.ts`'s.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import { createFavourites, favouritesContext, type Favourite, type Favourites } from '../favourites.svelte.js'
import { recordStoredOpen } from '../folder-usage.js'
import type { GroupShell } from '../group-ui.svelte.js'
import type { GroupRow } from '../groups.js'
import type { SavedGroup } from '../panes.js'
import { devicePersonalStore } from '../personal-store.js'
import { fakeViewShell } from '../readouts.fixture.js'
import { MemStorage, dropStorage, useMemStorage } from '../storage.fixture.js'
import { viewShellContext, type ViewShell } from '../views.js'
import type { PaneShell } from '../workspace-panes.svelte.js'
import type { Workspace } from '../workspace.svelte.js'
import Home, { type PickerRow } from './Home.svelte'

const t = getLL().web.home
const TESTID = 'empty-tab:p1'
const NOW = 20_000 * 24 * 60 * 60 * 1000
const FILES = [
  { path: 'inbox.md', kind: 'text', guid: 'g0' },
  { path: 'Archive/old.md', kind: 'text', guid: 'g1' },
  { path: 'Projects/plan.md', kind: 'text', guid: 'g2' },
  { path: 'Projects/2026/q1.md', kind: 'text', guid: 'g3' },
  { path: 'Reading/list.md', kind: 'text', guid: 'g4' },
]
const PATHS = FILES.map((f) => f.path)

beforeEach(() => {
  useMemStorage()
})
afterEach(() => {
  cleanup()
  dropStorage()
  vi.resetAllMocks()
})

/** The shell's quick-open, in miniature: substring hits with their span. */
async function fakeSearch(query: string): Promise<PickerRow[]> {
  if (!query) return []
  return PATHS.filter((p) => p.includes(query)).map((p) => ({
    path: p,
    spans: [{ from: p.indexOf(query), to: p.indexOf(query) + query.length }],
  }))
}

async function listOf(items: Favourite[]): Promise<Favourites> {
  const storage = new MemStorage()
  const favourites = createFavourites({ storeFor: (room) => devicePersonalStore(room, { storage, events: null }) })
  favourites.attach('room-a')
  await Promise.resolve()
  await Promise.resolve()
  for (const item of items) favourites.add(item)
  return favourites
}

const groupRow = (over: Partial<GroupRow> & Pick<GroupRow, 'id' | 'name'>): GroupRow => ({
  color: 1,
  count: 0,
  lastActive: 0,
  open: false,
  groupId: null,
  savedId: null,
  paneId: null,
  here: false,
  ...over,
})

interface Shown {
  favourites?: Favourite[]
  rows?: GroupRow[]
  saved?: SavedGroup[]
  /** Paths of an open group, by group id. */
  openPaths?: Record<string, string[]>
  recent?: string[]
  shell?: Partial<ViewShell>
  doors?: boolean
  /** The person asked for Home in this pane just before it was drawn. */
  asked?: boolean
  search?: (query: string) => Promise<PickerRow[]>
}

async function show(opts: Shown = {}) {
  const onPick = vi.fn()
  const onNew = vi.fn()
  const onCreate = vi.fn()
  const openRow = vi.fn()
  const flash = vi.fn()
  const shell = fakeViewShell(NOW, opts.shell)
  const favourites = await listOf(opts.favourites ?? [])
  const workspace = { room: 'room-a', ui: { files: FILES }, flash } as unknown as Workspace
  let focusTick = $state(0)
  let focusPane: string | null = opts.asked ? 'p1' : null
  const panes = {
    layout: {},
    savedGroups: opts.saved ?? [],
    groupPaths: (id: string) => opts.openPaths?.[id] ?? [],
    get homeFocusTick() {
      return focusTick
    },
    takeHomeFocus: (paneId: string) => {
      if (focusPane !== paneId) return false
      focusPane = null
      return true
    },
  } as unknown as PaneShell
  /** The person asked for Home (or a new tab) in a pane. */
  const askFocus = (paneId: string): void => {
    focusPane = paneId
    focusTick++
  }
  const groups = { rows: () => opts.rows ?? [], openRow } as unknown as GroupShell
  render(Home, {
    props: {
      workspace,
      panes,
      paneId: 'p1',
      groups,
      search: opts.search ?? fakeSearch,
      recent: () => opts.recent ?? ['Projects/plan.md', 'Reading/list.md'],
      onPick,
      onNew,
      onCreate,
      bindings: { newNote: 'Ctrl+N' },
      testid: TESTID,
      ...(opts.doors ? { onCustomise: vi.fn(), onAgents: vi.fn() } : {}),
    },
    context: new Map<symbol, unknown>([...viewShellContext(shell), ...favouritesContext(favourites)]),
  })
  return { onPick, onNew, onCreate, openRow, shell, favourites, askFocus, input: screen.getByTestId(`${TESTID}-input`) }
}

const rows = (): HTMLElement[] => screen.queryAllByTestId(`${TESTID}-row`)
const tiles = (): string[] =>
  within(screen.getByTestId(`${TESTID}-shelf`))
    .getAllByRole('button')
    .map((b) => b.getAttribute('data-testid')!.replace(`${TESTID}-folder:`, ''))

describe('Home: the page', () => {
  it('has its sections under one heading each, in order, and adds no landmark of its own', async () => {
    await show({
      favourites: [{ path: 'Reading/list.md', kind: 'note' }],
      rows: [groupRow({ id: 'saved:s1', name: 'Research', savedId: 's1' })],
    })
    // Two panes can both be on Home, and the navigator has a Favourites region already.
    expect(screen.queryAllByRole('region')).toEqual([])
    const headings = screen.getAllByRole('heading').map((h) => `${h.tagName}:${h.textContent!.trim()}`)
    expect(headings).toEqual([
      `H2:${t.title()}`,
      `H3:${t.folders.heading()}`,
      `H3:${getLL().web.favourites.heading()}`,
      `H3:${t.groups.heading()}`,
      `H3:${t.recent()}`,
    ])
  })

  it('the field comes first and says what it does', async () => {
    const { input } = await show()
    expect(input).toHaveAccessibleName(t.field.label())
    const controls = within(screen.getByTestId(TESTID)).getAllByRole('button')
    expect(input.compareDocumentPosition(controls[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Home: the field', () => {
  const options = (): HTMLElement[] => screen.queryAllByRole('option')
  const create = (): HTMLElement | null => screen.queryByTestId(`${TESTID}-create`)

  it('is a combobox over a listbox: roles, the controlled list and the option the cursor is on', async () => {
    const user = userEvent.setup()
    const { input } = await show()
    expect(input).toHaveAttribute('role', 'combobox')
    expect(input).toHaveAttribute('aria-expanded', 'false')
    expect(input).not.toHaveAttribute('aria-controls')
    expect(input).not.toHaveAttribute('aria-activedescendant')

    await user.type(input, 'Projects')
    const list = await screen.findByRole('listbox', { name: t.field.results() })
    await waitFor(() => expect(options()).toHaveLength(3))
    expect(input).toHaveAttribute('aria-expanded', 'true')
    expect(input).toHaveAttribute('aria-controls', list.id)
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    expect(options()[1]).toHaveAttribute('aria-selected', 'false')
    expect(input).toHaveAttribute('aria-activedescendant', options()[0].id)
    // The keyboard never leaves the field: no option is a tab stop or a button.
    expect(within(list).queryAllByRole('button')).toEqual([])
    expect(document.activeElement).toBe(input)

    await user.keyboard('{ArrowDown}')
    expect(options()[1]).toHaveAttribute('aria-selected', 'true')
    expect(input).toHaveAttribute('aria-activedescendant', options()[1].id)
    await user.keyboard('{ArrowUp}{ArrowUp}')
    // Up from the first wraps to the last: the create row.
    expect(options()[2]).toHaveAttribute('aria-selected', 'true')
    expect(options()[2]).toBe(create())
  })

  it('filters with the shell’s search, and the results replace everything below', async () => {
    const user = userEvent.setup()
    const { input } = await show({ favourites: [{ path: 'Reading/list.md', kind: 'note' }] })
    expect(screen.getByTestId(`${TESTID}-folders`)).toBeInTheDocument()

    await user.type(input, 'plan')
    await waitFor(() => expect(rows()).toHaveLength(1))
    // The note's name first — never its `.md` — and the folder after it.
    expect(rows()[0]).toHaveTextContent('plan')
    expect(rows()[0]).not.toHaveTextContent('.md')
    expect(rows()[0]).toHaveTextContent('Projects')
    // The hit is marked, the way the palette marks its own.
    expect(rows()[0].querySelector('mark')?.textContent).toBe('plan')
    // One thing is on screen at a time.
    expect(screen.queryByTestId(`${TESTID}-folders`)).toBeNull()
    expect(screen.queryByTestId(`${TESTID}-favourites`)).toBeNull()
    expect(screen.queryByTestId(`${TESTID}-recent`)).toBeNull()

    await user.clear(input)
    expect(await screen.findByTestId(`${TESTID}-recent`)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId(`${TESTID}-folders`)).toBeInTheDocument()
  })

  it('Enter opens the top result; the arrows move the cursor first', async () => {
    const user = userEvent.setup()
    const { onPick, onCreate, input } = await show()

    await user.type(input, 'Projects')
    await waitFor(() => expect(rows()).toHaveLength(2))
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenLastCalledWith('Projects/plan.md')

    await user.keyboard('{ArrowDown}{Enter}')
    expect(onPick).toHaveBeenLastCalledWith('Projects/2026/q1.md')
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('a name that only partly matches can still be created: the last row, an arrow away', async () => {
    const user = userEvent.setup()
    const { onPick, onCreate, input } = await show()

    // "pla" matches Projects/plan.md, and is no note's whole name.
    await user.type(input, 'pla')
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(options()).toHaveLength(2)
    expect(options().at(-1)).toBe(create())
    expect(create()).toHaveTextContent(t.field.create({ name: 'pla' }))

    // Enter is still the top result, never a surprise note.
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Projects/plan.md')
    expect(onCreate).not.toHaveBeenCalled()

    await user.keyboard('{ArrowDown}{Enter}')
    expect(onCreate).toHaveBeenCalledExactlyOnceWith('pla')
  })

  it('a note of exactly that name is shown first, whatever its case, and nothing offers a second', async () => {
    const user = userEvent.setup()
    const { onPick, input } = await show()
    await user.type(input, 'LIST')
    // The matcher (case-sensitive here) finds nothing; the file list knows the note.
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveAttribute('data-row-id', 'Reading/list.md')
    expect(create()).toBeNull()
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Reading/list.md')
  })

  it('an index that has not filled does not read as "no such note": the note is listed, not made again', async () => {
    const user = userEvent.setup()
    const { onPick, onCreate, input } = await show({ search: async () => [] })
    await user.type(input, 'plan')
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveAttribute('data-row-id', 'Projects/plan.md')
    expect(create()).toBeNull()
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Projects/plan.md')
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('nothing matches and no note has the name: the one row makes it, by Enter or a press', async () => {
    const user = userEvent.setup()
    const { onPick, onCreate, input } = await show()

    await user.type(input, ' Meeting notes ')
    await waitFor(() => expect(create()).toHaveAttribute('aria-selected', 'true'))
    expect(create()).toHaveTextContent(t.field.create({ name: 'Meeting notes' }))
    expect(rows()).toHaveLength(0)

    await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false'))
    await user.keyboard('{Enter}')
    expect(onCreate).toHaveBeenCalledExactlyOnceWith('Meeting notes')
    await user.click(create()!)
    expect(onCreate).toHaveBeenCalledTimes(2)
    // A press on an option leaves the keyboard in the field.
    expect(document.activeElement).toBe(input)
    expect(onPick).not.toHaveBeenCalled()
  })

  it('a query of spaces is no query: nothing listed, nothing searched, Enter does nothing', async () => {
    const user = userEvent.setup()
    const search = vi.fn(async () => [{ path: 'Archive/old.md' }])
    const { onPick, onCreate, input } = await show({ search })
    await user.type(input, '   ')
    await Promise.resolve()
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId(`${TESTID}-folders`)).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(search).not.toHaveBeenCalled()
    expect(onPick).not.toHaveBeenCalled()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('the search is asked for the text without the spaces around it', async () => {
    const user = userEvent.setup()
    const search = vi.fn(fakeSearch)
    const { input } = await show({ search })
    await user.type(input, ' plan ')
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(search).toHaveBeenLastCalledWith('plan')
    expect(search.mock.calls.every(([query]) => query === query.trim() && query !== '')).toBe(true)
  })

  it('Enter waits while the rows still answer an older query', async () => {
    const user = userEvent.setup()
    const waiting: (() => void)[] = []
    // Every answer is held until the test lets it go.
    const search = (query: string): Promise<PickerRow[]> =>
      new Promise((resolve) => waiting.push(() => void fakeSearch(query).then(resolve)))
    const { onPick, onCreate, input } = await show({ search })

    await user.type(input, 'pl')
    waiting.splice(0).forEach((go) => go())
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveAttribute('data-row-id', 'Projects/plan.md')

    // One more character: its answer has not come. The old rows are gone, and Enter does nothing.
    await user.type(input, 'a')
    expect(rows()).toHaveLength(0)
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true')
    await user.keyboard('{Enter}')
    expect(onPick).not.toHaveBeenCalled()
    expect(onCreate).not.toHaveBeenCalled()

    waiting.splice(0).forEach((go) => go())
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'false')
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Projects/plan.md')
  })

  it('Enter that belongs to an input method composing a character is not taken', async () => {
    const user = userEvent.setup()
    const { onPick, input } = await show()
    await user.type(input, 'plan')
    await waitFor(() => expect(rows()).toHaveLength(1))
    await fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    await fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(onPick).not.toHaveBeenCalled()
    await fireEvent.keyDown(input, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledTimes(1)
  })

  it('Escape clears the query and keeps the key; with nothing typed it is not the field’s', async () => {
    const user = userEvent.setup()
    const { input } = await show()
    const outside = vi.fn()
    document.body.addEventListener('keydown', outside)
    try {
      await user.type(input, 'plan')
      outside.mockClear()
      await user.keyboard('{Escape}')
      expect(input).toHaveValue('')
      expect(outside).not.toHaveBeenCalled()
      await user.keyboard('{Escape}')
      expect(outside).toHaveBeenCalledTimes(1)
    } finally {
      document.body.removeEventListener('keydown', outside)
    }
  })

  it('does not take the keyboard by appearing; it does when the person asked for Home in this pane', async () => {
    const quiet = await show()
    expect(document.activeElement).not.toBe(quiet.input)
    // Asked for in another pane: not this field's.
    quiet.askFocus('p2')
    flushSync()
    expect(document.activeElement).not.toBe(quiet.input)
    quiet.askFocus('p1')
    flushSync()
    expect(document.activeElement).toBe(quiet.input)

    cleanup()
    const asked = await show({ asked: true })
    expect(document.activeElement).toBe(asked.input)
  })

  it('New note stays beside the field for a click, with the key that does the same', async () => {
    const user = userEvent.setup()
    const { onNew } = await show()
    const button = screen.getByTestId(`${TESTID}-new`)
    expect(button).toHaveTextContent(t.new_note())
    expect(button).toHaveTextContent('Ctrl+N')
    await user.click(button)
    expect(onNew).toHaveBeenCalledTimes(1)
  })
})

describe('Home: the folder shelf (D8)', () => {
  it('lists the top folders in the tree’s order with nothing counted yet, and what each holds', async () => {
    await show()
    expect(tiles()).toEqual(['Archive', 'Projects', 'Reading'])
    expect(screen.getByTestId(`${TESTID}-folder:Projects`)).toHaveTextContent('Projects')
    expect(screen.getByTestId(`${TESTID}-folder:Projects`)).toHaveTextContent(getLL().web.browse.note_count({ count: 2 }))
    expect(screen.getByTestId(`${TESTID}-browse-all`)).toHaveTextContent(t.folders.browse_all({ count: 3 }))
  })

  it('puts the most used folder first, on the shell’s clock', async () => {
    recordStoredOpen('room-a', 'Reading/list.md', NOW)
    recordStoredOpen('room-a', 'Reading/list.md', NOW)
    recordStoredOpen('room-a', 'Projects/plan.md', NOW)
    await show()
    expect(tiles()).toEqual(['Reading', 'Projects', 'Archive'])
  })

  it('forgets an open older than the window', async () => {
    recordStoredOpen('room-a', 'Reading/list.md', NOW - 15 * 24 * 60 * 60 * 1000)
    await show()
    expect(tiles()).toEqual(['Archive', 'Projects', 'Reading'])
  })

  it('a tile opens the browser at its folder, Browse all at the top, in this pane', async () => {
    const user = userEvent.setup()
    const { shell } = await show()
    await user.click(screen.getByTestId(`${TESTID}-folder:Reading`))
    expect(shell.browse).toHaveBeenLastCalledWith('Reading', { paneId: 'p1' })
    await user.click(screen.getByTestId(`${TESTID}-browse-all`))
    expect(shell.browse).toHaveBeenLastCalledWith('', { paneId: 'p1' })
  })

  it('is not drawn in a layout that does not offer the browser', async () => {
    await show({ shell: { offersView: () => false } })
    expect(screen.queryByTestId(`${TESTID}-folders`)).toBeNull()
    expect(screen.queryByTestId(`${TESTID}-browse-all`)).toBeNull()
  })
})

describe('Home: favourites and tab groups', () => {
  it('with neither, one quiet line says how to keep something', async () => {
    await show()
    expect(screen.getByTestId(`${TESTID}-nothing-kept`)).toHaveTextContent(t.nothing_kept())
    expect(screen.queryByTestId(`${TESTID}-favourites`)).toBeNull()
    expect(screen.queryByTestId(`${TESTID}-groups`)).toBeNull()
  })

  it('a section with nothing in it is not drawn; the other is', async () => {
    await show({ favourites: [{ path: 'Reading/list.md', kind: 'note' }] })
    expect(screen.getByTestId(`${TESTID}-favourites`)).toBeInTheDocument()
    expect(screen.queryByTestId(`${TESTID}-groups`)).toBeNull()
    expect(screen.queryByTestId(`${TESTID}-nothing-kept`)).toBeNull()
  })

  it('a favourite note opens; a favourite folder opens the browser there', async () => {
    const user = userEvent.setup()
    const { shell } = await show({
      favourites: [
        { path: 'Reading/list.md', kind: 'note' },
        { path: 'Projects', kind: 'folder' },
      ],
    })
    await user.click(screen.getByTestId(`${TESTID}-favourite:Reading/list.md`))
    expect(shell.openPath).toHaveBeenCalledWith('Reading/list.md', { background: false })
    await user.click(screen.getByTestId(`${TESTID}-favourite:Projects`))
    expect(shell.browse).toHaveBeenCalledWith('Projects', { paneId: 'p1' })
  })

  it('without the browser, a favourite folder is shown in the tree', async () => {
    const user = userEvent.setup()
    const { shell } = await show({
      favourites: [{ path: 'Projects', kind: 'folder' }],
      shell: { offersView: () => false },
    })
    await user.click(screen.getByTestId(`${TESTID}-favourite:Projects`))
    expect(shell.revealFolder).toHaveBeenCalledWith('Projects')
    expect(shell.browse).not.toHaveBeenCalled()
  })

  it('shows six favourites, then All N in place, and back', async () => {
    const user = userEvent.setup()
    const eight = Array.from({ length: 8 }, (_, i): Favourite => ({ path: `Projects/n${i}.md`, kind: 'note' }))
    await show({ favourites: eight })
    const list = screen.getByTestId(`${TESTID}-favourites`)
    expect(within(list).getAllByRole('listitem')).toHaveLength(6)
    const all = screen.getByTestId(`${TESTID}-favourites-all`)
    expect(all).toHaveTextContent(t.all({ count: 8 }))
    expect(all).toHaveAttribute('aria-expanded', 'false')

    await user.click(all)
    expect(within(list).getAllByRole('listitem')).toHaveLength(8)
    expect(all).toHaveAttribute('aria-expanded', 'true')
    expect(all).toHaveTextContent(t.fewer())
    await user.click(all)
    expect(within(list).getAllByRole('listitem')).toHaveLength(6)
  })

  it('a saved group says its name and how many notes it holds, and reopens here', async () => {
    const user = userEvent.setup()
    const saved: SavedGroup = {
      id: 's1',
      name: 'Research',
      color: 3,
      lastActive: 5,
      tabs: ['Reading/list.md', 'Projects/plan.md', 'Archive/old.md', 'inbox.md'].map((path) => ({
        path,
        cursor: null,
        scroll: 0,
      })),
    }
    const row = groupRow({ id: 'saved:s1', name: 'Research', color: 3, count: 4, savedId: 's1' })
    const { openRow } = await show({ rows: [row], saved: [saved] })

    const button = screen.getByTestId(`${TESTID}-group:saved:s1`)
    expect(button).toHaveTextContent('Research')
    expect(button).toHaveTextContent(getLL().web.browse.note_count({ count: 4 }))
    expect(button).not.toHaveTextContent('list')
    expect(button).not.toHaveTextContent(t.groups.open())
    expect(button).toHaveAttribute('data-open', 'false')

    await user.click(button)
    expect(openRow).toHaveBeenCalledExactlyOnceWith(row, 'p1')
  })

  it('a group’s row counts only the notes that are in the vault, and names none', async () => {
    const saved: SavedGroup = {
      id: 's1',
      name: 'Research',
      color: 3,
      lastActive: 5,
      tabs: ['Reading/list.md', 'Gone/deleted.md', 'Projects/plan.md'].map((path) => ({ path, cursor: null, scroll: 0 })),
    }
    const row = groupRow({ id: 'saved:s1', name: 'Research', count: 3, savedId: 's1' })
    await show({ rows: [row], saved: [saved] })
    const button = screen.getByTestId(`${TESTID}-group:saved:s1`)
    expect(button).toHaveTextContent(getLL().web.browse.note_count({ count: 2 }))
    // Its name and how many: the notes themselves are not listed.
    expect(button).not.toHaveTextContent('list')
    expect(button).not.toHaveTextContent('deleted')
    // The saved group itself is untouched: a note that comes back is back in it.
    expect(saved.tabs).toHaveLength(3)
  })

  it('an open group says so, and its row goes to it', async () => {
    const user = userEvent.setup()
    const row = groupRow({ id: 'open:g1', name: '', open: true, groupId: 'g1', paneId: 'p2', count: 1 })
    const { openRow } = await show({ rows: [row], openPaths: { g1: ['Reading/list.md'] } })

    const button = screen.getByTestId(`${TESTID}-group:open:g1`)
    // A group with no name yet is called what the strip calls it.
    expect(button).toHaveTextContent(getLL().web.groups.untitled())
    expect(button).toHaveTextContent(t.groups.open())
    expect(button).toHaveTextContent(getLL().web.browse.note_count({ count: 1 }))
    await user.click(button)
    expect(openRow).toHaveBeenCalledExactlyOnceWith(row, 'p1')
  })

  it('shows six groups, then All N in place', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 9 }, (_, i) => groupRow({ id: `saved:s${i}`, name: `Group ${i}`, savedId: `s${i}` }))
    await show({ rows: many })
    const section = screen.getByTestId(`${TESTID}-groups`)
    expect(within(section).getAllByRole('listitem')).toHaveLength(6)
    await user.click(screen.getByTestId(`${TESTID}-groups-all`))
    expect(within(section).getAllByRole('listitem')).toHaveLength(9)
    expect(screen.getByTestId(`${TESTID}-groups-all`)).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('Home: Recent', () => {
  it('starts folded: a disclosure, not a wall of notes', async () => {
    const user = userEvent.setup()
    await show()

    const recent = screen.getByTestId(`${TESTID}-recent`)
    expect(recent).toHaveAttribute('aria-expanded', 'false')
    expect(rows()).toHaveLength(0)

    await user.click(recent)
    expect(recent).toHaveAttribute('aria-expanded', 'true')
    expect(rows()).toHaveLength(2)
    expect(rows()[0]).toHaveTextContent('plan')
    expect(rows()[0]).not.toHaveTextContent('.md')
    expect(rows()[0]).toHaveTextContent('Projects')
  })

  it('says so when there is nothing recent yet, rather than showing an empty box', async () => {
    const user = userEvent.setup()
    await show({ recent: [] })
    await user.click(screen.getByTestId(`${TESTID}-recent`))
    expect(screen.getByText(t.recent_empty())).toBeInTheDocument()
  })

  it('its rows are buttons of their own — tab stops, a press opens — and not the field’s options', async () => {
    const user = userEvent.setup()
    const { onPick, input } = await show()

    await user.click(screen.getByTestId(`${TESTID}-recent`))
    expect(rows().every((row) => row.tagName === 'BUTTON')).toBe(true)
    expect(screen.queryByRole('listbox')).toBeNull()
    await user.click(rows()[1])
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Reading/list.md')
    // Enter in the empty field takes nothing from a list that is not its own.
    input.focus()
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledTimes(1)
  })
})

describe('Home: the doors to Settings (settings-shaping ST6)', () => {
  it('Customise the app and Connect an agent are listed when the host hands them in', async () => {
    await show({ doors: true })
    const list = screen.getByRole('list', { name: t.more() })
    expect(list).toHaveTextContent(t.customise())
    expect(list).toHaveTextContent(t.customise_hint())
    expect(screen.getByTestId(`${TESTID}-customise`)).toBeInTheDocument()
    expect(screen.getByTestId(`${TESTID}-agents`)).toBeInTheDocument()
  })

  it('a door the host does not hand in is not drawn', async () => {
    await show()
    expect(screen.queryByRole('list', { name: t.more() })).toBeNull()
  })
})
