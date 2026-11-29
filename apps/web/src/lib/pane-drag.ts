/**
 * Where a dragged tab lands on a strip — the geometry half of B10, kept pure
 * so the hit test is unit-tested rather than eyeballed.
 *
 * The component measures the strip once when a drag starts (a strip does not
 * reflow while you hold a tab over it) and hands the boxes here; `panes.ts`
 * owns the tree half (`zoneAt` for a pane body, `groupAtIndex` for "which
 * group did that land in").
 *
 * The rule (`navigation-shaping` N2): **a group is the shape it is drawn as,
 * and a drop anywhere on that shape joins it.** The shape runs from the chip's
 * leading edge to the trailing edge of the group's last visible tab:
 *
 * - on the chip, folded or not, the tab is appended at the group's end — a
 *   chip is the group's name, not a position inside it;
 * - on one of the group's tabs it lands before or after that tab, by the tab's
 *   midpoint, and is a member either way — the first tab's leading half and
 *   the last tab's trailing half included.
 *
 * **Outside is everything the shape does not cover.** The strip draws a
 * gutter on both sides of every group, so two adjacent groups have a visible
 * seam between them, and a drop in that seam (or in the gutter before a group
 * that opens the strip) lands between the two, ungrouped. A loose tab is never
 * a way into a group: both of its halves are outside, so the near half of a
 * group's loose neighbour is the wide target for "just outside", and anything
 * past the last item appends ungrouped. Dragging a group's own first or last
 * tab onto either of those is how it leaves.
 *
 * Every drop names its group outright (`groupId` is an id or `null`), so the
 * tree never has to guess from the neighbours.
 *
 * **A whole group** (a chip drag) cannot join another group, so for that
 * payload each shape is one item: the drop goes before or after it by the
 * shape's midpoint, never into it.
 *
 * **Only what is on screen is a target.** The tabs scroll inside the strip,
 * and a tab scrolled out of view still has a box — under the strip's end
 * controls, or off its leading edge. So the hit test is given the scroller's
 * own bounds: a pointer past its trailing edge appends ungrouped, one before
 * its leading edge lands first and ungrouped, and neither can join a group
 * nobody can see.
 */

/** One item as drawn in a strip, in draw order. */
export type StripSlot =
  | {
      kind: 'tab'
      /** This tab's index in `pane.tabs`. */
      index: number
      /** The group this tab belongs to as the strip draws it, else null. */
      groupId: string | null
      left: number
      right: number
    }
  | {
      kind: 'chip'
      /** Index of the group's FIRST tab. */
      index: number
      /** Index one past the group's LAST tab. */
      endIndex: number
      groupId: string
      folded: boolean
      left: number
      right: number
    }

export interface StripDrop {
  /** Insertion index into `pane.tabs`, as the strip is drawn right now. */
  at: number
  /** Where to draw the 2 px insertion indicator, in client pixels. */
  indicatorX: number
  /** The group the drop joins, or `null` for a drop that lands ungrouped. */
  groupId: string | null
}

/** The highlight a drop zone paints, in client pixels. */
export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The box a pane's drop zone highlights: the half the payload would land in,
 * or — for the centre, which joins the strip rather than splitting — the pane
 * inset a little, so "here, as it is" reads differently from "split here".
 *
 * `panes.ts`'s `zoneAt` decides WHICH zone the pointer is in; this is what
 * that zone looks like, kept beside the strip hit test because both are the
 * drag's geometry and neither is the tree's business.
 */
export function zoneBox(r: Box, zone: 'center' | 'left' | 'right' | 'up' | 'down'): Box {
  const { left, top, width, height } = r
  if (zone === 'center') {
    return { left: left + 10, top: top + 10, width: width - 20, height: height - 20 }
  }
  if (zone === 'left') return { left, top, width: width / 2, height }
  if (zone === 'right') return { left: left + width / 2, top, width: width / 2, height }
  if (zone === 'up') return { left, top, width, height: height / 2 }
  return { left, top: top + height / 2, width, height: height / 2 }
}

/** What is being dragged: one or more loose tabs, or a group as a whole. */
export type Carrying = 'tab' | 'group'

/**
 * Half of the gutter the strip leaves beside a group's shape: where the
 * indicator sits when a drop lands outside a group that has no neighbour on
 * that side to share a seam with.
 *
 * The gutter is on the size scale (`--ed-size-group-gutter`: 6px, 12px
 * under a coarse pointer), so the inset is an argument: the caller, which
 * already measures the strip, passes half of the gutter it finds there
 * (`seamInsetOf`). This is the fine-pointer value, for a caller with no
 * shape to measure.
 */
export const SEAM_INSET = 3

/**
 * The seam inset for a gutter of `gutterPx` (a group shape's side margin as
 * the strip draws it): half of it, or the default when it is not a length.
 */
export function seamInsetOf(gutterPx: number | null | undefined): number {
  return typeof gutterPx === 'number' && Number.isFinite(gutterPx) && gutterPx > 0 ? gutterPx / 2 : SEAM_INSET
}

/** One drop region: a group's whole shape, or a single loose tab. */
interface Region {
  groupId: string | null
  /** Index of the region's first tab in `pane.tabs`, and one past its last. */
  index: number
  endIndex: number
  left: number
  right: number
  slots: StripSlot[]
}

/** The strip as regions: a chip and the tabs of its group are one shape. */
function regionsOf(slots: readonly StripSlot[]): Region[] {
  const out: Region[] = []
  for (const slot of slots) {
    const last = out[out.length - 1]
    if (slot.kind === 'tab' && slot.groupId && last?.groupId === slot.groupId) {
      last.right = slot.right
      last.endIndex = Math.max(last.endIndex, slot.index + 1)
      last.slots.push(slot)
      continue
    }
    out.push({
      groupId: slot.groupId,
      index: slot.index,
      endIndex: slot.kind === 'chip' ? slot.endIndex : slot.index + 1,
      left: slot.left,
      right: slot.right,
      slots: [slot],
    })
  }
  return out
}

