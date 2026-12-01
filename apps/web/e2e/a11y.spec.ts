/**
 * Accessibility gate (chrome-shaping R1.4): axe over the shell's surfaces as a
 * person reaches them — the vault manager, the workspace with a note open,
 * the palette, a dialog, a menu, settings, and the sharing overlays (join a
 * share, link a device from either side, the join progress panel). Runs
 * against the memory vault contract like v2.spec.ts, so it needs no real
 * folder and no share.
 *
 * Not covered here: `add-link-dialog`. It only opens on a mount whose status
 * is `needs-token`, and nothing in the memory-vault contract can produce one
 * (it is written by the boot pass for a mount this device holds no key for).
 * Its ARIA is pinned by `AddLinkDialog.test.ts`, and it is the same
 * Dialog + Field + TextControl composition axe checks on `add-share-dialog`
 * below. Lift this when a spec can seed a mount without a live peer.
 *
 * A violation fails the run and prints the node and the rule, so the fix is
 * one grep away. Rules are not switched off to make the gate pass — if one
 * must be, it is listed here with the reason and the slice that lifts it.
 */
import { expect, test, type Page } from '@playwright/test'
import {
  MANAGER_URL,
  RELAY,
  appUrl,
  closeSettings,
  createBrowserVault,
  expectAccessible,
  newNote,
  openApp,
  openManager,
  openSettings,
  paneContent,
  runCommand,
  seedProvider,
  seedReadNote,
  selectLine,
  settingsView,
  tabNamed,
  test as withMockLlm,
  unfoldRuns,
} from './fixtures.js'
import { encodeDeviceLink, encodeShareLink } from '../src/lib/share-link.js'
import { BUILTIN_THEMES } from '../../../libs/ui/src/tokens.js'

test('the default layout (no columns) is accessible', async ({ page }) => {
  // Every other scan boots `dense` (fixtures.ts); this is the shell a new
  // install sees until Stage 2 gives it a toolbar of its own.
  await page.goto(appUrl({ room: 'a11y-default-layout', layout: null }))
  await expect(page.getByTestId('toggle-tree')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('navigator')).toHaveCount(0)
  // The unseeded room's relay-refusal toast is part of what a new install
  // sees, so it is scanned with the shell rather than closed first.
  await expect(page.getByTestId('toast').first()).toBeVisible()
  // The toolbar's folder path (navigation-shaping N4) is a landmark of its own: labelled, and the only one of its name.
  await expect(page.getByRole('navigation', { name: 'Folders of this note' })).toHaveCount(1)
  await expectAccessible(page, 'default layout')
})

test('the vault manager is accessible', async ({ page }) => {
  await page.goto(MANAGER_URL)
  // The welcome (first-run A1), with the browser door asking for its name.
  await expect(page.getByTestId('open-folder').or(page.getByTestId('start-browser-vault'))).toBeVisible()
  await expectAccessible(page, 'vault manager (welcome)')
  await page.getByTestId('start-browser-vault').click()
  await expect(page.getByTestId('new-vault-name')).toBeVisible()
  await expectAccessible(page, 'vault manager (welcome, naming a browser vault)')

  // The Import door (first-run F1), from the welcome's foot.
  await page.getByTestId('open-import').click()
  await expect(page.getByTestId('import-dialog')).toBeVisible()
  await expectAccessible(page, 'import dialog')
  await page.getByTestId('import-close').click()
  await expect(page.getByTestId('import-dialog')).toHaveCount(0)

  // The list with a vault in it (first-run B1).
  await createBrowserVault(page, 'A11y')
  await openManager(page)
  await expect(page.locator('[data-testid^="open-vault:"]')).toHaveCount(1)
  await expectAccessible(page, 'vault manager (list)')

  // The Add menu, and the dialog its browser entry opens.
  await page.getByTestId('manager-add').click()
  await expect(page.getByTestId('manager-add-menu')).toBeVisible()
  await expectAccessible(page, 'vault manager add menu')
  await page.getByTestId('add-browser-vault').click()
  await expect(page.getByTestId('new-vault-dialog')).toBeVisible()
  await expectAccessible(page, 'new browser vault dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('new-vault-dialog')).toHaveCount(0)

  // The row's menu, its Rename dialog, and the inline confirm it arms.
  await page.locator('[data-testid^="vault-more:"]').click()
  await page.locator('[data-testid^="rename-vault:"]').click()
  await expect(page.getByTestId('rename-vault-dialog')).toBeVisible()
  await expectAccessible(page, 'rename vault dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('rename-vault-dialog')).toHaveCount(0)
  await page.locator('[data-testid^="vault-more:"]').click()
  await expect(page.locator('[data-testid^="vault-menu:"]')).toBeVisible()
  await expectAccessible(page, 'vault row menu')
  await page.locator('[data-testid^="remove-vault:"]').click()
  await expect(page.locator('[data-testid^="remove-note:"]')).toBeVisible()
  await expectAccessible(page, 'vault remove confirm')
})

test('the workspace with a note open is accessible', async ({ page }) => {
  await openApp(page, 'a11y-workspace')
  await page.getByTestId('file-item:notes/welcome.md').click()
  await expect(page.locator('[data-testid="editor-pane"] .cm-content')).toBeVisible()
  await expectAccessible(page, 'workspace')

  // The pane tree (tab-groups W1): two panes, two tab strips, two status
  // bars, a separator between them — and a second tab, so the strip is
  // scanned with a roving tab stop rather than a single tab.
  await page.getByTestId('file-item:notes/ideas.md').click()
  await page.keyboard.press('ControlOrMeta+\\')
  await expect(page.locator('[data-pane-id]')).toHaveCount(2)
  await expectAccessible(page, 'pane tree')

  // The mode bar, docked while a mode is live.
  await page.keyboard.press('ControlOrMeta+p')
  await expect(page.getByTestId('mode-cue')).toBeVisible()
  await expectAccessible(page, 'pane mode cue')
  // `?`: every key of the mode, in the corner (E6).
  await page.keyboard.press('?')
  await expect(page.getByTestId('mode-cue-all')).toBeVisible()
  await expectAccessible(page, 'pane mode cue, every key')
  await page.keyboard.press('Escape')

  // A tab's context menu — the keyboard equivalent of every drag gesture —
  // now carrying W2's group rows.
  await page.locator('[data-slot-kind="tab"]').first().click({ button: 'right' })
  await expect(page.getByTestId('tab-menu')).toBeVisible()
  await expectAccessible(page, 'tab context menu')
  await page.keyboard.press('Escape')

  // The drawer (quiet-shell F13): the bell's popover, empty or not.
  await page.getByTestId('drawer-bell').click()
  await expect(page.getByTestId('drawer')).toBeVisible()
  await expectAccessible(page, 'notification drawer')
  // The Log view (F12): level chips, the scope picker, time chips, the rows.
  await page.getByTestId('drawer-open-log').click()
  await expect(page.getByTestId('log-view')).toBeVisible()
  await expectAccessible(page, 'log view')

  // The inspector tab (devtools-shaping D): a table, two filters, a scope nav.
  await openSettings(page, 'developer')
  await page.getByTestId('settings-devtools').check()
  await closeSettings(page)
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Open inspector')
  await page.getByTestId('command-palette-row').first().click()
  await expect(page.getByTestId('inspector-row:notes/welcome.md')).toBeVisible()
  await expectAccessible(page, 'inspector')
})

/**
 * The navigator's favourites (navigation-shaping N3). The section is drawn
 * only while the list holds something, so no other scan reaches it: this one
 * puts a note and a folder in it, opens a row's menu (the dropdown on an
 * anchor at the pointer), and scans a row whose target is not in the vault —
 * dimmed, inert, with its own remove button.
 */
test('the navigator with favourites, a row menu and a missing favourite is accessible', async ({ page }) => {
  const room = 'a11y-favourites'
  await page.addInitScript((key: string) => {
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify({ version: 1, value: [{ path: 'Reading/Gone.md', kind: 'note' }] }))
    }
  }, `editor:personal:${room}:favourites`)
  await openApp(page, room)
  await expect(page.getByTestId('favourite-missing:Reading/Gone.md')).toBeVisible()

  await page.getByTestId('file-item:notes/welcome.md').click({ button: 'right' })
  await expectAccessible(page, 'tree menu with the favourites item')
  await page.getByTestId('tree-menu:favourite-add').click()
  await page.getByTestId('dir-item:notes').click({ button: 'right' })
  await page.getByTestId('tree-menu:favourite-add').click()
  await page.getByTestId('file-item:notes/welcome.md').click()
  await expect(page.getByTestId('favourite:notes/welcome.md')).toHaveAttribute('aria-current', 'true')
  await expectAccessible(page, 'navigator with favourites')

  await page.getByTestId('favourite:notes').click({ button: 'right' })
  await expect(page.getByTestId('favourite-menu')).toBeVisible()
  await expectAccessible(page, 'a favourite’s menu')
})

