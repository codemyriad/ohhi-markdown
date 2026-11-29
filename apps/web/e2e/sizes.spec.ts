/**
 * The size scale (`navigation-shaping` N6), measured: the tab strip, the
 * toolbar, an icon button, a tab's label and close mark, a tree row and a
 * menu row all read `--ed-size-*`, which has a fine-pointer value and a
 * larger one under `pointer: coarse`. Each case boots the default layout
 * over the seeded memory vault and measures what is drawn.
 *
 * The coarse scale is reached with Playwright's `hasTouch`: in Chromium a
 * context with touch answers `(pointer: coarse)`, which every case asserts
 * before it measures anything.
 */
import { expect, test, type Page } from '@playwright/test'
import { appUrl, dismissToasts, expectAccessible, openByQuickOpen, tabNamed } from './fixtures.js'

interface Scale {
  bar: number
  strip: number
  label: string
  close: number
  closeGlyph: number
  control: number
  /** The control inside a strip-height row: the scale's, held 4px inside the row. */
  stripControl: number
  icon: number
  row: number
  menuRow: number
}

const SCALES: Record<'fine' | 'coarse', Scale> = {
  fine: { bar: 40, strip: 36, label: '13px', close: 22, closeGlyph: 11, control: 30, stripControl: 30, icon: 16, row: 32, menuRow: 32 },
  coarse: { bar: 48, strip: 44, label: '15px', close: 32, closeGlyph: 16, control: 44, stripControl: 40, icon: 20, row: 44, menuRow: 44 },
}

/** Half of the gutter beside a group's shape: `pane-drag.ts`'s `SEAM_INSET`. */
const SEAM_INSET = 3

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Note toolbar' })

/** `{ width, height }` of the first element matching `selector`, rounded. */
async function size(page: Page, selector: string): Promise<{ width: number; height: number }> {
  const box = (await page.locator(selector).first().boundingBox())!
  return { width: Math.round(box.width), height: Math.round(box.height) }
}

