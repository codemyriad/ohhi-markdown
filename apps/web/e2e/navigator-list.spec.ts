/**
 * The navigator, one folder at a time (`navigation-shaping` N8): the Files
 * header's switch between the tree and a list of one folder; a folder's row
 * lists it in place, a note's row opens it in the main pane; the list stays
 * where it was left (D10) and only the target button takes it to the open
 * note's folder; the device keeps the view and the folder across a reload.
 *
 * Boots the `dense` layout — the navigator as a column — over the seeded
 * memory vault: `notes/welcome.md`, `notes/ideas.md` and the binary
 * `notes/img.png`.
 */
import { expect, test, type Page } from '@playwright/test'
import { dismissToasts, expectAccessible, openApp, paneTabs, runCommand } from './fixtures.js'

const navigator = (page: Page) => page.getByTestId('navigator')
const list = (page: Page) => navigator(page).getByTestId('folder-list')
const tree = (page: Page) => navigator(page).getByTestId('file-tree')
const view = (page: Page, which: 'tree' | 'list') => navigator(page).getByTestId(`files-view:${which}`)

test('the switch, into a folder, a note in the main pane, the target button, and a reload keeps both', async ({ page }) => {
  await openApp(page, 'navlist-flow')

  // The tree is what a new device draws; the switch is a pair in its header.
  await expect(view(page, 'tree')).toHaveAttribute('aria-pressed', 'true')
  await expect(view(page, 'list')).toHaveAttribute('aria-pressed', 'false')
  await expect(navigator(page).getByRole('group', { name: 'Files view' }).getByRole('button')).toHaveCount(2)

  // One folder at a time: the top of the vault, its one folder with its note count.
  await view(page, 'list').click()
  await expect(list(page)).toHaveAttribute('data-folder', '')
  await expect(tree(page)).toHaveCount(0)
  await expect(view(page, 'list')).toHaveAttribute('aria-pressed', 'true')
  await expect(view(page, 'list')).toBeFocused()
  await expect(list(page).getByTestId('list-folder:notes')).toContainText('notes')
  await expect(list(page).getByTestId('list-count:notes')).toContainText('2 notes')
  await expect(list(page).getByTestId('folder-list-up')).toHaveCount(0)
  await expect(list(page).getByTestId('folder-list-path')).toHaveCount(0)
  await expectAccessible(page, 'the one-folder list, at the top of the vault')

  // Into the folder, in place: the keyboard lands on its name, the way back is above.
  await list(page).getByTestId('list-folder:notes').click()
  await expect(list(page)).toHaveAttribute('data-folder', 'notes')
  await expect(list(page).getByTestId('folder-list-title')).toHaveText('notes')
  await expect(list(page).getByTestId('folder-list-title')).toBeFocused()
  await expect(list(page).getByTestId('folder-list-rows').locator('> li')).toHaveCount(3)
  // (The row can also carry a pill's words for assistive tech: the name, not the whole text.)
  await expect(list(page).getByTestId('list-note:notes/welcome.md')).toContainText('welcome')
  // A binary as the tree shows one: listed, marked, not a button.
  await expect(list(page).getByTestId('list-file:notes/img.png')).toContainText('img.png')
  await expect(list(page).getByTestId('list-file:notes/img.png')).toContainText('not synced')
  await expect(list(page).getByTestId('folder-list-path').getByRole('button')).toHaveCount(1)
  // The header creates in the folder on show.
  await expect(list(page).getByRole('button', { name: 'New note in notes' })).toBeVisible()

  // A note opens in the main pane, and its row is the current one.
  await list(page).getByTestId('list-note:notes/welcome.md').click()
  await expect(paneTabs(page, { selected: true })).toContainText('welcome')
  await expect(list(page).getByTestId('list-note:notes/welcome.md')).toHaveAttribute('aria-current', 'true')
  await expect(list(page)).toHaveAttribute('data-folder', 'notes')

  // A row's menu is the tree's; its star is the folder browser's.
  await list(page).getByTestId('list-note:notes/ideas.md').click({ button: 'right' })
  await expect(page.getByTestId('tree-context-menu')).toBeVisible()
  await expect(page.getByTestId('tree-menu:rename')).toBeVisible()
  await expectAccessible(page, 'the one-folder list with a row menu')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tree-context-menu')).toHaveCount(0)
  await list(page).getByRole('button', { name: 'Add ideas to favourites' }).click()
  await expect(navigator(page).getByTestId('favourite:notes/ideas.md')).toBeVisible()
  await expect(list(page).getByRole('button', { name: 'Remove ideas from favourites' })).toHaveAttribute('aria-pressed', 'true')
  await expectAccessible(page, 'the one-folder list inside a folder, a note open, a favourite on')

  // The list stays where it is left: Up, and the open note does not pull it back.
  await list(page).getByTestId('folder-list-up').click()
  await expect(list(page)).toHaveAttribute('data-folder', '')
  await list(page).getByTestId('list-folder:notes').click()
  await list(page).getByTestId('folder-list-level:').click()
  await expect(list(page)).toHaveAttribute('data-folder', '')
  await expect(paneTabs(page, { selected: true })).toContainText('welcome')
  // Only the target button goes to the open note's folder.
  await list(page).getByRole('button', { name: "Show the open note's folder" }).click()
  await expect(list(page)).toHaveAttribute('data-folder', 'notes')

  // The device keeps the view and the folder.
  await page.waitForTimeout(600)
  await page.reload()
  await expect(list(page)).toHaveAttribute('data-folder', 'notes', { timeout: 15_000 })
  await dismissToasts(page)
  await expect(view(page, 'list')).toHaveAttribute('aria-pressed', 'true')
  await expect(tree(page)).toHaveCount(0)

  // And back: the tree, as it was.
  await view(page, 'tree').click()
  await expect(tree(page)).toBeVisible()
  await expect(list(page)).toHaveCount(0)
  await expect(tree(page).getByTestId('file-item:notes/welcome.md')).toBeVisible()
  await expect(tree(page).getByTestId('collapse-all')).toBeVisible()
})

test('the two commands: switch the view, and show the open note’s folder in the list', async ({ page }) => {
  await openApp(page, 'navlist-commands')
  await tree(page).getByTestId('file-item:notes/ideas.md').click()
  await expect(paneTabs(page, { selected: true })).toContainText('ideas')

  await runCommand(page, 'Switch Files between the tree and one folder at a time')
  await expect(list(page)).toHaveAttribute('data-folder', '')
  await runCommand(page, 'Switch Files between the tree and one folder at a time')
  await expect(tree(page)).toBeVisible()

  // From the tree it switches to the list, on the note's folder.
  // (No apostrophe in the query: the palette is asked for a plain run of the title.)
  await runCommand(page, 'folder in Files')
  await expect(list(page)).toHaveAttribute('data-folder', 'notes')
  await expect(list(page).getByTestId('list-note:notes/ideas.md')).toHaveAttribute('aria-current', 'true')
})
