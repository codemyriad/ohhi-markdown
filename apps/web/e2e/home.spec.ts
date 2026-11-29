/**
 * Home (`navigation-shaping` N5): what a tab with no note in it shows. One
 * field that finds a note or names a new one, a shelf of the vault's top
 * folders, the person's favourites and tab groups, Recent folded — and the
 * ways to it and from it: the folder path's first level, `nav.home`, and the
 * file tree's two doors to the folder browser.
 *
 * Memory vault contract, like `browse.spec.ts`: `notes/welcome.md`,
 * `notes/ideas.md` and the binary `notes/img.png`. The cases that drive the
 * file tree boot `dense` (the navigator as a column); the one about the
 * toolbar's path boots the default layout, which is the one that lists it.
 * The rules themselves are unit-tested (`Home.test.ts`, `folder-usage.test.ts`,
 * `PathReadout.test.ts`, `workspace-panes.test.ts`); this is the wiring a
 * person sees, with axe over each state of the page.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  appUrl,
  chips,
  dismissToasts,
  expectAccessible,
  openApp,
  openByQuickOpen,
  panes,
  paneTabs,
  runCommand,
  splitRight,
  tabNamed,
} from './fixtures.js'

const WELCOME = 'notes/welcome.md'
const IDEAS = 'notes/ideas.md'

/** Home in a pane (the first, unless told): its root keeps the launcher's testid, `empty-tab:<pane>`, and says how it is laid out. */
const home = (page: Page, pane = 0): Locator =>
  panes(page).nth(pane).locator('[data-testid^="empty-tab:"][data-wide]')
const field = (page: Page, pane = 0): Locator => panes(page).nth(pane).locator('[data-testid$="-input"]')
const browser = (page: Page): Locator => page.getByTestId('folder-browser')

/** A folder at the top of the vault, from the tree's own menu — asked for on the tree's empty space, under its rows. */
async function newTopFolder(page: Page, name: string): Promise<void> {
  const tree = page.getByTestId('file-tree')
  const box = (await tree.boundingBox())!
  await tree.click({ button: 'right', position: { x: box.width / 2, y: box.height - 24 } })
  await page.getByTestId('tree-menu:new-folder').click()
  await page.getByTestId('tree-op-name').fill(name)
  await page.getByTestId('tree-op-confirm').click()
  await expect(page.getByTestId('tree-op-dialog')).toHaveCount(0)
  await expect(page.getByTestId(`dir-item:${name}`)).toBeVisible()
}

test('a new tab shows Home: the field finds a note and fills the tab, or makes the note it was given the name of', async ({
  page,
}) => {
  await openApp(page, 'home-field')

  // Nothing is open: the pane's one tab is Home.
  await expect(home(page)).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(1)
  await expect(paneTabs(page, { selected: true })).toContainText('Home')
  await expect(page.getByTestId('home-folder:notes')).toContainText('2 notes')
  await expect(page.getByTestId('home-nothing-kept')).toBeVisible()
  await expect(home(page).locator('[data-testid$="-recent"]')).toHaveAttribute('aria-expanded', 'false')
  await expectAccessible(page, 'Home on a fresh vault')

  // Type to find: quick open's matcher, the results in place of everything below.
  await field(page).fill('ideas')
  await expect(home(page).locator('[data-testid$="-row"]')).toHaveCount(1)
  await expect(home(page).locator('[data-testid$="-row"]')).toContainText('ideas')
  await expect(page.getByTestId('home-folders')).toHaveCount(0)
  await expectAccessible(page, 'Home with results')
  // Enter opens the top result IN this tab.
  await field(page).press('Enter')
  await expect(tabNamed(page, 'ideas')).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(1)
  await expect(home(page)).toHaveCount(0)

  // A new tab is Home again.
  await page.keyboard.press('ControlOrMeta+t')
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(home(page)).toBeVisible()

  // A name nothing matches: the field offers to make it, and Enter does.
  await field(page).fill('Reading list')
  const create = home(page).locator('[data-testid$="-create"]')
  await expect(create).toContainText('Create “Reading list”')
  await expectAccessible(page, 'Home offering to create a note')
  await field(page).press('Enter')
  await expect(page.getByTestId('file-item:Reading list.md')).toBeVisible()
  await expect(tabNamed(page, 'Reading list')).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(page.getByTestId('editor-pane').locator('.cm-content')).toBeVisible()

  // New note, for a click: an untitled note in this tab, its title asked for.
  await page.keyboard.press('ControlOrMeta+t')
  await home(page).locator('[data-testid$="-new"]').click()
  await expect(page.getByTestId('file-item:untitled-1.md')).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(3)
  await expect(home(page)).toHaveCount(0)
})

