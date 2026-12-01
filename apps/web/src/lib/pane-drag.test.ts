import { describe, expect, it } from 'vitest'
import { SEAM_INSET, seamInsetOf, slotsFrom, stripDrop, tabDragSource, zoneBox, type StripSlot } from './pane-drag.js'

/**
 * `[a] ·[chip Research][b][c]· [d]` — a group over tabs 1 and 2, 100 px tabs,
 * an 80 px chip and the 6 px gutter the strip draws either side of a group.
 */
function strip(folded = false): StripSlot[] {
  return [
    { kind: 'tab', index: 0, groupId: null, left: 0, right: 100 },
    { kind: 'chip', index: 1, endIndex: 3, groupId: 'g1', folded, left: 106, right: 186 },
    ...(folded
      ? []
      : ([
          { kind: 'tab', index: 1, groupId: 'g1', left: 186, right: 286 },
          { kind: 'tab', index: 2, groupId: 'g1', left: 286, right: 386 },
        ] as StripSlot[])),
    {
      kind: 'tab',
      index: 3,
      groupId: null,
      left: folded ? 192 : 392,
      right: folded ? 292 : 492,
    },
  ]
}

/** `·[chip One][a]· ·[chip Two][b]·` — two groups with nothing loose between them. */
function adjacent(): StripSlot[] {
  return [
    { kind: 'chip', index: 0, endIndex: 1, groupId: 'g1', folded: false, left: 6, right: 86 },
    { kind: 'tab', index: 0, groupId: 'g1', left: 86, right: 186 },
    { kind: 'chip', index: 1, endIndex: 2, groupId: 'g2', folded: false, left: 198, right: 278 },
    { kind: 'tab', index: 1, groupId: 'g2', left: 278, right: 378 },
  ]
}

/** `adjacent()` as a strip with `gutter` px either side of each shape draws it. */
function adjacentWith(gutter: number): StripSlot[] {
  const first = gutter
  const second = first + 180 + gutter * 2
  return [
    { kind: 'chip', index: 0, endIndex: 1, groupId: 'g1', folded: false, left: first, right: first + 80 },
    { kind: 'tab', index: 0, groupId: 'g1', left: first + 80, right: first + 180 },
    { kind: 'chip', index: 1, endIndex: 2, groupId: 'g2', folded: false, left: second, right: second + 80 },
    { kind: 'tab', index: 1, groupId: 'g2', left: second + 80, right: second + 180 },
  ]
}

/** A scroller wide enough that every fixture below is on screen. */
const WIDE = { left: 0, right: 1000 }