/** The tab scroller's visible extent, in client pixels. */
export interface StripBounds {
  left: number
  right: number
}

/**
 * The insertion point for a pointer at `x` over a strip of `slots`.
 *
 * `tabCount` is the pane's tab count: a pointer past the last item appends,
 * and an empty strip takes the first tab at `bounds.left`. `bounds` is the
 * part of the strip the tabs scroll in — outside it nothing is on screen to
 * drop on. `carrying` says whether the payload could join a group at all
 * (see the module comment).
 */
export function stripDrop(
  slots: readonly StripSlot[],
  x: number,
  tabCount: number,
  bounds: StripBounds,
  carrying: Carrying = 'tab',
  seamInset: number = SEAM_INSET
): StripDrop {
  const spot = dropAt(slots, x, tabCount, bounds, carrying, seamInset)
  // The indicator is drawn where the tabs are, never over the end controls.
  const indicatorX = Math.min(Math.max(spot.indicatorX, bounds.left), bounds.right)
  return { ...spot, indicatorX }
}

function dropAt(
  slots: readonly StripSlot[],
  x: number,
  tabCount: number,
  bounds: StripBounds,
  carrying: Carrying,
  seamInset: number
): StripDrop {
  const stripLeft = bounds.left
  if (x < bounds.left) return { at: 0, indicatorX: bounds.left, groupId: null }
  if (x > bounds.right) {
    const last = slots[slots.length - 1]
    return { at: tabCount, indicatorX: last ? last.right : bounds.left, groupId: null }
  }
  const regions = regionsOf(slots)
  /** Between two regions (either may be missing at the strip's ends): ungrouped. */
  const outside = (prev: Region | undefined, next: Region | undefined): StripDrop => {
    const at = next ? next.index : tabCount
    if (prev && next) return { at, indicatorX: (prev.right + next.left) / 2, groupId: null }
    if (next) return { at, indicatorX: next.left - (next.groupId ? seamInset : 0), groupId: null }
    if (prev) return { at, indicatorX: prev.right + (prev.groupId ? seamInset : 0), groupId: null }
    return { at, indicatorX: stripLeft, groupId: null }
  }

  for (let i = 0; i < regions.length; i++) {
    const region = regions[i]
    const mid = (region.left + region.right) / 2
    // A group goes beside a shape, and a loose tab is never a way into one:
    // both are a plain before/after by the midpoint.
    if (carrying === 'group' || !region.groupId) {
      if (x < mid) return outside(regions[i - 1], region)
      if (carrying === 'tab' && x <= region.right) return outside(region, regions[i + 1])
      continue
    }
    // The gutter before a group's shape.
    if (x < region.left) return outside(regions[i - 1], region)
    if (x > region.right) continue
    // On the shape: a member wherever it lands.
    const groupId = region.groupId
    const slot = region.slots.find((s) => x <= s.right) ?? region.slots[region.slots.length - 1]
    if (slot.kind === 'chip') return { at: region.endIndex, indicatorX: region.right, groupId }
    return x < (slot.left + slot.right) / 2
      ? { at: slot.index, indicatorX: slot.left, groupId }
      : { at: slot.index + 1, indicatorX: slot.right, groupId }
  }
  return outside(regions[regions.length - 1], undefined)
}

/** Measured boxes for a pane's strip items, read off the DOM in draw order. */
export function slotsFrom(
  elements: Iterable<HTMLElement>,
  boxOf: (el: HTMLElement) => { left: number; right: number }
): StripSlot[] {
  const out: StripSlot[] = []
  for (const el of elements) {
    const { left, right } = boxOf(el)
    const index = Number(el.dataset.slotIndex)
    if (!Number.isFinite(index)) continue
    if (el.dataset.slotKind === 'chip') {
      out.push({
        kind: 'chip',
        index,
        endIndex: Number(el.dataset.slotEnd),
        groupId: el.dataset.slotGroup ?? '',
        folded: el.dataset.slotFolded === 'true',
        left,
        right,
      })
    } else {
      out.push({ kind: 'tab', index, groupId: el.dataset.slotGroup ?? null, left, right })
    }
  }
  return out
}

/** What a drag source needs from the pane shell: the one way a drag starts. */
export interface DragHost {
  beginDrag(
    e: PointerEvent,
    payload: { tabIds: string[]; fromPaneId: string; groupId: string | null; label: string; color: number | null }
  ): void
}

/**
 * The pointer half of a TAB as a drag source, as attributes to spread on any
 * element (spike S21 Q2): the strip's tab wrapper, and — when the strip is
 * not drawn because the pane holds one tab — the toolbar's title, which then
 * is the focused pane's only handle for dragging that note to another pane's
 * edge or centre. Same payload either way, so the hit test, the drop zones
 * and the outcome are the strip's. Primary button only; the shell's own
 * 6 px threshold tells a click from a drag. Spread it with `touch-action:
 * none` on the element so a touch drag is not taken for a scroll.
 */
export function tabDragSource(
  host: DragHost,
  paneId: string,
  tabId: string,
  label: string
): { onpointerdown: (e: PointerEvent) => void; 'data-drag-source': 'tab' } {
  return {
    'data-drag-source': 'tab',
    onpointerdown: (e) => {
      if (e.button !== 0) return
      host.beginDrag(e, { tabIds: [tabId], fromPaneId: paneId, groupId: null, label, color: null })
    },
  }
}
