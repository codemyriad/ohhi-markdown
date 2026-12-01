// @vitest-environment jsdom
/**
 * The strip's ARIA and its drag contract (tab-groups B9/B10, R8).
 *
 * Two things are only true in the DOM and so are only testable here: the
 * several tablists a strip holds (a `tablist` may own nothing but tabs, so a
 * chip is their sibling — W2 decision 1), and the `data-slot-*` attributes the
 * drag hit test measures. `slotsFrom` is driven over the real markup, because
 * the contract is between these two files and nothing else checks it.
 */
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import { SimClock } from '@ohhi/testkit'
import { slotsFrom } from '../pane-drag.js'
import { panes as panesOf, type Pane } from '../panes.js'
import { ids as idGen } from '../panes.fixture.js'
import { fakeWorkspace, withPanes, type PanesHarness } from '../panes-shell.fixture.svelte.js'
import { dropStorage, useMemStorage } from '../storage.fixture.js'
import type { PaneShell } from '../workspace-panes.svelte.js'
import TabStrip from './TabStrip.svelte'

const t = getLL().web.tabs
const FILES = ['a.md', 'b.md', 'c.md', 'd.md']

let harness: PanesHarness
let panes: PaneShell

beforeEach(() => {
  useMemStorage()
  harness = withPanes(new SimClock(), idGen())
  panes = harness.panes
  const ws = fakeWorkspace(FILES)
  panes.attach(ws.asWorkspace(), 'room-a')
  harness.flush()
})

afterEach(() => {
  cleanup()
  harness.stop()
  dropStorage()
})

const pane = (): Pane => panesOf(panes.layout.tree)[0]

/** `a  [Research: b c]  d` — one group in the middle, loose tabs either side. */
function stripWithGroup(): string {
  for (const path of FILES) panes.open(path)
  harness.flush()
  const p = pane()
  const id = panes.newGroup(p.tabs.find((x) => x.path === 'b.md')!.id, p.id)!
  panes.addToGroup(pane().tabs.find((x) => x.path === 'c.md')!.id, id)
  panes.renameGroup(id, 'Research')
  harness.flush()
  return id
}

function show(): void {
  render(TabStrip, { pane: pane(), focused: true, panes, uid: 'u' })
}