/**
 * The navigator's one-folder list (navigation-shaping N8): the second view of
 * Files, which no other scan switches to — at the top of the vault, inside a
 * folder with its path line and a current note, and with a row's menu open.
 */
test('the navigator’s one-folder list is accessible', async ({ page }) => {
  await openApp(page, 'a11y-folder-list')
  await page.getByTestId('file-item:notes/welcome.md').click()
  await page.getByTestId('files-view:list').click()
  await expect(page.getByTestId('folder-list')).toHaveAttribute('data-folder', '')
  await expectAccessible(page, 'the one-folder list, top of the vault')

  await page.getByTestId('list-folder:notes').click()
  await expect(page.getByTestId('folder-list-path')).toBeVisible()
  await expect(page.getByTestId('list-note:notes/welcome.md')).toHaveAttribute('aria-current', 'true')
  await expectAccessible(page, 'the one-folder list, inside a folder')

  await page.getByTestId('list-file:notes/img.png').click({ button: 'right' })
  await expect(page.getByTestId('tree-context-menu')).toBeVisible()
  await expectAccessible(page, 'the one-folder list, a row menu')
})

test('the tab-group chrome is accessible', async ({ page }) => {
  await openApp(page, 'a11y-groups')
  await page.getByTestId('file-item:notes/welcome.md').click()
  await page.getByTestId('file-item:notes/ideas.md').click()

  // The manage popover: a text field, a radiogroup of eight swatches and the
  // verb list, in an anchored, NON-modal `role="dialog"` (P1.3) — so the page
  // behind it is scanned at the same time, trigger anchor included.
  await page.locator('[data-slot-kind="tab"]').first().click({ button: 'right' })
  await page.getByTestId('tab-menu:new-group').click()
  await expect(page.getByTestId('group-manage')).toBeVisible()
  await page.getByTestId('group-name').fill('Research')
  await expectAccessible(page, 'manage group popover')
  await page.keyboard.press('Escape')

  // The strip with a chip in it. A `tablist` may own nothing but tabs, so the
  // chip is a sibling of its group's tablist — this is the scan that says so.
  await expect(page.locator('[data-testid^="group-chip:"]')).toHaveCount(1)
  await expectAccessible(page, 'strip with a group chip')

  // A folded chip carries a count, which has to read as more than a number.
  await page.locator('[data-testid^="group-chip:"]').click()
  await expectAccessible(page, 'folded group chip')
  await page.locator('[data-testid^="group-chip:"]').click()

  // The strip-end list, with an open group ticked and the two make-a-group rows.
  await page.locator('[data-testid^="tab-more:"]').first().click()
  await expect(page.getByTestId('groups-menu:show-all')).toBeVisible()
  await expectAccessible(page, 'strip groups menu')

  // …and the dialog behind Show all.
  await page.getByTestId('groups-menu:show-all').click()
  await expect(page.getByTestId('groups-all')).toBeVisible()
  await expectAccessible(page, 'show all groups')
  await page.keyboard.press('Escape')

  // The *Add tab to group* picker (`group.add-tab`): a menu under the focused
  // tab, shown only when the pane holds more than one group to choose from —
  // so a second group, and a third note to place.
  await tabNamed(page, 'ideas').click({ button: 'right' })
  await page.getByTestId('tab-menu:new-group').click()
  await page.getByTestId('group-name').fill('Drafts')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('group-manage')).toHaveCount(0)
  await newNote(page, 1)
  await page.getByTestId('file-item:untitled-1.md').click()
  await expect(tabNamed(page, 'untitled-1').getByRole('tab')).toHaveAttribute('aria-selected', 'true')
  const shapes = page.locator('[data-testid^="group-shape:"]')
  await expect(shapes).toHaveCount(2)
  // Opened from a grouped tab, the note joined that tab's group; take it out,
  // so that it is loose with two groups to choose between.
  await expect(shapes.nth(1).locator('[data-slot-kind="tab"]')).toHaveText([/ideas/, /untitled-1/])
  await tabNamed(page, 'untitled-1').click({ button: 'right' })
  await page.getByTestId('tab-menu:group-remove').click()
  await expect(shapes.locator('[data-slot-kind="tab"]', { hasText: 'untitled-1' })).toHaveCount(0)

  await runCommand(page, 'Add tab to a group')
  const picker = page.getByTestId('group-add-menu')
  await expect(picker).toBeVisible()
  await expect(picker.getByRole('menuitem')).toHaveText(['Research', 'Drafts'])
  await expectAccessible(page, 'add tab to group menu')
  // Reached from the palette, whose own focus return must not take the
  // keyboard out of the menu: the arrows and Enter still pick a row.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(picker).toHaveCount(0)
  // It joined the second group, and the keyboard is on the tab that moved —
  // not on <body>, where the menu's unmounted anchor would have left it.
  await expect(shapes.nth(1).locator('[data-slot-kind="tab"]')).toHaveText([/ideas/, /untitled-1/])
  await expect(tabNamed(page, 'untitled-1').getByRole('tab')).toBeFocused()
  await expectAccessible(page, 'strip with two groups')

  // The popover again with somewhere to send the group: its *Move to pane*
  // section (the keyboard equivalent of a chip drag, R8) only exists when
  // there is a second pane.
  await page.keyboard.press('ControlOrMeta+\\')
  await expect(page.locator('[data-pane-id]')).toHaveCount(2)
  await page.locator('[data-testid^="group-chip:"]').first().click({ button: 'right' })
  await expect(page.getByTestId('group-manage')).toBeVisible()
  await expect(page.locator('[data-testid^="group-move:"]')).toHaveCount(1)
  await expectAccessible(page, 'manage group popover with a second pane')
  await page.keyboard.press('Escape')
})

