// @vitest-environment jsdom
/**
 * A tab's menu and the favourites (navigation-shaping N3): the item is there
 * for a note's tab when the shell provides favourites, reads by what the note
 * is now, and is absent — the menu otherwise unchanged — when it does not.
 */
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import { SimClock } from '@ohhi/testkit'
import { createFavourites, favouritesContext, type Favourites } from '../favourites.svelte.js'
import { panes as panesOf, type Pane } from '../panes.js'
import { ids as idGen } from '../panes.fixture.js'
import { fakeWorkspace, withPanes, type PanesHarness } from '../panes-shell.fixture.svelte.js'
import { devicePersonalStore } from '../personal-store.js'
import { dropStorage, MemStorage, useMemStorage } from '../storage.fixture.js'
import type { PaneShell } from '../workspace-panes.svelte.js'
import TabContextMenu from './TabContextMenu.svelte'

const t = getLL().web.favourites

let harness: PanesHarness
let panes: PaneShell

beforeEach(() => {
  useMemStorage()
  harness = withPanes(new SimClock(), idGen())
  panes = harness.panes
  panes.attach(fakeWorkspace(['Reading.md']).asWorkspace(), 'room-a')
  harness.flush()
})

afterEach(() => {
  cleanup()
  harness.stop()
  dropStorage()
})

const pane = (): Pane => panesOf(panes.layout.tree)[0]!

async function someFavourites(): Promise<Favourites> {
  const storage = new MemStorage()
  const favourites = createFavourites({ storeFor: (room) => devicePersonalStore(room, { storage, events: null }) })
  favourites.attach('room-a')
  await Promise.resolve()
  await Promise.resolve()
  return favourites
}

function show(favourites: Favourites | null, onClose = vi.fn()): void {
  const p = pane()
  const tab = p.tabs.find((x) => x.id === p.active)!
  render(TabContextMenu, {
    props: { tab, pane: p, panes, name: 'Reading', at: { x: 10, y: 10 }, onClose },
    ...(favourites ? { context: favouritesContext(favourites) } : {}),
  })
}

describe('a tab’s menu and the favourites', () => {
  it('adds the tab’s note, and closes', async () => {
    const user = userEvent.setup()
    panes.open('Reading.md')
    harness.flush()
    const favourites = await someFavourites()
    const onClose = vi.fn()
    show(favourites, onClose)

    await user.click(await screen.findByRole('menuitem', { name: t.add() }))

    expect(favourites.items).toEqual([{ path: 'Reading.md', kind: 'note' }])
    expect(onClose).toHaveBeenCalled()
  })

  it('offers to remove a note that is a favourite already', async () => {
    const user = userEvent.setup()
    panes.open('Reading.md')
    harness.flush()
    const favourites = await someFavourites()
    favourites.add({ path: 'Reading.md', kind: 'note' })
    show(favourites)

    expect(screen.queryByRole('menuitem', { name: t.add() })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('menuitem', { name: t.remove() }))

    expect(favourites.items).toEqual([])
  })

  it('has no such item for a tab that holds no note', async () => {
    // The pane's first tab is the empty one.
    show(await someFavourites())

    expect(await screen.findByTestId('tab-menu:close')).toBeInTheDocument()
    expect(screen.queryByTestId('tab-menu:favourite')).not.toBeInTheDocument()
  })

  it('has no such item when no shell provides favourites; the rest of the menu is as it was', async () => {
    panes.open('Reading.md')
    harness.flush()
    show(null)

    expect(await screen.findByTestId('tab-menu:pin')).toBeInTheDocument()
    expect(screen.getByTestId('tab-menu:close')).toBeInTheDocument()
    expect(screen.queryByTestId('tab-menu:favourite')).not.toBeInTheDocument()
  })
})
