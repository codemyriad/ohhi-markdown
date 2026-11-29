/**
 * The size scale, read from script (`navigation-shaping` N6).
 *
 * Sizes are CSS: `--ed-size-*` in `@ohhi/ui`'s contract, a fine-pointer value
 * and a larger one under `pointer: coarse`, either of which a theme may pin.
 * Markup reads them as utilities (`h-ed-strip`, `size-ed-control`). The few
 * places that do geometry in script — the dock deciding whether its strip
 * fits the margin — read the same token here, so no constant in TypeScript
 * has to agree with a stylesheet.
 */

/** The media query the larger scale applies under; a change of it is a change of every size. */
export const COARSE_POINTER = '(pointer: coarse)'

/**
 * A token's declared length in px: `36px`, `2.25rem` (against `rootFontPx`),
 * or a bare `0`. Anything else — an empty value, a `calc()`, a percentage —
 * is `null`: the caller falls back rather than guess.
 */
export function parseLengthPx(value: string, rootFontPx = 16): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)?$/.exec(value.trim())
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  if (m[2] === 'rem') return n * rootFontPx
  if (m[2] === 'px' || n === 0) return n
  return null
}

/**
 * The px value of a size token as `el` sees it (a host may restate one for
 * its subtree), or `fallback` when it is unset or not a plain length.
 */
export function sizeTokenPx(el: Element | null | undefined, name: `--ed-size-${string}`, fallback: number): number {
  if (!el) return fallback
  const view = el.ownerDocument.defaultView
  if (!view) return fallback
  const root = parseFloat(view.getComputedStyle(el.ownerDocument.documentElement).fontSize)
  const px = parseLengthPx(view.getComputedStyle(el).getPropertyValue(name), Number.isFinite(root) ? root : 16)
  return px !== null && px > 0 ? px : fallback
}