/**
 * Two groups, both folded (R1 finding C2). This is the strip that used to
 * render two chips and zero tabs: no `role="tablist"` at all, nothing with
 * `tabindex="0"` for the roving focus (R8), and a `tabpanel` labelled by a
 * tab that was not in the document (`aria-valid-attr-value`). The invariant
 * is that the active tab is always on screen, so folding the last visible run
 * opens an empty tab — and the scan is what says the markup follows.
 */
test('a strip of nothing but folded groups is accessible', async ({ page }) => {
  await openApp(page, 'a11y-folds')
  await page.getByTestId('file-item:notes/welcome.md').click()
  await page.getByTestId('file-item:notes/ideas.md').click()

  // One group per note, so folding both leaves the strip with only chips on it.
  // By NAME, not by position: grouping a tab moves it, and `.last()` twice
  // would make the same tab two groups and empty the first one.
  for (const [note, name] of [
    ['welcome', 'Welcome'],
    ['ideas', 'Ideas'],
  ]) {
    await tabNamed(page, note).click({ button: 'right' })
    await page.getByTestId('tab-menu:new-group').click()
    await expect(page.getByTestId('group-manage')).toBeVisible()
    await page.getByTestId('group-name').fill(name)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('group-manage')).toHaveCount(0)
  }
  await expect(page.locator('[data-testid^="group-chip:"]')).toHaveCount(2)

  const chips = page.locator('[data-testid^="group-chip:"]')
  await chips.nth(1).click()
  await chips.nth(0).click()
  await expect(page.locator('[data-folded="true"]')).toHaveCount(2)

  // Whatever the folds did, the strip still has a tablist with a tab stop in
  // it, and the panel's label still points at something real. (The editor
  // area's: the rail's own tab row has its own selected tab.)
  const area = page.getByTestId('editor-area')
  await expect(area.getByRole('tablist').first()).toBeVisible()
  await expect(area.getByRole('tab', { selected: true })).toHaveCount(1)
  await expectAccessible(page, 'strip of folded groups')
})

/**
 * The History rail section (W3, Minor 10). It is the one rail surface with a
 * LIST of controls in it — a Restore per version — and it only has anything to
 * scan once the journal holds a version, so the edit below is the setup, not
 * the subject.
 */
test('the History rail section and its restore confirm are accessible', async ({ page }) => {
  await openApp(page, 'a11y-history')
  // The rail opens on Links; its History tab puts the panel's tab row under axe.
  await page.getByTestId('rail-tab:history').click()
  await expectAccessible(page, 'expanded rail')
  await page.getByTestId('file-item:notes/welcome.md').click()
  const editor = page.locator('[data-testid="editor-pane"] .cm-content')
  await expect(editor).toContainText('Welcome to Editor')

  // Nothing written yet: the empty state is a surface too, and it is the one
  // a person meets first.
  await expect(page.getByTestId('history-empty')).toBeVisible()
  await expectAccessible(page, 'history (empty)')

  // One edit, one flush, one version — and a list with a row in it.
  await editor.click()
  await page.keyboard.press('ControlOrMeta+Home')
  await page.keyboard.type('AXECHECK\n')
  const rows = page.getByTestId('history-section').getByRole('listitem')
  await expect(rows.first()).toBeVisible({ timeout: 15_000 })
  await expectAccessible(page, 'history (listed)')

  // The confirm, which is where the consequence is explained.
  await rows.first().getByRole('button').click()
  await expect(page.getByTestId('history-confirm')).toBeVisible()
  await expectAccessible(page, 'history restore confirm')
  await page.keyboard.press('Escape')
})

/**
 * The Read surfaces (X1–X4). The Live surface is the one place in the app
 * where controls are rendered by CodeMirror rather than by Svelte — a
 * checkbox per task, a chip per tag, a placeholder per missing embed — so it
 * is the one place the primitives cannot carry the ARIA for us. Reading is
 * scanned too: `contenteditable=false` changes what a screen reader is
 * offered, and the mode menu is a `menuitemradio` group, which is only honest
 * if what is in force is announced rather than merely coloured.
 */
