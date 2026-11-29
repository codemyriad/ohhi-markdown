// @vitest-environment jsdom
import { getLL } from '@ohhi/i18n'
import { cleanup, render, screen, within } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { createLayout, openView } from '../../panes.js'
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
function setup(opts: { note?: string; browsing?: string; small?: boolean } = {}) {
  if (opts.small) setSmallScreenForTest(true)
  const gen = ids()
  const layout =
    opts.browsing !== undefined
      ? openView(createLayout(gen), 'browse', { arg: opts.browsing }, gen)
      : opts.note
        ? strip(opts.note).l
        : strip().l
  const shell = fakeViewShell()
  const ctx = { panes: { layout } as unknown as PaneShell, merged: false } as unknown as ReadoutContext
  render(PathReadout, { props: { ctx }, context: viewShellContext(shell) })
  const nav = screen.getByRole('navigation', { name: t.label() })
  const levels = (): string[] => within(nav).getAllByRole('listitem').map((li) => li.textContent!.trim())
  return { shell, nav, levels, user: userEvent.setup() }
}

describe('the path readout (navigation-shaping N4, D5)', () => {
  it('shows the vault, then the note’s folders — never the note’s name', () => {
    const { levels, nav } = setup({ note: 'Projects/Plans/Draft.md' })
    expect(levels()).toEqual(['Notes', 'Projects', 'Plans'])
    expect(nav).not.toHaveTextContent('Draft')
    expect(nav.dataset.collapsed).toBe('false')
    expect(within(nav).queryByTestId('path-levels')).toBeNull()
  })

  it('a note at the top of the vault shows the vault’s name alone, as does an empty tab', () => {
    expect(setup({ note: 'Welcome.md' }).levels()).toEqual(['Notes'])
    cleanup()
    expect(setup().levels()).toEqual(['Notes'])
  })

  it('each level opens the folder browser there; the vault’s name opens the top', async () => {
    const { shell, user } = setup({ note: 'Projects/Plans/Draft.md' })
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects')
    await user.click(screen.getByTestId('path-level:Projects/Plans'))
    expect(shell.browse).toHaveBeenLastCalledWith('Projects/Plans')
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    expect(shell.browse).toHaveBeenLastCalledWith('')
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
