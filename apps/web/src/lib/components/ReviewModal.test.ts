// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLL } from '@ohhi/i18n'
import type { DivergenceReview } from '@ohhi/vault'
import ReviewModal from './ReviewModal.svelte'

afterEach(cleanup)

const t = getLL().web.review

/**
 * An agent patched one line of a note while the person typed another: both
 * sides moved, the edits do not overlap (`outside-changes` finding 7).
 */
const review: DivergenceReview = {
  guid: 'g-hub',
  path: 'Oh Hi.md',
  base: 'one\ntwo\nthree\n',
  mine: 'one\ntwo, typed by the person\nthree\n',
  theirs: 'one\ntwo\nthree\nfour, written by the agent\n',
  reason: 'three-way',
}

/**
 * Where focus rests when the dialog opens is the focus trap's choice: the
 * first tabbable element in document order. jsdom cannot show that (its
 * `querySelectorAll` returns a selector list's matches grouped by selector,
 * so the trap sees the buttons before the title), so these tests pin the
 * contract the trap acts on in a browser — the title is a tab stop and comes
 * before every button — and then type with focus where a browser puts it.
 */
function restingPlace(): HTMLElement {
  const title = screen.getByRole('heading', { name: t.title({ path: 'Oh Hi.md' }) })
  expect(title).toHaveAttribute('tabindex', '0')
  for (const button of screen.getAllByRole('button')) {
    expect(title.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
  return title
}

function open() {
  const onResolve = vi.fn()
  const onVanished = vi.fn()
  render(ReviewModal, { review, onResolve, onVanished })
  return { onResolve, onVanished, user: userEvent.setup() }
}

describe('ReviewModal: opening under the person’s hands', () => {
  it('the title is the first tab stop, ahead of every button', async () => {
    open()
    await screen.findByRole('dialog')
    restingPlace()
  })

  it('the keys of a sentence still being typed do not resolve it', async () => {
    const { onResolve, onVanished, user } = open()
    await screen.findByRole('dialog')
    restingPlace().focus()
    await user.keyboard('and then{Enter}one more thing ')
    expect(onResolve).not.toHaveBeenCalled()
    expect(onVanished).not.toHaveBeenCalled()
  })

  it('still resolves on a deliberate choice: Tab to a button, or a click', async () => {
    const { onResolve, user } = open()
    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: t.accept_merge() }))
    // No overlap: accepting the merge keeps both edits.
    expect(onResolve).toHaveBeenCalledWith(
      'g-hub',
      'one\ntwo, typed by the person\nthree\nfour, written by the agent\n'
    )
  })
})