test('the Live surface, a Reading tab and the mode menu are accessible', async ({ page }) => {
  await seedReadNote(page, 'a11y-read')
  await expect(page.locator('input.cm-task')).toHaveCount(2)
  await expectAccessible(page, 'live preview')

  // The status bar's mode menu, open, with one row checked.
  await page.getByTestId('mode-menu').click()
  await expect(page.getByTestId('mode-menu-list')).toBeVisible()
  await expectAccessible(page, 'view mode menu')
  await page.keyboard.press('Escape')

  // Reading: same document, no editable surface, and a tab that says so.
  await page.keyboard.press('ControlOrMeta+e')
  await expect(page.locator('[data-testid="editor-pane"] .cm-content[contenteditable="true"]')).toHaveCount(0)
  await expectAccessible(page, 'reading view')
})

/**
 * Every built-in theme (themes review, 2026-10-15): the scans above run on
 * the default, so a theme whose chrome or Live surface misses a contrast
 * floor would pass them all. Each theme is scanned on the Live surface (the
 * read fixture: headings, links, tags, code, a fence, tasks) and on
 * Settings › Appearance, where its own picker row is the pressed one.
 *
 * Every built-in, with no exemption: the Nord port, whose findings stood here
 * by name, is no longer built in (Fork 4-A) — it is an example theme a vault
 * holds, and docs/theming.md lists what it misses.
 */
test('every built-in theme is accessible', async ({ page }) => {
  test.setTimeout(180_000)
  await seedReadNote(page, 'a11y-themes')
  await expect(page.locator('input.cm-task')).toHaveCount(2)
  for (const theme of BUILTIN_THEMES) {
    await openSettings(page, 'appearance')
    await settingsView(page).getByTestId(`theme-${theme}`).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expectAccessible(page, `Settings › Appearance in ${theme}`)
    await closeSettings(page)
    await expectAccessible(page, `live preview in ${theme}`)
  }
})

test('the palette, a dialog, a menu and settings are accessible', async ({ page }) => {
  await openApp(page, 'a11y-overlays')

  await page.keyboard.press('ControlOrMeta+o')
  await expect(page.getByTestId('quick-open-input')).toBeVisible()
  await expectAccessible(page, 'quick-open')
  await page.keyboard.press('Escape')

  await page.getByTestId('file-item:notes/ideas.md').click({ button: 'right' })
  await expect(page.getByTestId('tree-context-menu')).toBeVisible()
  await expectAccessible(page, 'tree context menu')
  await page.getByTestId('tree-menu:rename').click()
  await expect(page.getByTestId('tree-op-dialog')).toBeVisible()
  await expectAccessible(page, 'rename dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tree-op-dialog')).toHaveCount(0)

  await page.getByTestId('vault-switcher').click()
  await expect(page.getByTestId('vault-menu')).toBeVisible()
  await expectAccessible(page, 'vault menu')
  await page.keyboard.press('Escape')

  // The vault picker (`vault.switch`, navigation-shaping N7): the palette in
  // its `vaults` mode, with *Manage vaults…* as its last row.
  // Run by its id, not by where its title ranks in the palette; and scanned
  // with whatever rows this session's registry gives it — only the last row
  // is certain.
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('vault')
  await page.locator('[data-testid="command-palette-row"][data-row-id="vault.switch"]').click()
  await expect(page.getByTestId('vault-picker-input')).toBeVisible()
  await expect(page.getByTestId('vault-picker-row').last()).toHaveAttribute('data-row-id', ':manage')
  await expectAccessible(page, 'vault picker')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('vault-picker-input')).toHaveCount(0)

  // Settings is a view tab (settings-shaping ST1). Only the open section is
  // in the DOM, so every section is opened to be scanned — Keys above all
  // (a chip, a remove and an add for every command).
  await page.getByTestId('open-settings').click()
  await expect(settingsView(page)).toBeVisible()
  await expectAccessible(page, 'settings view')
  for (const section of ['editor', 'layout', 'appearance', 'keys', 'sync', 'customise', 'ai', 'developer', 'about']) {
    await settingsView(page).getByTestId(`settings-tab:${section}`).click()
    await expect(page.getByTestId(`settings-section:${section}`)).toBeVisible()
    await expectAccessible(page, `settings ${section}`)
  }
  await closeSettings(page)

  // Unpinned, the column is gone: the floating strip is the dock (a pinned
  // column has no collapse — Chris, 2026-10-06). The strip is drawn over a
  // note only (devtools-shaping D7), so one is open.
  await page.getByTestId('file-item:notes/welcome.md').click()
  await page.getByTestId('rail-unpin').click()
  await expect(page.getByTestId('right-rail')).toHaveCount(0)
  await expect(page.getByTestId('dock')).toBeVisible()
  await expectAccessible(page, 'collapsed rail')
})

/**
 * Settings' nav at both widths (QA round 1): the labelled tree in a wide
 * pane, and below 32rem the icon rail (N3) — every tab named (its
 * `aria-label`), its tooltip on keyboard focus, every section scanned with
 * the rail beside it.
 */
test('settings: the wide tree and the narrow icon rail are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(appUrl({ room: 'a11y-settings-rail', layout: null }))
  await expect(page.getByTestId('editor-area')).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('ControlOrMeta+,')
  await expect(settingsView(page)).toBeVisible()
  const rail = settingsView(page).getByRole('tablist', { name: 'Settings sections' })
  expect(await rail.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(48)
  await expect(rail.getByRole('tab')).toHaveCount(9)
  for (const tab of await rail.getByRole('tab').all()) expect(await tab.getAttribute('aria-label')).toBeTruthy()
  await rail.getByRole('tab', { name: 'Customise', exact: true }).focus()
  await expect(page.getByRole('tooltip')).toHaveText('Customise')
  await expectAccessible(page, 'settings rail, a tooltip on focus')
  for (const section of ['customise', 'editor', 'layout', 'appearance', 'keys', 'sync', 'ai', 'developer', 'about']) {
    await settingsView(page).getByTestId(`settings-tab:${section}`).click()
    await expect(page.getByTestId(`settings-section:${section}`)).toBeVisible()
    await expectAccessible(page, `settings ${section} beside the rail`)
  }

  // Wide: the tree, labels drawn, no tooltip.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect.poll(() => rail.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(150)
  await expectAccessible(page, 'settings tree (wide)')
})

