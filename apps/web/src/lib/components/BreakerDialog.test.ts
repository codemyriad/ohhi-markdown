// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import type { HeldBatch } from '../workspace.svelte.js'
import BreakerDialog from './BreakerDialog.svelte'

afterEach(cleanup)

const t = getLL().web.breaker

const batch: HeldBatch = {
  room: 'r-team',
  path: 'team',
  paths: Array.from({ length: 24 }, (_, i) => `team/plans/n${i}.md`),
  added: 21,
  changed: 3,
  removed: 0,
}

function open(queued = 0) {
  const onConfirm = vi.fn()
  const onDismiss = vi.fn()
  render(BreakerDialog, { batch, where: 'team', queued, onConfirm, onDismiss })
  return { onConfirm, onDismiss, user: userEvent.setup() }
}

describe('BreakerDialog', () => {
  it('names the folder, splits new from changed, and says what each choice does', async () => {
    open()
    const dialog = await screen.findByRole('alertdialog', { name: t.title({ count: 24, where: 'team' }) })
    expect(dialog).toHaveAccessibleDescription(t.description())
    expect(screen.getByTestId('breaker-summary')).toHaveTextContent(
      `${t.summary.added({ count: 21 })} · ${t.summary.changed({ count: 3 })}`
    )
    expect(dialog).toHaveTextContent(t.choices())
    expect(screen.queryByTestId('breaker-queue')).toBeNull()
  })

  it('says how many other folders ask after this one', async () => {
    open(2)
    await screen.findByRole('alertdialog')
    expect(screen.getByTestId('breaker-queue')).toHaveTextContent(t.queue({ count: 2 }))
  })

  it('a key already on its way down answers nothing', async () => {
    const { onConfirm, onDismiss, user } = open()
    await screen.findByRole('alertdialog')
    // Focus rests on the title: the first tab stop, where the focus trap puts
    // it in a browser (see ReviewModal.test.ts on why jsdom cannot show that).
    const title = screen.getByRole('heading', { name: t.title({ count: 24, where: 'team' }) })
    expect(title).toHaveAttribute('tabindex', '0')
    for (const button of screen.getAllByRole('button')) {
      expect(title.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    title.focus()
    await user.keyboard('typing {Enter}')
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('Apply and Not now reach the host', async () => {
    const { onConfirm, onDismiss, user } = open()
    await screen.findByRole('alertdialog')
    await user.click(screen.getByRole('button', { name: t.dismiss() }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: t.apply() }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
