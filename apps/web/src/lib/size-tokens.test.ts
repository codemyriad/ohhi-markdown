// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { coarsePointerQuery, sizeTokenPx } from './size-tokens.js'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/**
 * jsdom lays nothing out, so the probe's width is stubbed: these cover what
 * the function does around the measurement. That a `calc()` or a host's
 * restated value comes back as drawn is the browser's doing.
 */
function layOut(width: number): { seen: string[] } {
  const seen: string[] = []
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    seen.push(`${this.parentElement?.id ?? ''}|${this.style.width}`)
    return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }
  })
  return { seen }
}

describe('sizeTokenPx', () => {
  it('measures a probe as wide as the token, inside the element asked about, and removes it', () => {
    const host = document.createElement('div')
    host.id = 'host'
    document.body.append(host)
    const { seen } = layOut(44)
    expect(sizeTokenPx(host, '--ed-size-control', 30)).toBe(44)
    expect(seen).toEqual(['host|var(--ed-size-control)'])
    expect(host.childElementCount).toBe(0)
  })

  it('falls back when the token resolves to nothing, or there is no element', () => {
    const host = document.createElement('div')
    document.body.append(host)
    layOut(0)
    expect(sizeTokenPx(host, '--ed-size-control', 30)).toBe(30)
    expect(host.childElementCount).toBe(0)
    expect(sizeTokenPx(null, '--ed-size-control', 30)).toBe(30)
  })
})

describe('coarsePointerQuery', () => {
  it('is null where there is no matchMedia, or it throws', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(coarsePointerQuery()).toBeNull()
    vi.stubGlobal('matchMedia', () => {
      throw new Error('no media')
    })
    expect(coarsePointerQuery()).toBeNull()
  })

  it('asks for the coarse pointer', () => {
    const list = { matches: true } as MediaQueryList
    const ask = vi.fn(() => list)
    vi.stubGlobal('matchMedia', ask)
    expect(coarsePointerQuery()).toBe(list)
    expect(ask).toHaveBeenCalledWith('(pointer: coarse)')
  })
})