test('a folder tile opens the browser there, Browse all at the top; the tree has its own two doors', async ({ page }) => {
  await openApp(page, 'home-folders')
  await expect(home(page)).toBeVisible()

  // A tile: the folder browser at that folder.
  await page.getByTestId('home-folder:notes').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')

  // Home again, by its command; Browse all opens the top of the vault.
  await runCommand(page, 'Home')
  await expect(home(page)).toBeVisible()
  await expect(page.getByTestId('home-browse-all')).toHaveText('Browse all 1')
  await page.getByTestId('home-browse-all').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')

  // The tree's header: the top of the vault with no New-note folder, then that folder.
  await page.getByTestId('browse-folder:notes').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  await page.getByTestId('tree-browse').click()
  await expect(browser(page)).toHaveAttribute('data-folder', '')

  // A folder's menu: Browse this folder.
  await page.getByTestId('dir-item:notes').click({ button: 'right' })
  await page.getByTestId('tree-menu:browse').click()
  await expect(browser(page)).toHaveAttribute('data-folder', 'notes')
  // One browser in the pane throughout: every door moved the same tab.
  await expect(page.getByTestId('editor-area').getByTestId('folder-browser')).toHaveCount(1)
})

test('a favourite and a saved group are on Home and open from it; side by side when wide, stacked in a split pane', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openApp(page, 'home-kept')

  // A favourite, from the tree's menu.
  await page.getByTestId(`file-item:${IDEAS}`).click({ button: 'right' })
  await page.getByTestId('tree-menu:favourite-add').click()

  // A group of one note, named, then closed: closing is the save.
  await page.getByTestId(`file-item:${WELCOME}`).click()
  await tabNamed(page, 'welcome').click({ button: 'right' })
  await page.getByTestId('tab-menu:new-group').click()
  await page.getByTestId('group-name').fill('Research')
  await page.keyboard.press('Enter')
  await expect(chips(page).first()).toHaveText(/Research/)
  await tabNamed(page, 'welcome').click({ button: 'right' })
  await page.getByTestId('tab-menu:group-close').click()
  await expect(chips(page)).toHaveCount(0)

  // The group was the whole strip, so the pane is on Home — with both lists.
  await expect(home(page)).toBeVisible()
  const favourites = page.getByTestId('home-favourites')
  const groups = page.getByTestId('home-groups')
  const saved = page.locator('[data-testid^="home-group:saved:"]')
  await expect(page.getByTestId(`home-favourite:${IDEAS}`)).toHaveText('ideas')
  await expect(saved).toContainText('Research')
  await expect(saved).toContainText('1 note')
  await expect(saved).toContainText('welcome')
  await expect(page.getByTestId('home-nothing-kept')).toHaveCount(0)
  await expectAccessible(page, 'Home with a favourite and a saved group')

  // Wide: the two lists side by side.
  await expect(home(page)).toHaveAttribute('data-wide', 'true')
  const wideFav = (await favourites.boundingBox())!
  const wideGroups = (await groups.boundingBox())!
  expect(Math.abs(wideFav.y - wideGroups.y)).toBeLessThan(2)
  expect(wideGroups.x).toBeGreaterThan(wideFav.x + wideFav.width - 1)

  // A split pane on the same wide window is narrow: the pane decides, not the window.
  await splitRight(page)
  await expect(home(page, 0)).toHaveAttribute('data-wide', 'false')
  const first = panes(page).first()
  const narrowFav = (await first.getByTestId('home-favourites').boundingBox())!
  const narrowGroups = (await first.getByTestId('home-groups').boundingBox())!
  expect(Math.abs(narrowFav.x - narrowGroups.x)).toBeLessThan(2)
  expect(narrowGroups.y).toBeGreaterThan(narrowFav.y + narrowFav.height - 1)
  await expectAccessible(page, 'Home in two panes, stacked')

  // The saved group reopens in the pane it was asked from, and leaves the list.
  await first.locator('[data-testid^="home-group:saved:"]').click()
  await expect(chips(page).first()).toHaveText(/Research/)
  await expect(tabNamed(page, 'welcome')).toBeVisible()
  // The other pane's Home now lists it as open.
  const open = panes(page).nth(1).locator('[data-testid^="home-group:open:"]')
  await expect(open).toHaveAttribute('data-open', 'true')
  await expect(open).toContainText('Open')

  // The favourite opens in the pane its row was pressed in.
  await panes(page).nth(1).getByTestId(`home-favourite:${IDEAS}`).click()
  await expect(tabNamed(page, 'ideas')).toBeVisible()
  await expect(home(page, 1)).toHaveCount(0)
})