describe('stripDrop', () => {
  it('inserts before or after a loose tab at its midpoint, ungrouped either way', () => {
    expect(stripDrop(strip(), 10, 4, WIDE)).toEqual({ at: 0, indicatorX: 0, groupId: null })
    // Past a's middle, right beside the group: still outside it. The near half
    // of a group's loose neighbour is the wide target for "just outside".
    expect(stripDrop(strip(), 60, 4, WIDE)).toEqual({ at: 1, indicatorX: 103, groupId: null })
    // The mirror on the far side: the leading half of the tab after the group.
    expect(stripDrop(strip(), 400, 4, WIDE)).toEqual({ at: 3, indicatorX: 389, groupId: null })
    expect(stripDrop(strip(), 470, 4, WIDE)).toEqual({ at: 4, indicatorX: 492, groupId: null })
  })

  it('joins the group from anywhere on its tabs, the outer halves included (N2)', () => {
    // The leading half of the group's FIRST tab: the head of the group.
    expect(stripDrop(strip(), 200, 4, WIDE)).toEqual({ at: 1, indicatorX: 186, groupId: 'g1' })
    // Between its two tabs, from either side of the seam.
    expect(stripDrop(strip(), 260, 4, WIDE)).toEqual({ at: 2, indicatorX: 286, groupId: 'g1' })
    expect(stripDrop(strip(), 300, 4, WIDE)).toEqual({ at: 2, indicatorX: 286, groupId: 'g1' })
    // The trailing half of its LAST tab: the tail, up to the very edge.
    expect(stripDrop(strip(), 340, 4, WIDE)).toEqual({ at: 3, indicatorX: 386, groupId: 'g1' })
    expect(stripDrop(strip(), 386, 4, WIDE)).toEqual({ at: 3, indicatorX: 386, groupId: 'g1' })
  })

  it('joins the group from anywhere on its chip, appending at the end (N2)', () => {
    // The chip's leading edge used to mean "outside"; it is the group's name,
    // so the whole of it is a way in, and the tab goes to the group's end.
    for (const x of [106, 120, 146, 180]) {
      expect(stripDrop(strip(), x, 4, WIDE), `x=${x}`).toEqual({ at: 3, indicatorX: 386, groupId: 'g1' })
    }
    // Folded, the chip is all there is of the group: same answer, drawn at
    // the chip's own edge.
    expect(stripDrop(strip(true), 107, 4, WIDE)).toEqual({ at: 3, indicatorX: 186, groupId: 'g1' })
    expect(stripDrop(strip(true), 180, 4, WIDE)).toEqual({ at: 3, indicatorX: 186, groupId: 'g1' })
  })

  it('lands outside in the gutter beside a group', () => {
    // Between a loose tab and the chip: before the group, not in it.
    expect(stripDrop(strip(), 103, 4, WIDE)).toEqual({ at: 1, indicatorX: 103, groupId: null })
    // Between the group's last tab and the loose tab after it.
    expect(stripDrop(strip(), 389, 4, WIDE)).toEqual({ at: 3, indicatorX: 389, groupId: null })
    // After a folded group: past every tab the chip stands for.
    expect(stripDrop(strip(true), 189, 4, WIDE)).toEqual({ at: 3, indicatorX: 189, groupId: null })
  })

  it('keeps a seam between two adjacent groups, and a way in before the first', () => {
    // The 12 px between the two shapes belongs to neither.
    for (const x of [187, 192, 197]) {
      expect(stripDrop(adjacent(), x, 2, WIDE), `x=${x}`).toEqual({ at: 1, indicatorX: 192, groupId: null })
    }
    // Either side of it, the shapes take the drop.
    expect(stripDrop(adjacent(), 186, 2, WIDE)).toEqual({ at: 1, indicatorX: 186, groupId: 'g1' })
    expect(stripDrop(adjacent(), 198, 2, WIDE)).toEqual({ at: 2, indicatorX: 378, groupId: 'g2' })
    // The gutter before a group that opens the strip: a loose tab in front.
    expect(stripDrop(adjacent(), 2, 2, WIDE)).toEqual({ at: 0, indicatorX: 3, groupId: null })
    // Past the last group there is no shape to be on: append, ungrouped.
    expect(stripDrop(adjacent(), 379, 2, WIDE)).toEqual({ at: 2, indicatorX: 381, groupId: null })
    expect(stripDrop(adjacent(), 900, 2, WIDE)).toEqual({ at: 2, indicatorX: 381, groupId: null })
  })

  it('draws the seam half a gutter out, whatever gutter the strip draws', () => {
    // The fine-pointer gutter (6px): the default, and what `seamInsetOf(6)` gives.
    expect(seamInsetOf(6)).toBe(SEAM_INSET)
    expect(stripDrop(adjacent(), 2, 2, WIDE, 'tab', seamInsetOf(6))).toEqual({ at: 0, indicatorX: 3, groupId: null })
    expect(stripDrop(adjacent(), 379, 2, WIDE, 'tab', seamInsetOf(6))).toEqual({ at: 2, indicatorX: 381, groupId: null })
    // The coarse-pointer gutter (12px): the same strip drawn with wider gutters.
    const wide = adjacentWith(12)
    expect(seamInsetOf(12)).toBe(6)
    // Before the first group: anywhere in its 12px gutter, the mark in the middle of it.
    for (const x of [1, 6, 11]) {
      expect(stripDrop(wide, x, 2, WIDE, 'tab', seamInsetOf(12)), `x=${x}`).toEqual({ at: 0, indicatorX: 6, groupId: null })
    }
    // Between the two shapes: 24px that belong to neither, the mark midway.
    for (const x of [193, 204, 215]) {
      expect(stripDrop(wide, x, 2, WIDE, 'tab', seamInsetOf(12)), `x=${x}`).toEqual({ at: 1, indicatorX: 204, groupId: null })
    }
    // Past the last shape: half a gutter out.
    expect(stripDrop(wide, 400, 2, WIDE, 'tab', seamInsetOf(12))).toEqual({ at: 2, indicatorX: 402, groupId: null })
    // A group carried over the gutter lands beside the shape, on the same seam.
    expect(stripDrop(wide, 6, 2, WIDE, 'group', seamInsetOf(12))).toEqual({ at: 0, indicatorX: 6, groupId: null })
  })

  it('falls back to the fine seam when the gutter cannot be measured', () => {
    for (const gutter of [null, undefined, NaN, 0, -4]) expect(seamInsetOf(gutter), String(gutter)).toBe(SEAM_INSET)
  })

  it('joins a one-tab group on either half of its only tab', () => {
    expect(stripDrop(adjacent(), 100, 2, WIDE)).toEqual({ at: 0, indicatorX: 86, groupId: 'g1' })
    expect(stripDrop(adjacent(), 170, 2, WIDE)).toEqual({ at: 1, indicatorX: 186, groupId: 'g1' })
  })

  it('puts a whole group beside another shape, never inside it', () => {
    // A chip drag over the other group's tabs: before or after the whole
    // shape by its midpoint — the group being carried cannot be a member.
    expect(stripDrop(adjacent(), 250, 2, WIDE, 'group')).toEqual({ at: 1, indicatorX: 192, groupId: null })
    expect(stripDrop(adjacent(), 330, 2, WIDE, 'group')).toEqual({ at: 2, indicatorX: 381, groupId: null })
    expect(stripDrop(adjacent(), 40, 2, WIDE, 'group')).toEqual({ at: 0, indicatorX: 3, groupId: null })
    // Over a folded chip: beside it, where a loose tab would have joined.
    expect(stripDrop(strip(true), 120, 4, WIDE, 'group')).toEqual({ at: 1, indicatorX: 103, groupId: null })
    expect(stripDrop(strip(true), 170, 4, WIDE, 'group')).toEqual({ at: 3, indicatorX: 189, groupId: null })
    // A loose tab is the same before/after for a group as for a tab.
    expect(stripDrop(strip(), 10, 4, WIDE, 'group')).toEqual({ at: 0, indicatorX: 0, groupId: null })
    expect(stripDrop(strip(), 480, 4, WIDE, 'group')).toEqual({ at: 4, indicatorX: 492, groupId: null })
  })

  it('appends past the last item, and takes the first tab of an empty strip', () => {
    expect(stripDrop(strip(), 900, 4, WIDE)).toEqual({ at: 4, indicatorX: 492, groupId: null })
    expect(stripDrop([], 900, 0, { left: 24, right: 1000 })).toEqual({ at: 0, indicatorX: 24, groupId: null })
  })

  it('takes nothing that is scrolled out of the strip for a target', () => {
    // The strip scrolled so the group's last tab sits under the end controls:
    // the scroller ends at 330, the tab's box runs on to 386.
    const clipped = { left: 0, right: 330 }
    // Still on screen: a member, as ever — and the indicator stays where the
    // tabs are drawn even when the spot it marks is past the scroller's edge.
    expect(stripDrop(strip(), 320, 4, clipped)).toEqual({ at: 2, indicatorX: 286, groupId: 'g1' })
    expect(stripDrop(strip(), 328, 4, clipped)).toEqual({ at: 2, indicatorX: 286, groupId: 'g1' })
    expect(stripDrop(strip(), 120, 4, clipped)).toEqual({ at: 3, indicatorX: 330, groupId: 'g1' })
    // Over the end controls, where that tab's box is but the tab is not: past
    // the end, ungrouped — never a quiet join into a group nobody can see.
    expect(stripDrop(strip(), 340, 4, clipped)).toEqual({ at: 4, indicatorX: 330, groupId: null })
    expect(stripDrop(strip(), 340, 4, clipped, 'group')).toEqual({ at: 4, indicatorX: 330, groupId: null })
    // Scrolled the other way, the chip is off the leading edge: a pointer
    // before the scroller lands first and outside.
    const scrolled = { left: 150, right: 1000 }
    expect(stripDrop(strip(), 120, 4, scrolled)).toEqual({ at: 0, indicatorX: 150, groupId: null })
    // An empty strip past its own edge still takes the tab where it starts.
    expect(stripDrop([], 900, 0, { left: 24, right: 400 })).toEqual({ at: 0, indicatorX: 24, groupId: null })
  })
})