/**
 * The sharing overlays (device-link N1–N3). Each is a place a person is asked
 * to paste a credential or is made to wait, which is exactly where an
 * unlabelled field or an unannounced error costs the most.
 */
test('the join-a-share dialog is accessible', async ({ page }) => {
  await openApp(page, 'a11y-add-share')

  // The command palette reaches it from anywhere (chrome U3).
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('shared folder')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('add-share-dialog')).toBeVisible()
  await expectAccessible(page, 'add a shared folder')

  // A valid link pasted: the dialog says what it is and probes the relay.
  await page.getByTestId('add-share-link').fill(encodeShareLink({ relay: RELAY, room: 'join-page', token: 'join-token', label: 'team/notes', from: 'Sam' }))
  await expect(page.getByTestId('add-share-about')).toBeVisible()
  await expect(page.getByTestId('add-share-probe')).not.toHaveAttribute('data-check', 'pending', { timeout: 10_000 })
  await expectAccessible(page, 'add a shared folder (valid link)')

  // …and with both fields refused, so the error wiring is in the DOM too.
  await page.getByTestId('add-share-link').fill('not a link')
  await page.getByTestId('add-share-join').click()
  await expect(page.getByTestId('field-errors:link')).toBeVisible()
  await expectAccessible(page, 'add a shared folder (refused)')
})

/**
 * The join page (first-run C2): a full-screen surface, not a dialog, reached
 * from a `/join#editor1:…` link in a browser — scanned with the relay line
 * answered, after a copy, and in its error state.
 */
test('the join page is accessible', async ({ page }) => {
  const payload = encodeShareLink({ relay: RELAY, room: 'a11y-join', token: 'nope', label: 'team/notes', from: 'Sam' })
  await page.goto(`/join#${payload}`)
  await expect(page.getByTestId('join-relay')).not.toHaveAttribute('data-check', 'pending', { timeout: 10_000 })
  await expectAccessible(page, 'join page')

  await page.getByTestId('join-copy').click()
  await expect(page.getByTestId('join-copied').or(page.getByTestId('join-copy-failed'))).toBeVisible()
  await expectAccessible(page, 'join page (copied)')

  // about:blank first: /join#a → /join#b alone is a fragment change, not a load.
  await page.goto('about:blank')
  await page.goto('/join#editor1:damaged')
  await expect(page.getByTestId('join-error')).toBeVisible()
  await expectAccessible(page, 'join page (damaged link)')

  // A device link: the page says what it is and routes it to *Link this device*.
  await page.goto('about:blank')
  await page.goto(`/join#${encodeDeviceLink({ relay: RELAY, room: 'a11y-join-device', token: 'nope', label: 'Work', from: 'Sam' })}`)
  await expect(page.getByTestId('join-device-body')).toBeVisible()
  await expect(page.getByTestId('join-relay')).not.toHaveAttribute('data-check', 'pending', { timeout: 10_000 })
  await expectAccessible(page, 'join page (device link)')

  // The browser has vaults (join-share-brief P1): the card is a choice with a
  // picker, the folder and the name — scanned with "inside" and with "own".
  await page.goto('about:blank')
  await page.goto(MANAGER_URL)
  await createBrowserVault(page, 'Mine')
  await openManager(page)
  await createBrowserVault(page, 'Other')
  await page.goto(`/join#${payload}`)
  await expect(page.getByTestId('join-vault-picker')).toBeVisible()
  await expect(page.getByTestId('join-relay')).not.toHaveAttribute('data-check', 'pending', { timeout: 10_000 })
  await expectAccessible(page, 'join page (inside a vault)')
  await page.getByTestId('join-where-own').check()
  await expectAccessible(page, 'join page (own vault, with vaults)')
})

/**
 * The share sheet's first run (sharing E4): with no team's secret yet, the
 * relay is met inline — two more fields and a refusal, in a dialog that also
 * carries the honesty paragraph — and then the share done block, after a real
 * first share (the e2e relay runs with `e2e-operator-secret`).
 */
test('the share sheet, first run, is accessible', async ({ page }) => {
  await openApp(page, 'a11y-share-sheet')
  await page.getByTestId('file-item:notes/welcome.md').click()

  // The palette opens it on the open note's folder.
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('share this folder')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('folder-share-dialog')).toBeVisible()
  await expect(page.getByTestId('share-where')).toBeVisible()
  await expect(page.getByTestId('share-honesty')).toContainText('Links, not people')
  await expectAccessible(page, 'share sheet (first run)')

  // First-run D1/D2: this build knows no relay, so the card says none and the
  // address field is open; typed, the card probes it. A wrong team's secret is
  // checked and refused, and Share stays disabled, with the reason, until a
  // secret works.
  await expect(page.getByTestId('relay-card')).toHaveAttribute('data-state', 'none')
  await page.getByTestId('share-relay').fill(RELAY)
  await expect(page.getByTestId('relay-card')).toHaveAttribute('data-state', 'reachable', { timeout: 10_000 })
  await page.getByTestId('share-secret').fill('not-the-secret')
  await expect(page.getByTestId('share-secret-check')).toContainText('doesn’t match this relay', { timeout: 10_000 })
  await expect(page.getByTestId('confirm-share-folder')).toBeDisabled()
  await expect(page.getByTestId('share-waits')).toBeVisible()
  await page.getByText('Where do I get this?').click()
  await expect(page.getByTestId('share-secret-where-body')).toBeVisible()
  await expectAccessible(page, 'share sheet (secret checked)')

  // The right secret works; Share enables and makes the first link.
  await page.getByTestId('share-secret').fill('e2e-operator-secret')
  await expect(page.getByTestId('share-secret-check')).toContainText('works', { timeout: 10_000 })
  await expect(page.getByTestId('confirm-share-folder')).toBeEnabled()
  await expect(page.getByTestId('share-waits')).toHaveCount(0)
  await page.getByTestId('confirm-share-folder').click()
  await expect(page.getByTestId('share-done')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('share-done-link')).toBeVisible()
  await expect(page.getByTestId('share-done-copy-message')).toBeVisible()
  await expectAccessible(page, 'share sheet (shared)')
})

