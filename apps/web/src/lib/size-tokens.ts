/**
 * The size scale, read from script (`navigation-shaping` N6).
 *
 * Sizes are CSS: `--ed-size-*` in `@ohhi/ui`'s contract, a fine-pointer value
 * and a larger one under `pointer: coarse`, either of which a theme may pin.
 * Markup reads them as utilities (`h-ed-strip`, `min-h-ed-control`). The few
 * places that do geometry in script — the dock deciding whether its strip
 * fits the margin — read the same token here, so no constant in TypeScript
 * has to agree with a stylesheet.
 */

/** The media query the larger scale applies under; a change of it is a change of every size. */
export const COARSE_POINTER = '(pointer: coarse)'

/** The query's list, or `null` where there is no `matchMedia` (a test, a prerender). */
export function coarsePointerQuery(): MediaQueryList | null {
  try {
    return typeof matchMedia === 'function' ? matchMedia(COARSE_POINTER) : null
  } catch {
    return null
  }
}

/**
 * The px a size token resolves to where `el` stands (a host may restate one
 * for its subtree), or `fallback` when it resolves to nothing.
 *
 * Measured, not parsed: a probe as wide as `var(name)` is laid out inside
 * `el` and removed, so `calc()`, `min()`, `rem` and `em` values all come
 * back as what the stylesheet draws. It adds and removes a node — a caller
 * that observes `el`'s subtree reads once and keeps the answer.
 */
export function sizeTokenPx(el: Element | null | undefined, name: `--ed-size-${string}`, fallback: number): number {
  if (!el) return fallback
  const probe = el.ownerDocument.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText =
    'position:absolute;visibility:hidden;pointer-events:none;box-sizing:content-box;height:0;margin:0;padding:0;border:0'
  probe.style.width = `var(${name})`
  el.append(probe)
  const px = probe.getBoundingClientRect().width
  probe.remove()
  return Number.isFinite(px) && px > 0 ? px : fallback
}
