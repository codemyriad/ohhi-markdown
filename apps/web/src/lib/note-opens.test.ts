// @vitest-environment jsdom
/**
 * One record per open (`navigation-shaping` N5): the pane shell's open
 * listener, wired as the app wires it, feeds the recent list and the folder
 * usage counts — for a note opened by navigating in place (Home's field, a
 * followed link) exactly as for one opened from the tree.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SimClock } from '@ohhi/testkit'
import { CommandRegistry } from './commands.js'
import { loadUsage, usageCounts } from './folder-usage.js'
import { recordNoteOpen } from './note-opens.js'
import { ids as idGen } from './panes.fixture.js'
import { fakeWorkspace, withPanes, type PanesHarness } from './panes-shell.fixture.svelte.js'
import { recentPaths } from './recent.js'
import { dropStorage, useMemStorage } from './storage.fixture.js'

const ROOM = 'room-a'
const DAY = 24 * 60 * 60 * 1000
let clock: SimClock
let harness: PanesHarness

beforeEach(() => {
  useMemStorage()
  clock = new SimClock()
  clock.advance(20_000 * DAY)
  harness = withPanes(clock, idGen(), new CommandRegistry(false))
  const ws = fakeWorkspace(['Projects/a.md', 'Projects/b.md', 'Reading/c.md', 'inbox.md'])
  harness.panes.attach(ws.asWorkspace(), ROOM)
  // The app's own line.
  harness.panes.setOpenListener((path, info) => recordNoteOpen(ROOM, path, info, clock.now()))
  harness.flush()
})
afterEach(() => {
  harness.stop()
  dropStorage()
})

const counts = (): Record<string, number> => Object.fromEntries(usageCounts(loadUsage(ROOM, clock.now()), clock.now()))

describe('recording an open', () => {
  it('a note opened in place — Home’s field, a followed link — reaches Recent and the count', () => {
    harness.panes.navigate('Projects/a.md')
    harness.panes.navigate('Reading/c.md')
    expect(recentPaths(ROOM)).toEqual(['Reading/c.md', 'Projects/a.md'])
    expect(counts()).toEqual({ Projects: 1, Reading: 1 })
  })

  it('a foreground open is recorded once, not once per caller', () => {
    harness.panes.open('Projects/a.md')
    expect(recentPaths(ROOM)).toEqual(['Projects/a.md'])
    expect(counts()).toEqual({ Projects: 1 })
  })

  it('a note whose tab is already there moves to the top of Recent and is not counted again', () => {
    harness.panes.open('Projects/a.md')
    harness.panes.open('Projects/b.md')
    harness.panes.open('Projects/a.md')
    expect(recentPaths(ROOM)).toEqual(['Projects/a.md', 'Projects/b.md'])
    expect(counts()).toEqual({ Projects: 2 })
  })

  it('a background open is neither recent nor counted', () => {
    harness.panes.open('Projects/a.md', { background: true })
    expect(recentPaths(ROOM)).toEqual([])
    expect(counts()).toEqual({})
  })

  it('a note at the top of the vault is recent, and counts for no folder', () => {
    harness.panes.open('inbox.md')
    expect(recentPaths(ROOM)).toEqual(['inbox.md'])
    expect(counts()).toEqual({})
  })
})
