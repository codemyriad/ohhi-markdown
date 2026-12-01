// @vitest-environment jsdom
/**
 * The corner pill is off the size scale (`navigation-shaping` N6): whatever
 * readout a layout puts in `bars.status` — an icon readout such as `sync`
 * included — is drawn at the size it had before the scale. The measured
 * half is `e2e/sizes.spec.ts`; this holds the pill to pinning the tokens.
 */
import { cleanup, render, screen, within } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Navigation } from '../navigation.svelte.js'
import { strip } from '../panes.fixture.js'
import { fakeViewShell } from '../readouts.fixture.js'
import type { ReadoutContext } from '../readouts.js'
import { viewShellContext } from '../views.js'
import type { PaneShell } from '../workspace-panes.svelte.js'
import type { Workspace } from '../workspace.svelte.js'
import CornerStatus from './CornerStatus.svelte'

afterEach(() => cleanup())

const GREEN = { connected: true, synced: true, pendingLocal: false, diskMatchesCrdt: true, diverged: false }

function ctx(): ReadoutContext {
  return {
    workspace: {
      room: 'root',
      user: { name: 'Me' },
      ui: {
        files: [{ path: 'CS/Raft.md', guid: 'g1', kind: 'text' }],
        records: { g1: GREEN },
        mounts: [{ path: 'CS', room: 'cs', provenance: 'shared' }],
        linked: false,
        presenceByRoom: {},
        presenceByPath: {},
      },
      docForPath: () => null,
      awarenessForPath: () => null,
    } as unknown as Workspace,
    panes: { layout: strip('CS/Raft.md').l, focusPane: vi.fn() } as unknown as PaneShell,
    nav: { pending: { reveal: null } } as unknown as Navigation,
    merged: false,
  } as unknown as ReadoutContext
}

describe('CornerStatus', () => {
  it('pins the control and its glyph for an icon readout in bars.status', () => {
    render(CornerStatus, { props: { ids: ['sync'], ctx: ctx() }, context: viewShellContext(fakeViewShell()) })
    const pill = screen.getByTestId('corner-status')
    expect(pill).toHaveClass('h-7')
    for (const pin of ['[--ed-size-control:24px]', '[--ed-size-icon:16px]', '[--ed-control-width:24px]']) {
      expect(pill).toHaveClass(pin)
    }
    // The sync readout is drawn inside the pill, so it inherits the pins.
    const button = within(pill).getByRole('button')
    expect(button.dataset.status).toBe('green')
    expect(button).toHaveClass('min-h-ed-control')
  })
})