describe('TabStrip', () => {
  it('scrolls the active tab into view when the arrangement changes, not when the pane is merely handed over again', async () => {
    const scrolled = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrolled
    try {
      for (const path of FILES) panes.open(path)
      harness.flush()
      const { rerender } = render(TabStrip, { pane: pane(), focused: false, panes, uid: 'u' })
      const first = scrolled.mock.calls.length
      expect(first).toBeGreaterThan(0)
      // A press that focuses the pane: a new object, the same tabs, the same active one.
      const same = pane()
      await rerender({ pane: { ...same, tabs: [...same.tabs] }, focused: true })
      expect(scrolled.mock.calls.length).toBe(first)
      // A switch: another tab is the active one.
      await rerender({ pane: { ...same, active: same.tabs[0].id } })
      expect(scrolled.mock.calls.length).toBe(first + 1)
      // A reorder: the same active tab, standing somewhere else.
      await rerender({ pane: { ...same, active: same.tabs[0].id, tabs: [...same.tabs].reverse() } })
      expect(scrolled.mock.calls.length).toBe(first + 2)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('scrolls again when a group unfolds, and when a tab leaves its group without moving', async () => {
    const scrolled = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrolled
    try {
      const id = stripWithGroup()
      const open = pane()
      const folded: Pane = { ...open, groups: open.groups.map((g) => ({ ...g, collapsed: true })) }
      const { rerender } = render(TabStrip, { pane: folded, focused: true, panes, uid: 'u' })
      const first = scrolled.mock.calls.length
      // The same fold handed over again: nothing moved.
      await rerender({ pane: { ...folded } })
      expect(scrolled.mock.calls.length).toBe(first)
      // Unfolded: the group's tabs are drawn again and push the active tab along.
      await rerender({ pane: open })
      expect(scrolled.mock.calls.length).toBe(first + 1)
      // A tab leaves the group where it stands: same order, another shape.
      const group = open.groups.find((g) => g.id === id)!
      const left: Pane = { ...open, groups: [{ ...group, tabIds: group.tabIds.slice(0, 1) }] }
      await rerender({ pane: left })
      expect(scrolled.mock.calls.length).toBe(first + 2)
    } finally {
      Element.prototype.scrollIntoView = original
    }
  })

  it('gives each run its own tablist, named by its group or by where it is', () => {
    stripWithGroup()
    show()
    const lists = screen.getAllByRole('tablist')
    expect(lists.map((el) => el.getAttribute('aria-label'))).toEqual([
      t.list_n({ index: 1, total: 2 }),
      'Research',
      t.list_n({ index: 2, total: 2 }),
    ])
    // The chip is a SIBLING of its group's tablist, never a child of one:
    // axe fails `aria-required-children` on a button inside a tablist.
    expect(lists[1].querySelector('[data-slot-kind="chip"]')).toBeNull()
  })

  it('falls back to one unnumbered list when there is only one run', () => {
    panes.open('a.md')
    harness.flush()
    show()
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-label', t.list())
  })

  it('points aria-controls at the panel only from the tab that has one', () => {
    stripWithGroup()
    show()
    const selected = screen.getByRole('tab', { selected: true })
    expect(selected).toHaveAttribute('aria-controls', 'u-panel-' + pane().active)
    // A pane renders ONE panel, for its active tab (R2.1) — a background tab's
    // `aria-controls` would name an element that is not in the document.
    for (const tab of screen.getAllByRole('tab')) {
      if (tab === selected) continue
      expect(tab).not.toHaveAttribute('aria-controls')
    }
  })

  it('puts the new-tab button right after the last tab, beside the tablists rather than in one', () => {
    stripWithGroup()
    show()
    const plus = screen.getByTestId(`tab-new:${pane().id}`)
    const lists = screen.getAllByRole('tablist')
    // In the scrolling run, after the final tablist: it follows the last tab.
    expect(plus.closest(`[data-testid="tabs:${pane().id}"]`)).not.toBeNull()
    expect(lists[lists.length - 1].compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const list of lists) expect(list.contains(plus)).toBe(false)
    // A button, never a tab: the roving row is still the tabs alone.
    expect(plus).not.toHaveAttribute('role', 'tab')
    expect(plus.tagName).toBe('BUTTON')
    expect(plus.closest('[data-slot-index]')).toBeNull()
  })

  it('keeps one roving tab stop across every run', () => {
    stripWithGroup()
    show()
    const stops = screen.getAllByRole('tab').filter((el) => el.getAttribute('tabindex') === '0')
    expect(stops).toHaveLength(1)
    expect(stops[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('marks up the slots the drag hit test measures, folded flag and all', () => {
    const id = stripWithGroup()
    show()
    const measure = (el: HTMLElement): { left: number; right: number } => {
      const i = Number(el.dataset.slotIndex)
      return { left: i * 100, right: i * 100 + 100 }
    }
    const open = slotsFrom(
      document.querySelectorAll<HTMLElement>('[data-slot-index]'),
      measure
    )
    expect(open.map((s) => s.kind)).toEqual(['tab', 'chip', 'tab', 'tab', 'tab'])
    expect(open[1]).toMatchObject({ kind: 'chip', index: 1, endIndex: 3, groupId: id, folded: false })
    expect(open.filter((s) => s.kind === 'tab').map((s) => s.index)).toEqual([0, 1, 2, 3])
    // A tab says which group it is in, which is what lets the hit test read a
    // chip and its tabs as ONE shape that a drop anywhere on joins (N2).
    expect(open.filter((s) => s.kind === 'tab').map((s) => s.groupId)).toEqual([null, id, id, null])

    cleanup()
    panes.toggleGroup(id)
    harness.flush()
    show()
    const folded = slotsFrom(document.querySelectorAll<HTMLElement>('[data-slot-index]'), measure)
    // The group's own tabs are gone from the strip; the chip says it is folded,
    // which is what makes "drop anywhere on it" mean "append to that group".
    expect(folded.map((s) => s.kind)).toEqual(['tab', 'chip', 'tab'])
    expect(folded[1]).toMatchObject({ folded: true, index: 1, endIndex: 3 })
  })

  it('draws a group as one shape: its chip and its tabs inside, loose tabs outside (N2)', () => {
    const id = stripWithGroup()
    show()
    const shape = screen.getByTestId(`group-shape:${id}`)
    // The chip's slot and the group's tablist are the shape's two children —
    // still siblings, which is what keeps the chip out of the tablist.
    expect([...shape.children].map((el) => el.getAttribute('data-slot-kind') ?? el.getAttribute('role'))).toEqual([
      'chip',
      'tablist',
    ])
    expect(shape).not.toHaveAttribute('role')
    const inside = [...document.querySelectorAll<HTMLElement>('[data-slot-kind="tab"]')].filter((el) =>
      shape.contains(el)
    )
    expect(inside.map((el) => el.dataset.path)).toEqual(['b.md', 'c.md'])
    // The shape is painted from the group's own colour slot.
    expect(shape.getAttribute('style')).toContain(`var(--ed-group-${pane().groups[0].color})`)
  })

  it('keeps the selected tab inside its group’s shape, marked as a member', () => {
    const id = stripWithGroup()
    const p = pane()
    panes.activate(p.id, p.tabs.find((x) => x.path === 'c.md')!.id)
    harness.flush()
    show()
    const selected = screen.getByRole('tab', { selected: true }).closest<HTMLElement>('[data-slot-kind="tab"]')!
    expect(screen.getByTestId(`group-shape:${id}`).contains(selected)).toBe(true)
    // It wears the group's tint (`.group-tab`), never the loose tab's own
    // background, which is what made it look detached from the group.
    expect(selected).toHaveClass('group-tab')
    expect(selected).toHaveAttribute('data-selected', 'true')
    expect(selected).not.toHaveClass('bg-ed-tab-active-bg')
  })

  it('folds to a shape that is the chip alone', () => {
    const id = stripWithGroup()
    panes.toggleGroup(id)
    harness.flush()
    show()
    const shape = screen.getByTestId(`group-shape:${id}`)
    expect(shape.querySelector('[role="tablist"]')).toBeNull()
    expect(shape.querySelector('[data-slot-kind="chip"]')).not.toBeNull()
  })

  it('lights the whole group while a held tab would join it, and only then', () => {
    const id = stripWithGroup()
    const p = pane()
    const held = p.tabs.find((x) => x.path === 'd.md')!
    const payload = { tabIds: [held.id], fromPaneId: p.id, groupId: null, label: 'd', color: null }
    const strip = { kind: 'strip' as const, paneId: p.id, at: 3, x: 0, top: 0, height: 0 }
    /** The shell with a drag in flight over `groupId` (jsdom has no hit test). */
    const dragging = (groupId: string | null): PaneShell =>
      new Proxy(panes, {
        get: (target, key) =>
          key === 'drag'
            ? { payload, x: 0, y: 0, target: { ...strip, groupId } }
            : Reflect.get(target, key),
      })

    render(TabStrip, { pane: p, focused: true, panes: dragging(id), uid: 'u' })
    expect(screen.getByTestId(`group-shape:${id}`)).toHaveAttribute('data-drop-target', 'true')
    cleanup()

    // Over the strip but outside the group: the shape stays quiet.
    render(TabStrip, { pane: p, focused: true, panes: dragging(null), uid: 'u' })
    expect(screen.getByTestId(`group-shape:${id}`)).toHaveAttribute('data-drop-target', 'false')
    cleanup()

    // No drag at all.
    show()
    expect(screen.getByTestId(`group-shape:${id}`)).toHaveAttribute('data-drop-target', 'false')
  })

  it('gives focus back to the tab a context menu acted on, not to the body', async () => {
    const user = userEvent.setup()
    stripWithGroup()
    show()
    const tab = screen.getAllByRole('tab')[0]
    await user.pointer({ target: tab, keys: '[MouseRight]' })
    expect(await screen.findByRole('menu')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    // The menu's trigger is a zero-size anchor that unmounts with it, so Melt's
    // focus return lands on <body> and the keyboard points at nothing.
    expect(document.activeElement).toBe(tab)
  })
})