test('the owner device-link dialog is accessible', async ({ page }) => {
  await openApp(page, 'a11y-device-link')
  await openSettings(page, 'sync')
  // Settings › Sync alone, its relay card drawn, before any dialog on top.
  await expect(page.getByTestId('settings-relay-card').getByTestId('relay-card')).toBeVisible()
  await expectAccessible(page, 'settings sync')
  // The mint button only exists once the team's secret is set.
  await page.getByTestId('settings-secret').fill('e2e-operator-secret')
  await page.getByTestId('settings-link-device').click()
  await expect(page.getByTestId('device-link-dialog')).toBeVisible()
  await expectAccessible(page, 'device link dialog')
})

/**
 * The browser-storage note and its Settings section, in a browser that refuses
 * persistence — the state with the most on screen (note, refusal, retry,
 * reminder).
 */
test('the browser-storage note and its Settings section are accessible', async ({ page }) => {
  await page.addInitScript(() => {
    const refuse = async (): Promise<boolean> => false
    Object.defineProperty(navigator.storage, 'persisted', { value: refuse })
    Object.defineProperty(navigator.storage, 'persist', { value: refuse })
  })
  await page.goto('/')
  await expect(page.getByTestId('storage-note')).toBeVisible()
  await expectAccessible(page, 'storage note')

  await page.getByTestId('storage-keep').click()
  await expect(page.getByTestId('storage-note-outcome')).toContainText('The browser said no')
  await expectAccessible(page, 'storage note (refused)')

  // Settings as the manager's page (settings-shaping ST1): every section,
  // the ones needing a vault saying so; storage sits in Sync & devices.
  await page.getByTestId('manager-settings').click()
  await expect(page.getByTestId('settings-page')).toBeVisible()
  await expectAccessible(page, 'settings page (no vault)')
  await page.getByTestId('settings-tab:sync').click()
  await expect(page.getByTestId('settings-storage-status')).toContainText('Not guaranteed')
  await expectAccessible(page, 'settings: storage in this browser')
  for (const section of ['editor', 'layout', 'appearance', 'keys', 'customise', 'ai', 'developer', 'about']) {
    await page.getByTestId(`settings-tab:${section}`).click()
    await expect(page.getByTestId(`settings-section:${section}`)).toBeVisible()
    await expectAccessible(page, `settings page ${section}`)
  }
  await expect(page.getByTestId('settings-needs-vault:keys')).toHaveCount(0)
  await page.getByTestId('settings-tab:keys').click()
  await expect(page.getByTestId('settings-needs-vault:keys')).toBeVisible()
})

test('the link-this-device dialog and the join progress panel are accessible', async ({ page }) => {
  // The manager with no vault open — where a NEW device starts.
  await page.goto('/')
  await page.getByTestId('open-link-device').click()
  await expect(page.getByTestId('link-device-dialog')).toBeVisible()
  await expectAccessible(page, 'link this device')

  // A device link for a room the relay does not know: the progress panel
  // comes up and settles into its failure state, which is the state with the
  // most to announce (an alert, a retry) — and it needs no live pull.
  await page
    .getByTestId('link-device-input')
    .fill(encodeDeviceLink({ relay: RELAY, room: 'a11y-unknown-room', token: 'nope' }))
  await page.getByTestId('link-device-submit').click()
  await expect(page.getByTestId('join-progress')).toBeVisible()
  await expectAccessible(page, 'join progress')
  await expect(page.getByTestId('join-error')).toBeVisible({ timeout: 20_000 })
  await expectAccessible(page, 'join progress (failed)')
})

test('the Help menu and the Report a problem dialog are accessible', async ({ page }) => {
  // First-run E1/E3: the default layout's toolbar ends with Help.
  await page.goto(appUrl({ room: 'a11y-help', layout: null }))
  await expect(page.getByTestId('help-menu')).toBeVisible({ timeout: 15_000 })
  await page.getByTestId('help-menu').click()
  await expect(page.getByTestId('help-menu-list')).toBeVisible()
  await expect(page.getByTestId('help-version')).toContainText('Version')
  await expectAccessible(page, 'help menu')

  await page.getByTestId('help:report').click()
  await expect(page.getByTestId('report-dialog')).toBeVisible()
  await expect(page.getByTestId('report-never')).toHaveText('Note contents are never included.')
  await page.getByTestId('report-what').fill('The pill stayed yellow')
  await expectAccessible(page, 'report a problem')
  await page.getByTestId('report-cancel').click()
  await expect(page.getByTestId('report-dialog')).toHaveCount(0)
})

/**
 * The writing harness's surfaces: Settings
 * › AI with both sub-tabs, a Session view with a message and a tool card in
 * it, and an open comment bubble with *Send to agent* — a provider exists
 * (the mock LLM), so every AI-gated control is on screen.
 */
