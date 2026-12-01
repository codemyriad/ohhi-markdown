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
import { appUrl, dismissToasts, expectAccessible, openByQuickOpen, paneTabs, runCommand, seedProvider } from './fixtures.js'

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
  await expect(page.getByTestId('browse-notes').locator('> li')).toHaveCount(3)
  // Each note has a star for the favourites; the binary has none.
  await expect(page.getByTestId('browse-notes').locator('[data-testid^="browse-favourite:"]')).toHaveCount(2)
  await expect(page.getByTestId('browse-note:notes/welcome.md')).toHaveText('welcome')
  await expect(page.getByTestId('browse-file:notes/img.png')).toContainText('img.png')
  // With the browser focused the path is the browser's own, its last level current.
  await expect(path(page).getByTestId('path-level:notes')).toHaveAttribute('aria-current', 'page')
  await expectAccessible(page, 'the folder browser, grid')

  // Up goes to the top IN PLACE: still two tabs. (The vault's name in the
  // path is Home since N5 — `home.spec.ts`.)
  await page.getByTestId('browse-up').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(page.getByTestId('browse-folder:notes')).toContainText('2 notes')

  // Into the folder: the keyboard lands on the folder's name, not on the page.
  await page.getByTestId('browse-folder:notes').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  await expect(page.getByTestId('browse-title')).toBeFocused()
  // Back and Forward walk the tab's own trail.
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

  // From the note, a browse command reuses the pane's browser tab: never a second one.
  await runCommand(page, 'Browse the vault')
  await expect(browser(page)).toHaveAttribute('data-folder', '')
  await expect(paneTabs(page)).toHaveCount(3)
  await expect(page.getByTestId('editor-area').getByTestId('folder-browser')).toHaveCount(1)
  // …and the folder it was on is one Back away.
  await toolbar(page).getByTestId('nav:back').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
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

  // The menu lists every level, top first: the first is Home, the rest open
  // the browser there.
  await path(page).getByTestId('path-levels').click()
  const items = page.getByTestId('path-menu').getByRole('menuitem')
  await expect(items).toHaveCount(2)
  await expect(items.nth(1)).toHaveText('notes')
  await expectAccessible(page, 'the collapsed path and its menu')
  await items.first().click()
  await expect(page.getByTestId('path-menu')).toHaveCount(0)
  await expect(page.locator('[data-testid^="empty-tab:"]').first()).toBeVisible()
  // On Home there is one level, and nothing to collapse.
  await expect(path(page)).toHaveAttribute('data-collapsed', 'false')
  await expectAccessible(page, 'the folder browser on a small screen')
})

/**
 * The bar's right end carries the sync readout and must never be pushed out
 * (golden rule 4). The worst case for it: a phone's width, every optional
 * right-hand readout drawn (a provider → `session`, developer tools →
 * `inspector`), and a folder whose name is far longer than the bar.
 */
