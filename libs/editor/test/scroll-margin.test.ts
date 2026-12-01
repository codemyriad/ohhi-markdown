/**
 * The scroller's bottom padding is a scroll margin (`scrollerPaddingMargin`):
 * CM6 ignores padding when it keeps the caret in view, so without it the
 * caret line could sit behind the host's floating format bar.
 */
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollerPaddingMargin } from '../src/markdown-editor.js'

function viewWithPadding(paddingBottom: string): EditorView {
  const scrollDOM = { paddingBottom }
  vi.stubGlobal('getComputedStyle', (el: { paddingBottom: string }) => ({ paddingBottom: el.paddingBottom }))
  return { scrollDOM } as unknown as EditorView
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('scrollerPaddingMargin', () => {
  it('answers the computed bottom padding as the bottom margin', () => {
    expect(scrollerPaddingMargin(viewWithPadding('72px'))).toEqual({ bottom: 72 })
    expect(scrollerPaddingMargin(viewWithPadding('40.5px'))).toEqual({ bottom: 40.5 })
  })

  it('answers nothing without padding', () => {
    expect(scrollerPaddingMargin(viewWithPadding('0px'))).toBeNull()
    expect(scrollerPaddingMargin(viewWithPadding(''))).toBeNull()
  })
})