withMockLlm('the writing harness — Settings › AI, a session, the comment bubble — is accessible', async ({ page, mockLlm }) => {
  const mock = await mockLlm([
    { toolCall: { name: 'ohhi_search', args: { query: 'relay', limit: 5 } } },
    { text: 'The **welcome** note says edits sync through the relay.' },
  ])
  await seedProvider(page, `${mock.url}/v1`)
  await openApp(page, 'a11y-harness')

  // Settings › AI is one page (QA round 1): providers, skills and the outside agents, no sub-tabs.
  await openSettings(page, 'ai')
  await expect(page.getByTestId('ai-providers')).toBeVisible()
  await expect(page.getByTestId('ai-skills')).toBeVisible()
  await expect(page.getByTestId('settings-agents')).toBeVisible()
  await expectAccessible(page, 'settings › AI, one page')
  // Its two popovers: the local servers, and what an agent can do.
  await page.getByTestId('ai-providers-local-help').click()
  await expect(page.getByTestId('ai-providers-local-popover')).toBeVisible()
  await expectAccessible(page, 'settings › AI › local servers')
  await page.keyboard.press('Escape')
  await page.getByTestId('agents-can-do-open').click()
  await expect(page.getByTestId('agents-can-do')).toBeVisible()
  await expectAccessible(page, 'settings › AI › what an agent can do')
  await page.keyboard.press('Escape')
  // A browser vault: no agent reaches it, and the group says so (the routes are scanned on the manager's page).
  await expect(page.getByTestId('agents-unreachable')).toBeVisible()
  await closeSettings(page)

  await page.getByTestId('file-item:notes/welcome.md').click()
  await selectLine(page, 'CRDT and syncs through the relay')
  await page.keyboard.press('ControlOrMeta+Shift+m')
  await expect(page.getByTestId('comment-send-agent')).toBeVisible()
  await expectAccessible(page, 'comment bubble')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('comment-bubble')).toHaveCount(0)

  await paneContent(page).click()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Open AI session')
  await expect(page.locator('[data-testid="command-palette-row"][data-row-id="app.session"]')).toBeVisible()
  await page.keyboard.press('Enter')
  const input = page.getByTestId('session-composer-input')
  await input.click()
  await page.keyboard.type('Where does sync happen?')
  await page.getByTestId('session-send').click()
  await expect(page.getByTestId('session-run-status')).toHaveAttribute('data-status', 'successful', { timeout: 15_000 })
  await expect(page.getByTestId('tool-card')).toHaveAttribute('data-state', 'output-available')
  await expectAccessible(page, 'session view with a message')
  await unfoldRuns(page)
  await expectAccessible(page, 'session view with its run unfolded')
})

/**
 * The rest of the writing harness's surfaces, each scanned where a person
 * meets it: the skill import dialog, the `ai.run-skill` picker, the dock's
 * Comments tab, the session menu, the composer's open `@` listbox, a note
 * with a pending suggestion in it, and the `last-agent-write` readout once
 * that suggestion is accepted.
 */
withMockLlm('the writing harness — dialogs, menus, a suggestion, the Comments tab, the readout — is accessible', async ({ page, mockLlm }) => {
  const NOTE = 'notes/welcome.md'
  const OLD = 'the pill goes offline honestly'
  const mock = await mockLlm([
    { toolCall: { name: 'ohhi_patch', args: { path: NOTE, old: OLD, new: 'the pill goes offline, honestly' } } },
    { text: 'Proposed a comma.' },
  ])
  // The readout in the status bar (a device override, as Settings › Layout writes).
  await seedProvider(page, `${mock.url}/v1`, {
    layout: { overrides: { bars: { statusbar: ['pane.lead', '|', 'words', 'last-agent-write', 'sync'] } } },
  })
  await openApp(page, 'a11y-harness-more')

  // Settings › AI › Skills: the import dialog, then a skill of our own for the picker.
  await openSettings(page, 'ai')
  await page.getByTestId('ai-skills-import').click()
  await expect(page.getByTestId('skill-import-dialog')).toBeVisible()
  await expectAccessible(page, 'skill import dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('skill-import-dialog')).toHaveCount(0)
  await page.getByTestId('ai-skills-new').click()
  // The name as a person types it; the folder it becomes is said under the field.
  await page.getByTestId('ai-skills-create-name').fill('Tighten prose')
  await expect(page.getByTestId('ai-skills-create-folder')).toHaveText('Folder: tighten-prose')
  await expect(page.getByTestId('ai-skills-create-rule')).toBeVisible()
  await expectAccessible(page, 'settings › AI › new skill')
  await page.getByTestId('ai-skills-create-submit').click()
  // The new SKILL.md opens BESIDE the Settings tab (a view tab since
  // settings-shaping ST1), not behind it; Settings lists it as trusted.
  await expect(page.locator('[data-testid^="tab:"][data-path=".agents/skills/tighten-prose/SKILL.md"]')).toBeVisible()
  await expect(settingsView(page)).toBeVisible()
  await expect(page.getByTestId('ai-skill-trust:tighten-prose')).toHaveAttribute('data-trusted', 'true')
  // The new note's pane has the focus now; a click hands it back to Settings to close it.
  await settingsView(page).getByTestId('settings-tab:ai').click()
  await closeSettings(page)

  // The skill picker, over a selection (the template takes one).
  await page.getByTestId(`file-item:${NOTE}`).click()
  await selectLine(page, 'CRDT and syncs through the relay')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Run a skill')
  await expect(page.locator('[data-testid="command-palette-row"][data-row-id="ai.run-skill"]')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('skill-picker')).toBeVisible()
  await expectAccessible(page, 'skill picker')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('skill-picker')).toHaveCount(0)

  // The dock's Comments tab, on the open note.
  await page.getByTestId('rail-tab:comments').click()
  await expect(page.getByTestId('thread-list')).toBeVisible()
  await expect(page.getByTestId('thread-comment')).toBeVisible()
  await expectAccessible(page, 'comments dock tab')

  // A session: its menu, and the composer's `@` listbox open.
  await paneContent(page).click()
  await page.keyboard.press('ControlOrMeta+Shift+p')
  await page.getByTestId('command-palette-input').fill('Open AI session')
  await expect(page.locator('[data-testid="command-palette-row"][data-row-id="app.session"]')).toBeVisible()
  await page.keyboard.press('Enter')
  await page.getByTestId('session-menu-trigger').click()
  await expect(page.getByTestId('session-new')).toBeVisible()
  await expectAccessible(page, 'session menu')
  await page.keyboard.press('Escape')
  const input = page.getByTestId('session-composer-input')
  await input.click()
  await page.keyboard.type('@wel')
  await expect(page.getByTestId('mention-menu')).toBeVisible()
  await expectAccessible(page, 'mention listbox')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('mention-menu')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Add a comma before honestly.')
  await page.getByTestId('session-send').click()

  // The proposal, pending in the note.
  const card = page.locator('[data-testid="tool-card"][data-tool="ohhi_patch"]')
  await expect(card).toHaveAttribute('data-state', 'output-available', { timeout: 15_000 })
  await unfoldRuns(page)
  await expect(card.getByTestId('proposal-actions')).toBeVisible()
  await expectAccessible(page, 'session card with a pending proposal')
  await card.getByRole('button', { name: 'Show in note' }).click()
  const added = page.locator('[data-testid="editor-pane"] .ed-suggest-add')
  await expect(added.first()).toBeVisible()
  await expect(page.getByTestId('suggestion-pair')).toBeVisible()
  await expectAccessible(page, 'note with a pending suggestion, its pair and its gutter mark')

  // Accepted: the readout names the agent's edit.
  await paneContent(page).evaluate((el, text) => {
    type View = { state: { doc: { toString(): string } }; dispatch(tr: unknown): void; focus(): void }
    const view = (el as unknown as { cmTile?: { root?: { view?: View } } }).cmTile?.root?.view
    if (!view) throw new Error('no CodeMirror view')
    view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(text) + text.length } })
    view.focus()
  }, 'the pill goes offline')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(added).toHaveCount(0)
  await expect(page.getByTestId('last-agent-write')).toBeVisible()
  await expectAccessible(page, 'last-agent-write readout')
})

