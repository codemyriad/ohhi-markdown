// @vitest-environment jsdom
import { FilePlus } from '@lucide/svelte'
import { cleanup, render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import IconButton from './IconButton.svelte'

afterEach(cleanup)

describe('IconButton', () => {
  it('has an accessible name and shows its label on keyboard focus, not only hover', async () => {
    const user = userEvent.setup()
    render(IconButton, { label: 'New note', icon: FilePlus })
    const button = screen.getByRole('button', { name: 'New note' })
    expect(screen.queryByRole('tooltip')).toBeNull()

    await user.tab()
    expect(button).toHaveFocus()
    const tip = await screen.findByRole('tooltip')
    expect(tip).toHaveTextContent('New note')
  })

  it('with a visible label, drops the tooltip and keeps the name', () => {
    render(IconButton, { label: 'New note', icon: FilePlus, showLabel: true })
    expect(screen.getByRole('button', { name: 'New note' })).toBeInTheDocument()
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('is on the size scale by default: its box and glyph read the tokens, no literal padding', () => {
    render(IconButton, { label: 'New note', icon: FilePlus })
    const button = screen.getByRole('button', { name: 'New note' })
    expect(button).toHaveClass('min-h-ed-control')
    expect(button.className).toContain('--ed-size-control')
    expect(button).not.toHaveClass('p-1')
    expect(button.querySelector('svg')).toHaveClass('size-ed-icon')
  })

  it('fixed takes it off the scale (the floating bars): the padded box, the glyph at its own size', () => {
    render(IconButton, { label: 'Bold', icon: FilePlus, fixed: true })
    const button = screen.getByRole('button', { name: 'Bold' })
    expect(button).toHaveClass('p-1')
    expect(button.className).not.toContain('ed-control')
    const glyph = button.querySelector('svg')!
    expect(glyph).not.toHaveClass('size-ed-icon')
    expect(glyph).toHaveAttribute('width', '16')
  })

  it('keeps a caller’s glyph class beside the scale’s (the sync icon’s unlayered rule)', () => {
    render(IconButton, { label: 'Shared', icon: FilePlus, iconClass: 'ed-sync-icon' })
    const glyph = screen.getByRole('button', { name: 'Shared' }).querySelector('svg')!
    expect(glyph).toHaveClass('ed-sync-icon')
    expect(glyph).toHaveClass('size-ed-icon')
  })

  it('a hint says more than the name: the tooltip carries the key, the name stays the title', async () => {
    const user = userEvent.setup()
    render(IconButton, { label: 'Bold', hint: 'Bold · Ctrl+B', icon: FilePlus })
    const button = screen.getByRole('button', { name: 'Bold' })
    expect(button).not.toHaveAttribute('title')
    await user.hover(button)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Bold · Ctrl+B')
  })
})
