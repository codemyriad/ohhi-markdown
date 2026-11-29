// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { parseLengthPx, sizeTokenPx } from './size-tokens.js'

afterEach(() => {
  document.documentElement.removeAttribute('style')
  document.body.replaceChildren()
})

describe('parseLengthPx', () => {
  it('reads px, rem against the root size, and a bare zero', () => {
    expect(parseLengthPx('36px')).toBe(36)
    expect(parseLengthPx(' 44px ')).toBe(44)
    expect(parseLengthPx('2.25rem')).toBe(36)
    expect(parseLengthPx('2rem', 20)).toBe(40)
    expect(parseLengthPx('.5rem')).toBe(8)
    expect(parseLengthPx('0')).toBe(0)
  })

  it('refuses what is not a plain length', () => {
    for (const value of ['', '36', '50%', 'calc(30px + 2px)', 'min(44px, 40px)', '3em', 'auto', 'px']) {
      expect(parseLengthPx(value), value).toBeNull()
    }
  })
})

describe('sizeTokenPx', () => {
  // jsdom does not inherit custom properties through getComputedStyle, so
  // these declare the token on the element read; that a host's value reaches
  // its subtree is the browser's doing, measured in `e2e/sizes.spec.ts`.
  it('reads the token as the element computes it, in px and in rem', () => {
    const el = document.createElement('div')
    document.body.append(el)
    el.style.setProperty('--ed-size-control', '30px')
    expect(sizeTokenPx(el, '--ed-size-control', 1)).toBe(30)
    el.style.setProperty('--ed-size-control', ' 44px')
    expect(sizeTokenPx(el, '--ed-size-control', 1)).toBe(44)
    document.documentElement.style.fontSize = '20px'
    el.style.setProperty('--ed-size-control', '2rem')
    expect(sizeTokenPx(el, '--ed-size-control', 1)).toBe(40)
  })

  it('falls back when the token is unset, not a plain length, or there is no element', () => {
    const el = document.createElement('div')
    document.body.append(el)
    expect(sizeTokenPx(el, '--ed-size-control', 30)).toBe(30)
    el.style.setProperty('--ed-size-control', 'calc(1px + 2px)')
    expect(sizeTokenPx(el, '--ed-size-control', 30)).toBe(30)
    el.style.setProperty('--ed-size-control', '0px')
    expect(sizeTokenPx(el, '--ed-size-control', 30)).toBe(30)
    expect(sizeTokenPx(null, '--ed-size-control', 30)).toBe(30)
  })
})