test('a collection tab is accessible', async ({ page }) => {
  // A collection over the vault root, created the way a person creates one
  // (bases-shaping DB2): every note is a row, the one table view is open.
  // The welcome note gets a property first, so the table has a cell to edit.
  await seedReadNote(page, 'a11y-collection', '---\nstatus: draft\n---\n\n# Welcome\n')
  await runCommand(page, 'New collection')
  await expect(page.getByTestId('collection-view')).toBeVisible()
  await expect(page.getByTestId('collection-table')).toBeVisible()
  await expectAccessible(page, 'collection tab')

  // The dock's closed strip floats at the pane's top right; the toolbar
  // keeps that corner free, so "+ New" is never under it (QA round 1).
  // (This fixture's layout may pin the rail as a column: then there is no strip.)
  if (await page.getByTestId('rail-expand').count()) {
    const strip = await page.getByTestId('rail-expand').boundingBox()
    const newRow = await page.getByTestId('collection-new').boundingBox()
    expect(strip && newRow && newRow.x + newRow.width <= strip.x).toBe(true)
  }

  // The view's own menu (rename, delete) and the rename dialog.
  await page.getByTestId('collection-view-menu-trigger').click()
  await expect(page.getByTestId('collection-view-menu')).toBeVisible()
  await expectAccessible(page, 'collection view menu')
  await page.getByTestId('collection-view-rename').click()
  await expect(page.getByTestId('collection-rename-input')).toBeFocused()
  await expectAccessible(page, 'collection rename dialog')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('collection-rename-input')).toHaveCount(0)

  // The columns popover: a checkbox list anchored to its button. Adding a
  // column writes the view's node in the file; the table follows.
  await page.getByTestId('collection-columns').click()
  await expect(page.getByTestId('collection-columns-popover')).toBeVisible()
  await expectAccessible(page, 'collection columns popover')
  await page.getByTestId('collection-column:status').check()
  await expect(page.getByTestId('collection-header:status')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('collection-columns-popover')).toHaveCount(0)

  // A cell in edit: the text field with its suggestions.
  await page.locator('[data-testid^="collection-cell:"][data-testid$=":status"]').first().click()
  await expect(page.locator('[data-testid$=":status:input"]')).toBeVisible()
  await expectAccessible(page, 'collection cell editor')
  await page.keyboard.press('Escape')

  // A board view (DB3): added from the menu, grouped by the first property,
  // every card with its keyboard "Move to…".
  await page.getByTestId('collection-add-view').click()
  await page.getByTestId('collection-add-view:kanban').click()
  await expect(page.getByTestId('collection-board')).toBeVisible()
  await expectAccessible(page, 'collection board')
  await page.getByTestId('collection-add-view').click()
  await page.getByTestId('collection-add-view:list').click()
  await expect(page.getByTestId('collection-list')).toBeVisible()
  await expectAccessible(page, 'collection list')

  // A row-note (DB4, Fork 3-B): the collection was created over the open
  // note's folder (`file.inFolder("notes")`, its one view unfiltered), so
  // the welcome note is a row and its frontmatter is the properties form —
  // one row, `status`, with the table's own text editor. In Reading the
  // form is text: no editor, no door into the YAML.
  await page.getByTestId('file-item:notes/welcome.md').click()
  await expect(page.getByTestId('properties-form')).toBeVisible()
  await expectAccessible(page, 'properties form')
  await page.keyboard.press('ControlOrMeta+e')
  await expect(page.getByTestId('properties-form')).toBeVisible()
  await expect(page.getByTestId('properties-form').getByRole('button')).toHaveCount(0)
  await expect(page.getByTestId('property:status')).toHaveText('draft')
  await expectAccessible(page, 'properties form (reading)')
  await page.keyboard.press('ControlOrMeta+e')
  // Back in Live, a key is a door into the YAML, where the form gives way
  // to the text (R4.1.1).
  // Opening the field moves nothing: the row keeps its height (QA round 1).
  const formRow = page.getByTestId('properties-form').locator('.ed-properties-row').first()
  const restHeight = (await formRow.boundingBox())!.height
  await page.getByTestId('property:status').click()
  await expect(page.getByTestId('property:status:input')).toBeVisible()
  expect((await formRow.boundingBox())!.height).toBe(restHeight)
  await expectAccessible(page, 'properties form cell editor')
  await page.keyboard.press('Escape')
  await page.getByTestId('property-key:status').click()
  await expect(page.getByTestId('properties-form')).toHaveCount(0)
  await expect(paneContent(page).locator('.cm-live-frontmatter')).toHaveCount(3)

  // An embedded collection (A6): `![[Collection.base]]` on a line of its own
  // draws the collection's first view inside the note, cells and all, with
  // no view controls; the caret off its line, so the line is the widget.
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText('\n\n![[Collection.base]]\n')
  await expect(page.getByTestId('collection-embed')).toBeVisible()
  await expect(page.getByTestId('collection-embed').getByTestId('collection-table')).toBeVisible()
  await expect(page.getByTestId('collection-embed').getByTestId('collection-new')).toHaveCount(0)
  // The embed scrolls in a box of its own rather than growing with the collection.
  await expect(page.getByTestId('collection-embed-body')).toHaveCSS('overflow-y', 'auto')
  await expect(page.getByTestId('collection-embed-body')).toHaveCSS('max-height', '384px')
  await expectAccessible(page, 'collection embed')
})
