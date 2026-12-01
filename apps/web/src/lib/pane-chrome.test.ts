import { describe, expect, it } from 'vitest'
import { EXAMPLES, PRESETS } from './layout-spec.js'
import { DENSE_CHROME, newTabDocks, paneChrome, showsFocusEdge, showsStrip, showsSyncDot } from './pane-chrome.js'

const quiet = paneChrome(PRESETS.default)
const ascending = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const dense = paneChrome(EXAMPLES.dense)
const pane = (tabs: number, groups = 0) => ({
  tabs: Array.from({ length: tabs }, () => ({})) as never[],
  groups: Array.from({ length: groups }, () => ({})) as never[],
})

describe('pane chrome (spike S21)', () => {
  it('dense resolves to today’s chrome', () => {
    expect(dense).toEqual(DENSE_CHROME)
  })

  it('auto: no strip for a lone tab, a strip at two tabs or any group', () => {
    const auto = { ...quiet, tabs: 'auto' as const }
    expect(showsStrip(auto, pane(1))).toBe(false)
    expect(showsStrip(auto, pane(2))).toBe(true)
    expect(showsStrip(auto, pane(1, 1))).toBe(true)
    expect(showsStrip(dense, pane(1))).toBe(true)
  })

  it('default draws the strip from one note (Chris, 2026-10-06: the new-tab button is always there)', () => {
    expect(quiet.tabs).toBe('always')
    expect(showsStrip(quiet, pane(1))).toBe(true)
  })

  it('the new-tab button follows the last tab while the tabs fit, and docks once they overflow', () => {
    expect(newTabDocks({ tabs: 268, button: 32, room: 400 })).toBe(false)
    expect(newTabDocks({ tabs: 368, button: 32, room: 400 })).toBe(false)
    // Sub-pixel layout is not an overflow.
    expect(newTabDocks({ tabs: 368.4, button: 32, room: 400 })).toBe(false)
    expect(newTabDocks({ tabs: 369, button: 32, room: 400 })).toBe(true)
  })

  /**
   * The strip as the shell measures it: the run's visible room is the strip's
   * full room for tabs, less what the docked `+` takes when it is docked. The
   * `+` moves, the observer measures again, and the answer is final.
   */
  function settle(tabs: number, full: number, docked: boolean, cost: { button: number; docked: number }) {
    const steps: boolean[] = [docked]
    for (let i = 0; i < 4; i++) {
      const room = steps[steps.length - 1] ? full - cost.docked : full
      steps.push(newTabDocks({ tabs, button: cost.button, room }))
    }
    return steps
  }

  it('the new-tab button never flips back at a fixed width, pixel by pixel across the threshold', () => {
    const tabs = 7 * 92
    // In the run the `+` is 32 px; docked it costs 34 (its box and the end
    // controls' gap), 32, or less than its run slot (the old flicker: 26).
    for (const docked of [34, 32, 26, 0]) {
      const cost = { button: 32, docked }
      for (let full = tabs - 40; full <= tabs + 80; full += 0.25) {
        for (const start of [false, true]) {
          const steps = settle(tabs, full, start, cost)
          // At most one move, then it stays: never back and forth.
          const moves = steps.slice(1).filter((s, i) => s !== steps[i]).length
          expect(moves, `full ${full}, docked cost ${docked}, from ${start ? 'docked' : 'in the run'}`).toBeLessThanOrEqual(1)
        }
      }
      // Walked both ways, carrying the state from one width to the next: the
      // answer changes once each way, at one width, and holds after it.
      for (const widths of [ascending(tabs - 40, tabs + 80), ascending(tabs - 40, tabs + 80).reverse()]) {
        let state = widths[0] < tabs ? true : false
        let changes = 0
        for (const full of widths) {
          const next = settle(tabs, full, state, cost).at(-1) as boolean
          if (next !== state) changes++
          state = next
        }
        expect(changes, `docked cost ${docked}`).toBe(1)
      }
    }
  })

  it('Focus mode hides the strip in every layout', () => {
    expect(showsStrip({ ...dense, focusMode: true }, pane(3))).toBe(false)
    expect(showsStrip({ ...quiet, focusMode: true }, pane(1, 1))).toBe(false)
  })

  it('draws the focus edge on the focused pane only when two or more are on screen', () => {
    expect(showsFocusEdge(quiet, true, 1)).toBe(false)
    expect(showsFocusEdge(quiet, true, 2)).toBe(true)
    expect(showsFocusEdge(quiet, false, 2)).toBe(false)
    expect(showsFocusEdge(dense, true, 2)).toBe(false)
  })

  it('an unfocused pane off green shows its own dot under a merged status bar', () => {
    expect(showsSyncDot(quiet, false, 'offline')).toBe(true)
    expect(showsSyncDot(quiet, false, 'red')).toBe(true)
    expect(showsSyncDot(quiet, false, 'yellow')).toBe(true)
    expect(showsSyncDot(quiet, false, 'green')).toBe(false)
    expect(showsSyncDot(quiet, false, null)).toBe(false)
    // The focused pane's state is the toolbar pill's; dense keeps a pill per pane.
    expect(showsSyncDot(quiet, true, 'offline')).toBe(false)
    expect(showsSyncDot(dense, false, 'offline')).toBe(false)
  })
})
