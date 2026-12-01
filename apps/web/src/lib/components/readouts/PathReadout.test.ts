// @vitest-environment jsdom
import { getLL } from '@ohhi/i18n'
import { cleanup, render, screen, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { PRESETS } from '../../layout-spec.js'
import { createLayout, openView, panes as panesOf } from '../../panes.js'
import { ids, strip } from '../../panes.fixture.js'
import type { ReadoutContext } from '../../readouts.js'
import { fakeViewShell } from '../../readouts.fixture.js'
import { setSmallScreenForTest } from '../../small-screen.svelte.js'
import { viewShellContext } from '../../views.js'
import type { PaneShell } from '../../workspace-panes.svelte.js'
import PathReadout from './PathReadout.svelte'

const t = getLL().web.browse.path

afterEach(() => {
  cleanup()
  setSmallScreenForTest(false)
})

/** The readout over one pane: a note open (`note`), a folder browser (`browsing`), or an empty tab. */
function setup(opts: { note?: string; browsing?: string; small?: boolean; views?: string[]; ownPane?: boolean } = {}) {
  if (opts.small) setSmallScreenForTest(true)
  const gen = ids()
  const layout =
    opts.browsing !== undefined
      ? openView(createLayout(gen), 'browse', { arg: opts.browsing }, gen)
      : opts.note
        ? strip(opts.note).l
        : strip().l
  const shell = fakeViewShell()
  const spec = { ...PRESETS.default, ...(opts.views ? { views: opts.views } : {}) }
  const paneId = panesOf(layout.tree)[0]!.id
  const ctx = {
    panes: { layout } as unknown as PaneShell,
    layout: { spec },
    merged: false,
    ...(opts.ownPane ? { pane: { id: paneId, focused: false, lead: false } } : {}),
  } as unknown as ReadoutContext
  render(PathReadout, { props: { ctx }, context: viewShellContext(shell) })
  const nav = screen.getByRole('navigation', { name: t.label() })
  const levels = (): string[] => within(nav).getAllByRole('listitem').map((li) => li.textContent!.trim())
  return { shell, nav, levels, paneId, user: userEvent.setup() }
}

describe('the path readout (navigation-shaping N4, D5)', () => {
  it('shows the vault, then the note’s folders — never the note’s name', () => {
    const { levels, nav } = setup({ note: 'Projects/Plans/Draft.md' })
    expect(levels()).toEqual(['Notes', 'Projects', 'Plans'])
    expect(nav).not.toHaveTextContent('Draft')
    expect(nav.dataset.collapsed).toBe('false')
    expect(within(nav).queryByTestId('path-levels')).toBeNull()
  })

  it('a note at the top of the vault shows the vault’s name alone, as does Home', () => {
    expect(setup({ note: 'Welcome.md' }).levels()).toEqual(['Notes'])
    cleanup()
    expect(setup().levels()).toEqual(['Notes'])
  })

  it('a folder’s level opens the folder browser there; the vault’s name is Home (N5)', async () => {
    const { shell, user } = setup({ note: 'Projects/Plans/Draft.md' })
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects')
    await user.click(screen.getByTestId('path-level:Projects/Plans'))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects/Plans')
    const vault = screen.getByRole('button', { name: 'Notes' })
    expect(vault).toHaveAttribute('title', getLL().web.home.title())
    await user.click(vault)
    expect(shell.home).toHaveBeenCalledExactlyOnceWith(undefined)
    expect(shell.browse).not.toHaveBeenCalledWith('')
  })

  it('with Home focused: the vault’s name alone, current and not a control', () => {
    const { nav } = setup()
    const current = screen.getByTestId('path-level:')
    expect(current).toHaveAttribute('aria-current', 'page')
    expect(current.tagName).toBe('SPAN')
    expect(within(nav).queryAllByRole('button')).toEqual([])
  })

  it('from the browser, the vault’s name is Home too', async () => {
    const { shell, user } = setup({ browsing: 'Projects' })
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    expect(shell.home).toHaveBeenCalledTimes(1)
    expect(shell.browse).not.toHaveBeenCalled()
  })

  it('with the browser focused: its own folder’s path, the last level current and not a control', async () => {
    const { shell, levels, user } = setup({ browsing: 'Projects/Plans' })
    expect(levels()).toEqual(['Notes', 'Projects', 'Plans'])
    const current = screen.getByTestId('path-level:Projects/Plans')
    expect(current).toHaveAttribute('aria-current', 'page')
    expect(current.tagName).toBe('SPAN')
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects')
  })

  it('the browser at the top: the vault’s name, current', () => {
    setup({ browsing: '' })
    expect(screen.getByTestId('path-level:')).toHaveAttribute('aria-current', 'page')
  })

  it('narrow: the nearest folder, and one menu listing every level, top first', async () => {
    const { shell, levels, nav, user } = setup({ note: 'Projects/Plans/Draft.md', small: true })
    expect(nav.dataset.collapsed).toBe('true')
    expect(within(nav).getByTestId('path-level:Projects/Plans')).toHaveTextContent('Plans')
    expect(within(nav).queryByTestId('path-level:Projects')).toBeNull()
    expect(levels().at(-1)).toBe('Plans')

    await user.click(screen.getByRole('button', { name: t.levels() }))
    const items = within(screen.getByTestId('path-menu')).getAllByRole('menuitem')
    expect(items.map((el) => el.textContent!.trim())).toEqual(['Notes', 'Projects', 'Plans'])
    await user.click(items[1]!)
    expect(shell.browse).toHaveBeenLastCalledWith('Projects')
    expect(screen.queryByTestId('path-menu')).toBeNull()

    // The first row is Home, as the first level is on a wide bar.
    await user.click(screen.getByRole('button', { name: t.levels() }))
    await user.click(within(screen.getByTestId('path-menu')).getAllByRole('menuitem')[0]!)
    expect(shell.home).toHaveBeenCalledTimes(1)
    expect(shell.browse).not.toHaveBeenCalledWith('')

    // The nearest folder is still a door of its own.
    await user.click(within(nav).getByTestId('path-level:Projects/Plans'))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects/Plans')
  })

  it('narrow at the top of the vault: nothing to collapse', () => {
    const { nav, levels } = setup({ note: 'Welcome.md', small: true })
    expect(levels()).toEqual(['Notes'])
    expect(nav.dataset.collapsed).toBe('false')
  })

  it('a path too deep for a bar collapses the same way on a wide window', () => {
    const { nav } = setup({ note: 'Areas/Projects/Plans/Drafts/Old.md' })
    expect(nav.dataset.collapsed).toBe('true')
    expect(within(nav).getByTestId('path-level:Areas/Projects/Plans/Drafts')).toHaveTextContent('Drafts')
    expect(screen.getByTestId('path-levels')).toHaveAttribute('aria-haspopup', 'menu')
  })
})

describe('the path readout where the layout or the bar changes what a level does', () => {
  it('a layout that does not offer the browser draws the folders as text; the vault’s name is still Home', async () => {
    const { nav, levels, shell, user } = setup({ note: 'Projects/Plans/Draft.md', views: ['log', 'shared'] })
    expect(levels()).toEqual(['Notes', 'Projects', 'Plans'])
    expect(within(nav).getAllByRole('button').map((b) => b.textContent!.trim())).toEqual(['Notes'])
    expect(screen.getByTestId('path-level:Projects').tagName).toBe('SPAN')
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    expect(shell.home).toHaveBeenCalledTimes(1)
    expect(shell.browse).not.toHaveBeenCalled()
  })

  it('…and narrow, the nearest folder as text, the menu down to Home alone', async () => {
    const { levels, shell, user } = setup({ note: 'Projects/Plans/Draft.md', views: ['log'], small: true })
    expect(levels().at(-1)).toBe('Plans')
    expect(screen.getByTestId('path-level:Projects/Plans').tagName).toBe('SPAN')
    await user.click(screen.getByRole('button', { name: t.levels() }))
    const items = within(screen.getByTestId('path-menu')).getAllByRole('menuitem')
    expect(items.map((el) => el.textContent!.trim())).toEqual(['Notes'])
    await user.click(items[0]!)
    expect(shell.home).toHaveBeenCalledTimes(1)
    expect(shell.browse).not.toHaveBeenCalled()
  })

  it('an empty `views` offers every view, the browser included', () => {
    const { nav } = setup({ note: 'Projects/Draft.md', views: [] })
    expect(within(nav).getAllByRole('button')).toHaveLength(2)
  })

  it('in a pane’s own status bar a level acts on that pane, not the focused one', async () => {
    const { shell, paneId, user } = setup({ note: 'Projects/Draft.md', ownPane: true })
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects', { paneId })
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    expect(shell.home).toHaveBeenCalledExactlyOnceWith(paneId)
  })
})