for (const pointer of ['fine', 'coarse'] as const) {
  const scale = SCALES[pointer]
  test.describe(`${pointer} pointer`, () => {
    test.use(pointer === 'coarse' ? { hasTouch: true } : {})

    test('the bars, a tab, a control, a row and a menu row are the scale’s', async ({ page }) => {
      await page.goto(appUrl({ room: `sizes-${pointer}`, layout: null }))
      await expect(toolbar(page)).toBeVisible({ timeout: 15_000 })
      await dismissToasts(page)
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(pointer === 'coarse')
      await openByQuickOpen(page, 'welcome')
      await openByQuickOpen(page, 'ideas')

      // ---- the toolbar and its controls ----
      expect((await size(page, '[data-testid="toolbar"]')).height).toBe(scale.bar)
      expect(await size(page, '[data-testid="toggle-tree"]')).toEqual({ width: scale.control, height: scale.control })
      expect(await size(page, '[data-testid="toggle-tree"] svg')).toEqual({ width: scale.icon, height: scale.icon })
      // The sync readout's box is the control's; its glyph is band C's own 16px at every pointer.
      const sync = '[data-testid="sync-readout"] button'
      expect(await size(page, sync)).toEqual({ width: scale.control, height: scale.control })
      expect(await size(page, `${sync} svg`)).toEqual({ width: 16, height: 16 })

      // ---- the strip, a tab's label and its close mark ----
      const strip = (await page.locator('[data-strip]').first().boundingBox())!
      expect(Math.round(strip.height)).toBe(scale.strip)
      const tab = tabNamed(page, 'ideas')
      await expect(tab.getByRole('tab')).toHaveCSS('font-size', scale.label)
      const close = tab.locator('[data-tab-close]')
      const closeBox = (await close.boundingBox())!
      expect({ width: Math.round(closeBox.width), height: Math.round(closeBox.height) }).toEqual({ width: scale.close, height: scale.close })
      const glyph = (await close.locator('svg').boundingBox())!
      expect(Math.round(glyph.width)).toBe(scale.closeGlyph)
      // The mark sits inside its tab, and the tab inside the strip.
      expect(closeBox.y).toBeGreaterThanOrEqual(strip.y)
      expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(strip.y + strip.height)
      // The strip's own controls: the scale's, held inside the strip's hairline.
      for (const control of ['tab-new:', 'tab-more:', 'tab-mode:']) {
        const box = (await page.locator(`[data-testid^="${control}"]`).first().boundingBox())!
        expect(Math.round(box.height), control).toBe(scale.stripControl)
        expect(box.width, control).toBeGreaterThanOrEqual(scale.stripControl)
        expect(box.y, control).toBeGreaterThanOrEqual(strip.y)
        expect(box.y + box.height, control).toBeLessThanOrEqual(strip.y + strip.height - 1)
      }

      // ---- a menu row (the tab's menu), then a group's shape ----
      await tab.click({ button: 'right' })
      expect((await size(page, '[data-testid="tab-menu:new-group"]')).height).toBe(scale.menuRow)
      await page.getByTestId('tab-menu:new-group').click()
      await expect(page.getByTestId('group-manage')).toBeVisible()
      await page.getByTestId('group-manage-close').click()
      await expect(page.getByTestId('group-manage')).toHaveCount(0)
      // The gutter beside a shape does not scale: the drop geometry's seam is half of it.
      const shape = page.locator('[data-group-shape]').first()
      await expect(shape).toHaveCSS('margin-left', `${SEAM_INSET * 2}px`)
      await expect(shape).toHaveCSS('margin-right', `${SEAM_INSET * 2}px`)
      const shapeBox = (await shape.boundingBox())!
      const stripNow = (await page.locator('[data-strip]').first().boundingBox())!
      expect(Math.round(stripNow.height)).toBe(scale.strip)
      expect(shapeBox.y).toBeGreaterThan(stripNow.y)
      expect(shapeBox.y + shapeBox.height).toBeLessThan(stripNow.y + stripNow.height)
      // A grouped tab's close mark still fits inside the shape.
      const groupedClose = (await shape.locator('[data-tab-close]').first().boundingBox())!
      expect(groupedClose.y).toBeGreaterThanOrEqual(shapeBox.y)
      expect(groupedClose.y + groupedClose.height).toBeLessThanOrEqual(shapeBox.y + shapeBox.height)
      await expect(page.locator('[data-testid^="group-chip:"]').first()).toHaveCSS('font-size', scale.label)
      await expectAccessible(page, `the strip with a group, ${pointer} pointer`)

      // ---- the navigator: its header is the strip's height, its rows the scale's ----
      await page.getByTestId('toggle-tree').click()
      const drawer = page.getByTestId('navigator-drawer')
      await expect(drawer).toBeVisible()
      const header = (await drawer.getByTestId('navigator-header').boundingBox())!
      expect(Math.round(header.height)).toBe(scale.strip)
      const pin = (await drawer.getByTestId('navigator-pin').boundingBox())!
      expect(Math.round(pin.height)).toBe(scale.stripControl)
      expect(pin.y + pin.height).toBeLessThanOrEqual(header.y + header.height - 1)
      expect((await size(page, '[data-testid="dir-item:notes"]')).height).toBe(scale.row)
      expect((await size(page, '[data-testid="file-item:notes/welcome.md"]')).height).toBe(scale.row)
      await drawer.getByTestId('file-item:notes/welcome.md').click({ button: 'right' })
      expect((await size(page, '[data-testid^="tree-menu:"]')).height).toBe(scale.menuRow)
      await expectAccessible(page, `the navigator and a tree menu, ${pointer} pointer`)
      await page.keyboard.press('Escape')
      await page.getByTestId('toggle-tree').click()
      await expect(drawer).toHaveCount(0)

      // ---- the dock panel's tab row lines up with the strip ----
      await page.getByTestId('rail-icon:links').click()
      const panel = page.getByTestId('dock-panel')
      await expect(panel).toBeVisible()
      const row = (await panel.getByRole('tablist').locator('..').boundingBox())!
      expect(Math.round(row.height)).toBe(scale.strip)
      const collapse = (await panel.getByTestId('rail-collapse').boundingBox())!
      expect(Math.round(collapse.height)).toBe(scale.stripControl)
      await panel.getByTestId('rail-collapse').click()
      await expect(panel).toHaveCount(0)
      // Closed, the strip is its control inside `p-1`, and never over the text.
      const dockControl = (await page.getByTestId('rail-expand').boundingBox())!
      expect(Math.round(dockControl.width)).toBe(scale.control)

      // ---- the folder browser's list rows ----
      await toolbar(page).getByTestId('path-level:notes').click()
      await expect(page.getByTestId('folder-browser')).toBeVisible()
      await page.getByTestId('browse-layout:list').click()
      expect((await size(page, '[data-testid="browse-note:notes/welcome.md"]')).height).toBe(scale.row)
      await expectAccessible(page, `the folder browser as a list, ${pointer} pointer`)
    })
  })
}

test('a theme that restates a size pins it at every pointer', async ({ page }) => {
  await page.goto(appUrl({ room: 'sizes-pinned', layout: null }))
  await expect(toolbar(page)).toBeVisible({ timeout: 15_000 })
  await dismissToasts(page)
  await openByQuickOpen(page, 'welcome')
  expect((await size(page, '[data-strip]')).height).toBe(SCALES.fine.strip)
  // What a vault theme does, in the layer the app loads one into.
  await page.addStyleTag({
    content: '@layer editor.user { :root { --ed-size-strip: 44px; --ed-size-control: 44px; } }',
  })
  expect((await size(page, '[data-strip]')).height).toBe(SCALES.coarse.strip)
  expect((await size(page, '[data-testid="toggle-tree"]')).height).toBe(SCALES.coarse.control)
  // The derived in-strip control follows what the theme set.
  expect((await size(page, '[data-testid^="tab-new:"]')).height).toBe(SCALES.coarse.stripControl)
})