describe('zoneBox', () => {
  const pane = { left: 100, top: 50, width: 400, height: 200 }

  it('paints the half a payload would land in', () => {
    expect(zoneBox(pane, 'left')).toEqual({ left: 100, top: 50, width: 200, height: 200 })
    expect(zoneBox(pane, 'right')).toEqual({ left: 300, top: 50, width: 200, height: 200 })
    expect(zoneBox(pane, 'up')).toEqual({ left: 100, top: 50, width: 400, height: 100 })
    expect(zoneBox(pane, 'down')).toEqual({ left: 100, top: 150, width: 400, height: 100 })
  })

  it('insets the centre, because joining the strip is not splitting', () => {
    expect(zoneBox(pane, 'center')).toEqual({ left: 110, top: 60, width: 380, height: 180 })
  })
})

describe('slotsFrom', () => {
  /**
   * A stand-in for one of `TabStrip`'s slot elements. The live markup is
   * asserted against this contract in `components/TabStrip.test.ts`; these are
   * the payloads a strip mid-render can hand over.
   */
  const el = (data: Record<string, string>): HTMLElement =>
    ({ dataset: data }) as unknown as HTMLElement
  const boxOf = (node: HTMLElement): { left: number; right: number } => ({
    left: Number(node.dataset.slotIndex) * 100,
    right: Number(node.dataset.slotIndex) * 100 + 100,
  })

  it('reads a tab and a chip out of their data attributes', () => {
    expect(
      slotsFrom(
        [
          el({ slotIndex: '0', slotKind: 'tab' }),
          el({ slotIndex: '1', slotKind: 'chip', slotEnd: '3', slotGroup: 'g1', slotFolded: 'true' }),
          // A tab inside that group: the strip stamps its id, which is what
          // lets the hit test see a chip and its tabs as one shape.
          el({ slotIndex: '2', slotKind: 'tab', slotGroup: 'g1' }),
          el({ slotIndex: '3', slotKind: 'tab' }),
        ],
        boxOf
      )
    ).toEqual([
      { kind: 'tab', index: 0, groupId: null, left: 0, right: 100 },
      { kind: 'chip', index: 1, endIndex: 3, groupId: 'g1', folded: true, left: 100, right: 200 },
      { kind: 'tab', index: 2, groupId: 'g1', left: 200, right: 300 },
      { kind: 'tab', index: 3, groupId: null, left: 300, right: 400 },
    ])
  })

  it('reads `folded` as the flag it is, not as truthiness', () => {
    const [chip] = slotsFrom(
      [el({ slotIndex: '0', slotKind: 'chip', slotEnd: '2', slotGroup: 'g', slotFolded: 'false' })],
      boxOf
    )
    expect(chip).toMatchObject({ folded: false })
  })

  it('skips an element with no usable index rather than inventing one at 0', () => {
    expect(
      slotsFrom([el({ slotKind: 'tab' }), el({ slotIndex: 'x', slotKind: 'tab' })], boxOf)
    ).toEqual([])
  })
})

describe('tabDragSource (the lone tab’s handle — S21 Q2)', () => {
  it('starts the strip’s own payload on the primary button only', () => {
    const calls: unknown[] = []
    const attrs = tabDragSource({ beginDrag: (_e, payload) => calls.push(payload) }, 'p1', 't1', 'a')
    expect(attrs['data-drag-source']).toBe('tab')
    attrs.onpointerdown({ button: 2 } as PointerEvent)
    expect(calls).toEqual([])
    attrs.onpointerdown({ button: 0 } as PointerEvent)
    expect(calls).toEqual([{ tabIds: ['t1'], fromPaneId: 'p1', groupId: null, label: 'a', color: null }])
  })
})