test('narrow: the folder shelf is one row that scrolls sideways, the next tile cut off, every tile reachable by key', async ({
  page,
}) => {
  // The default layout: the navigator is a drawer, so the pane is the window's width.
  await page.goto(appUrl({ room: 'home-shelf', layout: null }))
  await expect(page.getByRole('toolbar', { name: 'Note toolbar' })).toBeVisible({ timeout: 15_000 })
  await dismissToasts(page)
  await page.getByTestId('toggle-tree').click()
  for (const name of ['Archive', 'Projects', 'Reading']) await newTopFolder(page, name)
  await page.getByTestId('toggle-tree').click()
  await expect(page.getByTestId('file-tree')).toHaveCount(0)
  await expect(page.getByTestId('home-browse-all')).toHaveText('Browse all 4')

  // A phone's width.
  await page.setViewportSize({ width: 390, height: 780 })
  await expect(home(page)).toHaveAttribute('data-wide', 'false')

  const shelf = page.getByTestId('home-shelf')
  const tiles = shelf.getByRole('button')
  await expect(tiles).toHaveCount(4)
  const box = (await shelf.boundingBox())!
  const boxes = await Promise.all((await tiles.all()).map(async (tile) => (await tile.boundingBox())!))
  // One row: every tile on the same line.
  for (const b of boxes) expect(Math.abs(b.y - boxes[0].y)).toBeLessThan(2)
  // It scrolls sideways, and some tile is cut by the row's right edge.
  const scroll = await shelf.evaluate((el) => ({ width: el.scrollWidth - el.clientWidth, left: el.scrollLeft }))
  expect(scroll.width).toBeGreaterThan(0)
  const right = box.x + box.width
  expect(boxes.some((b) => b.x < right - 8 && b.x + b.width > right + 8)).toBe(true)
  // The page itself does not scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

  // The keyboard reaches the last tile, and the row follows the focus.
  await tiles.last().focus()
  await expect(tiles.last()).toBeFocused()
  expect(await shelf.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await expectAccessible(page, 'Home on a narrow window, the shelf scrolled')
})

test('the vault’s name in the folder path is Home: it reuses the pane’s Home tab, and reads as current there', async ({
  page,
}) => {
  await page.goto(appUrl({ room: 'home-path', layout: null }))
  const toolbar = page.getByRole('toolbar', { name: 'Note toolbar' })
  await expect(toolbar).toBeVisible({ timeout: 15_000 })
  await dismissToasts(page)
  const vault = toolbar.getByTestId('path').getByTestId('path-level:')

  // On Home already: the vault's name alone, where you are, not a control.
  await expect(home(page)).toBeVisible()
  await expect(vault).toHaveAttribute('aria-current', 'page')

  // From a note it is a door, and it opens Home as a tab beside the note.
  await openByQuickOpen(page, 'welcome')
  await expect(vault).not.toHaveAttribute('aria-current', 'page')
  await vault.click()
  await expect(home(page)).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(2)
  await expect(paneTabs(page, { selected: true })).toContainText('Home')
  await expect(vault).toHaveAttribute('aria-current', 'page')
  await expectAccessible(page, 'Home in the default layout')

  // Back on the note, the same door brings the same tab forward: never a second Home.
  await tabNamed(page, 'welcome').click()
  await expect(home(page)).toHaveCount(0)
  await vault.click()
  await expect(home(page)).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(2)

  // The command does the same from the palette; Browse the vault is still the browser's.
  await tabNamed(page, 'welcome').click()
  await runCommand(page, 'Home')
  await expect(home(page)).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(2)
  await runCommand(page, 'Browse the vault')
  await expect(browser(page)).toHaveAttribute('data-folder', '')
})

test('launch restores the tabs as they were: Home is not put in front of them', async ({ page }) => {
  await openApp(page, 'home-restore')
  await page.getByTestId(`file-item:${WELCOME}`).click()
  await expect(tabNamed(page, 'welcome')).toBeVisible()
  // The layout write is debounced; let it land before the reload.
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.getByTestId('file-tree')).toBeVisible({ timeout: 15_000 })
  await expect(tabNamed(page, 'welcome')).toBeVisible()
  await expect(paneTabs(page)).toHaveCount(1)
  await expect(home(page)).toHaveCount(0)
})
