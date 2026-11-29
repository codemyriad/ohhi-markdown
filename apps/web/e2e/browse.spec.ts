/**
 * The folder browser and the toolbar's folder path (`navigation-shaping` N4):
 * the `path` readout names the open note's folders and opens the `browse`
 * view tab at any of them; the browser goes into a folder in place, Back
 * returns to the folder before, and a note opens as it does from the tree.
 *
 * Every case boots the default layout (`layout: null`) — the one that lists
 * `path` in `toolbar.left` — over the seeded memory vault: `notes/welcome.md`,
 * `notes/ideas.md` and the binary `notes/img.png`.
 */
import { expect, test, type Page } from '@playwright/test'
import { appUrl, dismissToasts, expectAccessible, openByQuickOpen, paneTabs } from './fixtures.js'

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Note toolbar' })
const path = (page: Page) => toolbar(page).getByTestId('path')
const browser = (page: Page) => page.getByTestId('folder-browser')

async function boot(page: Page, room: string): Promise<void> {
  await page.goto(appUrl({ room, layout: null }))
  await expect(toolbar(page)).toBeVisible({ timeout: 15_000 })
  await dismissToasts(page)
}

test('the path opens the browser; a folder goes in place, Back returns, a note opens in its own tab', async ({ page }) => {
  await boot(page, 'browse-flow')
  await openByQuickOpen(page, 'welcome')

  // Folders only: the vault, then `notes` — never the note's name.
  await expect(path(page)).toHaveAttribute('data-collapsed', 'false')
  await expect(path(page).getByRole('listitem')).toHaveCount(2)
  await expect(path(page).getByTestId('path-level:notes')).toHaveText('notes')
  await expect(path(page)).not.toContainText('welcome')

  // A level opens the browser there, as a tab beside the note.
  await path(page).getByTestId('path-level:notes').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  await expect(page.getByTestId('browse-title')).toHaveText('notes')
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(paneTabs(page, { selected: true })).toContainText('notes')
  // The tree's order and its stance on a binary: listed, not openable.
  await expect(page.getByTestId('browse-notes').locator('[data-testid]')).toHaveCount(3)
  await expect(page.getByTestId('browse-note:notes/welcome.md')).toHaveText('welcome')
  await expect(page.getByTestId('browse-file:notes/img.png')).toContainText('img.png')
  // With the browser focused the path is the browser's own, its last level current.
  await expect(path(page).getByTestId('path-level:notes')).toHaveAttribute('aria-current', 'page')
  await expectAccessible(page, 'the folder browser, grid')

  // The vault's name goes to the top IN PLACE: still two tabs.
  await path(page).getByTestId('path-level:').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(page.getByTestId('browse-folder:notes')).toContainText('2 notes')

  // Into the folder, then Back and Forward walk the tab's own trail.
  await page.getByTestId('browse-folder:notes').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  await toolbar(page).getByTestId('nav:back').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await toolbar(page).getByTestId('nav:back').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  await expect(toolbar(page).getByTestId('nav:back')).toBeDisabled()
  await toolbar(page).getByTestId('nav:forward').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await page.getByTestId('browse-folder:notes').click()

  // The list layout, kept on the device.
  await page.getByTestId('browse-layout:list').click()
  await expect(browser(page)).toHaveAttribute('data-layout', 'list')
  await expect(page.getByTestId('browse-layout:list')).toHaveAttribute('aria-pressed', 'true')
  await expectAccessible(page, 'the folder browser, list')

  // The tab comes back on its folder, in the layout chosen.
  await page.waitForTimeout(600)
  await page.reload()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes', { timeout: 15_000 })
  await expect(browser(page)).toHaveAttribute('data-layout', 'list')
  await dismissToasts(page)

  // A note opens in a tab of its own; the browser stays where it was.
  await page.getByTestId('browse-note:notes/ideas.md').click()
  await expect(browser(page)).toHaveCount(0)
  await expect(paneTabs(page)).toHaveCount(3)
  await expect(paneTabs(page, { selected: true })).toContainText('ideas')
  await expect(path(page).getByTestId('path-level:notes')).not.toHaveAttribute('aria-current', 'page')
})

test('the browse commands: the vault from anywhere, the open note’s folder', async ({ page }) => {
  await boot(page, 'browse-commands')
  await openByQuickOpen(page, 'ideas')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Browse this folder')
  await expect(page.getByTestId('command-palette-row').first()).toContainText('Browse this folder')
  await page.keyboard.press('Enter')
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')

  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Browse the vault')
  await expect(page.getByTestId('command-palette-row').first()).toContainText('Browse the vault')
  await page.keyboard.press('Enter')
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await expect(page.getByTestId('browse-up')).toHaveCount(0)
})

test('narrow: the path collapses to the nearest folder with every level behind a menu, and the bar does not overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await boot(page, 'browse-narrow')
  await openByQuickOpen(page, 'welcome')

  await expect(path(page)).toHaveAttribute('data-collapsed', 'true')
  await expect(path(page).getByTestId('path-level:notes')).toBeVisible()
  await expect(path(page).getByTestId('path-level:')).toHaveCount(0)

  const overflow = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      bar: bar.scrollWidth - bar.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, bar: 0 })
  const right = (await toolbar(page).getByTestId('toolbar-right').boundingBox())!
  const left = (await toolbar(page).getByTestId('toolbar-left').boundingBox())!
  expect(right.x + right.width).toBeLessThanOrEqual(390)
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width - 1)

  // The menu lists every level, top first; each opens the browser there.
  await path(page).getByTestId('path-levels').click()
  const items = page.getByTestId('path-menu').getByRole('menuitem')
  await expect(items).toHaveCount(2)
  await expect(items.nth(1)).toHaveText('notes')
  await expectAccessible(page, 'the collapsed path and its menu')
  await items.first().click()
  await expect(page.getByTestId('path-menu')).toHaveCount(0)
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  // At the top there is one level, and nothing to collapse.
  await expect(path(page)).toHaveAttribute('data-collapsed', 'false')
  await expectAccessible(page, 'the folder browser on a small screen')
})
