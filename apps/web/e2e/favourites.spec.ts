/**
 * Favourites (navigation-shaping N3): the notes and folders a person chose,
 * at the top of the navigator. Memory vault contract, like chrome.spec.ts;
 * the list's own rules are unit-tested (`favourites.test.ts`,
 * `FavouritesList.test.ts`) — this is the wiring a person sees, with axe over
 * each state of the section.
 */
import { expect, test } from '@playwright/test'
import { expectAccessible, openApp, tabNamed } from './fixtures.js'

const NOTE = 'notes/welcome.md'

test('a note and a folder are added from the tree menu, listed, opened, kept across a reload and removed', async ({
  page,
}) => {
  await openApp(page, 'favourites-main')
  const section = page.getByTestId('favourites')
  const noteRow = page.getByTestId(`favourite:${NOTE}`)
  const folderRow = page.getByTestId('favourite:notes')

  // Quiet until there is one: no heading, no section.
  await expect(section).toHaveCount(0)

  // Add the note, then its folder, from the tree's menu.
  await page.getByTestId(`file-item:${NOTE}`).click({ button: 'right' })
  await page.getByTestId('tree-menu:favourite-add').click()
  await expect(section.getByRole('heading', { name: 'Favourites' })).toBeVisible()
  await expect(noteRow).toHaveText('welcome')
  await page.getByTestId('dir-item:notes').click({ button: 'right' })
  await page.getByTestId('tree-menu:favourite-add').click()
  await expect(folderRow).toHaveText('notes')
  await expect(section.getByRole('listitem')).toHaveCount(2)
  await expectAccessible(page, 'navigator with favourites')

  // The tree's menu now offers the way back out.
  await page.getByTestId(`file-item:${NOTE}`).click({ button: 'right' })
  await expect(page.getByTestId('tree-menu:favourite-remove')).toBeVisible()
  await expect(page.getByTestId('tree-menu:favourite-add')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tree-context-menu')).toHaveCount(0)

  // The list is this vault's, on this device: it survives a reload.
  await page.reload()
  await expect(page.getByTestId('file-tree')).toBeVisible({ timeout: 15_000 })
  await expect(section.getByRole('listitem')).toHaveCount(2)

  // A note's row opens it.
  await noteRow.click()
  await expect(tabNamed(page, 'welcome')).toBeVisible()
  await expect(noteRow).toHaveAttribute('aria-current', 'true')

  // A folder's row shows the folder in the tree: fold it, then ask.
  const dir = page.getByTestId('dir-item:notes')
  await dir.click()
  await expect(dir).toHaveAttribute('aria-expanded', 'false')
  await folderRow.click()
  await expect(dir).toHaveAttribute('aria-expanded', 'true')
  await expect(dir).toHaveAttribute('aria-selected', 'true')

  // A row's own menu reorders and removes.
  await folderRow.click({ button: 'right' })
  await expect(page.getByTestId('favourite-menu')).toBeVisible()
  await expectAccessible(page, 'a favourite’s menu')
  await page.getByTestId('favourite-menu:up').click()
  await expect(section.getByRole('listitem').first()).toHaveText('notes')
  await folderRow.click({ button: 'right' })
  await page.getByTestId('favourite-menu:remove').click()
  await expect(folderRow).toHaveCount(0)
  // The removed row had the focus: it goes to the row left, never to nowhere.
  await expect(noteRow).toBeFocused()

  // Escape gives the focus back to the row the menu was opened on.
  await page.keyboard.press('Shift+F10')
  await expect(page.getByTestId('favourite-menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('favourite-menu')).toHaveCount(0)
  await expect(noteRow).toBeFocused()

  // Delete on the last row: said in a toast, the section leaves, the tree takes the focus.
  await page.keyboard.press('Delete')
  await expect(section).toHaveCount(0)
  await expect(page.getByTestId('toast').filter({ hasText: 'Removed welcome from favourites' })).toBeVisible()
  await expect(dir).toBeFocused()
})

test('the open note’s tab menu adds it; a favourite that is not in the vault says so and can be removed', async ({
  page,
}) => {
  const room = 'favourites-missing'
  // A favourite left by an earlier session whose note is not in this vault
  // (a shared folder that has not arrived, a file deleted elsewhere).
  await page.addInitScript((key: string) => {
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify({ version: 1, value: [{ path: 'Reading/Gone.md', kind: 'note' }] }))
    }
  }, `editor:personal:${room}:favourites`)
  await openApp(page, room)

  const gone = page.getByTestId('favourite:Reading/Gone.md')
  await expect(gone).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByTestId('favourite-missing:Reading/Gone.md')).toBeVisible()

  // The tab's menu, for the note it holds.
  await page.getByTestId(`file-item:${NOTE}`).click()
  await tabNamed(page, 'welcome').click({ button: 'right' })
  await page.getByTestId('tab-menu:favourite').click()
  await expect(page.getByTestId(`favourite:${NOTE}`)).toBeVisible()
  await expectAccessible(page, 'favourites with a missing one')

  await page.getByTestId('favourite-remove:Reading/Gone.md').click()
  await expect(gone).toHaveCount(0)
  await expect(page.getByTestId(`favourite:${NOTE}`)).toBeVisible()
})