function longFolderAt(width: number, pointer: 'fine' | 'coarse'): void {
  const coarse = pointer === 'coarse'
  test(`at ${width}px a long folder name truncates and the sync readout stays on the bar${coarse ? ' (coarse pointer)' : ''}`, async ({ page }) => {
    const LONG = 'A folder with a remarkably long name that no toolbar could ever show in full'
    await seedProvider(page, 'http://127.0.0.1:9/v1', { devtools: true })
    await boot(page, `browse-long-${width}${coarse ? '-coarse' : ''}`)
    // The scale under test (`navigation-shaping` N6): `hasTouch` is what makes Chromium answer `pointer: coarse`.
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(coarse)
    // The folder and a note in it, from the tree's own menu.
    await page.getByTestId('toggle-tree').click()
    // The root's own menu: the empty space the tree keeps under its LAST row,
    // found from that row (the tree may scroll, and its middle is a row once
    // rows are a finger's height).
    const spot = await page.getByTestId('tree-root').evaluate((root) => {
      root.scrollTop = root.scrollHeight
      const box = root.getBoundingClientRect()
      const rows = [...root.querySelectorAll('[role="treeitem"]')].map((row) => row.getBoundingClientRect().bottom)
      const under = Math.max(box.top, ...rows)
      return { x: box.left + box.width / 2, y: (under + box.bottom) / 2, room: box.bottom - under }
    })
    expect(spot.room).toBeGreaterThan(8)
    await page.mouse.click(spot.x, spot.y, { button: 'right' })
    await page.getByTestId('tree-menu:new-folder').click()
    await page.getByTestId('tree-op-name').fill(LONG)
    await page.getByTestId('tree-op-confirm').click()
    await expect(page.getByTestId('tree-op-dialog')).toHaveCount(0)
    await page.getByTestId(`dir-item:${LONG}`).click({ button: 'right' })
    await page.getByTestId('tree-menu:new-file').click()
    await expect(path(page).getByTestId(`path-level:${LONG}`)).toBeVisible()

    await page.setViewportSize({ width, height: 780 })
    await expect(path(page)).toHaveAttribute('data-collapsed', 'true')
    await expect(toolbar(page).getByTestId('session-open')).toBeVisible()
    await expect(toolbar(page).getByTestId('inspector-open')).toBeVisible()

    const measured = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>('[data-testid="toolbar"]')!
      const box = (testid: string) => {
        const r = bar.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!.getBoundingClientRect()
        return { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) }
      }
      const levels = bar.querySelector<HTMLElement>('[data-testid="path-levels"]')!.getBoundingClientRect()
      // What the path PAINTS: its children's boxes, cut where the path clips itself.
      const nav = bar.querySelector<HTMLElement>('[data-testid="path"]')!
      const navBox = nav.getBoundingClientRect()
      const clips = getComputedStyle(nav).overflowX !== 'visible'
      const drawn = [...nav.querySelectorAll<HTMLElement | SVGElement>('*')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
      const furthest = Math.max(navBox.left, ...drawn.map((r) => r.right))
      const crumb = bar.querySelector<HTMLElement>('[data-testid^="path-level:"]')!
      return {
        viewport: document.documentElement.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        barOverflow: bar.scrollWidth - bar.clientWidth,
        left: box('toolbar-left'),
        right: box('toolbar-right'),
        path: box('path'),
        sync: box('sync-pill-note'),
        bar: Math.round(bar.getBoundingClientRect().height),
        levels: { left: Math.round(levels.left), right: Math.round(levels.right) },
        pathClips: clips,
        pathPaintedRight: Math.round(clips ? Math.min(furthest, navBox.right) : furthest),
        crumbTruncated: crumb.scrollWidth > crumb.clientWidth,
      }
    })
    console.log(`toolbar at ${width}px (${pointer} pointer): ${JSON.stringify(measured)}`)
    expect(measured.pageOverflow).toBe(0)
    expect(measured.barOverflow).toBe(0)
    // The sync readout, whole and on screen; the right group ends inside the bar.
    expect(measured.sync.width).toBeGreaterThan(0)
    expect(measured.sync.left).toBeGreaterThanOrEqual(0)
    expect(measured.sync.right).toBeLessThanOrEqual(measured.viewport)
    expect(measured.right.right).toBeLessThanOrEqual(measured.viewport)
    // The scale's bar, and a sync control of the scale's height: a phone-width
    // bar narrows its controls (`--ed-size-control-narrow`), never shortens them.
    expect(measured.bar).toBe(coarse ? 48 : 40)
    expect(measured.sync.height).toBe(coarse ? 44 : 30)
    expect(measured.sync.width).toBe(24)
    // Nothing of the left group is drawn over the right one: the path clips
    // itself, so its rightmost painted child ends before the right group begins.
    expect(measured.left.right).toBeLessThanOrEqual(measured.right.left)
    expect(measured.pathClips).toBe(true)
    expect(measured.pathPaintedRight).toBeLessThanOrEqual(measured.right.left)
    expect(measured.levels.right).toBeLessThanOrEqual(measured.right.left)
    // The path gave way instead: it ends before the right group begins, its name cut.
    expect(measured.path.right).toBeLessThanOrEqual(measured.right.left)
    expect(measured.path.width).toBeLessThanOrEqual(Math.ceil(width * 0.28) + 1)
    expect(measured.crumbTruncated).toBe(true)
    await expectAccessible(page, `the toolbar at ${width}px with a long folder name`)
  })
}

for (const width of [360, 400]) longFolderAt(width, 'fine')
test.describe('under a coarse pointer', () => {
  test.use({ hasTouch: true })
  for (const width of [360, 400]) longFolderAt(width, 'coarse')
})
