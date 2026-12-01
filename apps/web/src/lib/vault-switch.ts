/**
 * Switching vault (`navigation-shaping` N7): the order vaults are offered in,
 * what a vault's row says about it, the picker's rows and the three commands
 * — `vault.switch`, `vault.last` and one `vault.open:<room>` per vault.
 *
 * Nothing here opens a vault. Every door — the navigator's menu, the picker,
 * the commands — is handed the same `switchTo`, which is `session.boot`: one
 * switch path, with its one-tab-per-vault claim and its failure handling.
 *
 * Pure apart from the registry reads it is handed (`config.ts`), so the
 * ordering and the wording are unit-tested without a shell.
 */
import { getLL } from '@ohhi/i18n'
import type { TranslationFunctions } from '@ohhi/i18n'
import type { Command } from './commands.js'
import { rootShareKind, type VaultEntry } from './config.js'

/** The prefix of the per-vault commands; the rest of the id is the vault's room (`VAULT_OPEN_COMMAND_PATTERN`). */
export const VAULT_OPEN_PREFIX = 'vault.open:'

/** The picker's last row. Never a room: rooms are GUIDs. */
export const MANAGE_ROW_ID = ':manage'

const byLastOpened = (a: VaultEntry, b: VaultEntry): number => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)

/** Every vault but the open one, most recently opened first (never-opened ones last, in registry order). */
export function otherVaults(vaults: readonly VaultEntry[], currentRoom: string | null): VaultEntry[] {
  return vaults.filter((v) => v.room !== currentRoom).sort(byLastOpened)
}

/** The picker's order: the open vault, then the others most recently opened first. */
export function switchOrder(vaults: readonly VaultEntry[], currentRoom: string | null): VaultEntry[] {
  const current = vaults.find((v) => v.room === currentRoom)
  return [...(current ? [current] : []), ...otherVaults(vaults, currentRoom)]
}

/**
 * The vault `vault.last` goes back to: the most recently OPENED other vault.
 * A vault that never opened on this device is not "the last one" — and a
 * switch that failed stamped nothing (`touchVault` runs after a successful
 * boot only), so it never becomes the answer either.
 */
export function previousVault(vaults: readonly VaultEntry[], currentRoom: string | null): VaultEntry | null {
  const [first] = otherVaults(vaults, currentRoom)
  return first && first.lastOpenedAt !== undefined ? first : null
}

/**
 * Whether the vault is a folder SOMEONE ELSE shared, opened as a vault of
 * its own: this device holds a folder share's credential for its room, or
 * remembers the share. That is a fact about where the vault came from and
 * stays true. "On your devices" is NOT derivable here: a relay field or a
 * device credential left behind by an unlinked vault would say it of a vault
 * that is on no relay, and only an open vault knows (`workspace.ui.linked`).
 */
export function joinedShare(entry: VaultEntry): boolean {
  return rootShareKind(entry.room, true) === 'joined'
}

export interface VaultKindOptions {
  /** The mobile app: its browser storage is "on this phone". */
  mobile?: boolean
  /** Add a folder vault's path (the picker has the room; the menu does not). */
  path?: boolean
  LL?: TranslationFunctions
}

/**
 * A vault's second line, from what the registry holds for certain and
 * nothing else: where it lives (a folder on this device, or this browser's
 * storage) and, for a folder someone shared that was opened as a vault,
 * "shared with you". Nothing is said about the person's own devices
 * (`joinedShare`), nor about folders INSIDE the vault (that is the vault's
 * own mount table, read by the manager). '' when there is nothing to say
 * (the memory vault of a test session).
 */
export function vaultKindText(entry: VaultEntry, opts: VaultKindOptions = {}): string {
  const t = (opts.LL ?? getLL()).web.vaults
  const parts: string[] = []
  if (entry.vault.kind === 'tauri') {
    parts.push(t.kind.folder())
    if (opts.path) parts.push(entry.vault.path)
  } else if (entry.vault.kind === 'opfs') {
    parts.push(opts.mobile ? t.kind.phone() : t.kind.browser())
  }
  if (joinedShare(entry)) parts.push(t.share.joined())
  return parts.join(' · ')
}

/** One row of the picker (`navigation.svelte.ts`, the `vaults` palette mode). */
export interface VaultPickerRow {
  id: string
  title: string
  subtitle?: string
  /** The vault that is open now: marked, and picking it only closes the picker. */
  current?: boolean
}

/** What the shell hands every vault-switching door. */
export interface VaultSwitchHost {
  /** The registered vaults (the manager's mirror of the registry). */
  list(): readonly VaultEntry[]
  /** The open vault's room, or null with none open. */
  currentRoom(): string | null
  /** THE switch path: `session.boot(entry)`. */
  switchTo(entry: VaultEntry): void
  /** The vault manager — what the navigator's menu offers as *Manage vaults…*. */
  manage(): void
  mobile?(): boolean
}

/** The picker's rows: the open vault first, the rest by recency, *Manage vaults…* last. */
export function vaultPickerRows(host: Pick<VaultSwitchHost, 'list' | 'currentRoom' | 'mobile'>): VaultPickerRow[] {
  const current = host.currentRoom()
  const mobile = host.mobile?.() ?? false
  const rows = switchOrder(host.list(), current).map((entry): VaultPickerRow => {
    const subtitle = vaultKindText(entry, { mobile, path: true })
    return {
      id: entry.room,
      title: entry.name,
      ...(subtitle ? { subtitle } : {}),
      ...(entry.room === current ? { current: true } : {}),
    }
  })
  return [...rows, { id: MANAGE_ROW_ID, title: getLL().web.vault_switcher.manage() }]
}

/** What the picker does with a chosen row. The open vault's row switches nothing. */
export function pickVault(host: VaultSwitchHost, id: string): void {
  if (id === MANAGE_ROW_ID) return host.manage()
  if (id === host.currentRoom()) return
  const entry = host.list().find((v) => v.room === id)
  if (entry) host.switchTo(entry)
}

/**
 * `vault.switch` and `vault.last` — the two static ids (`command-ids.ts`).
 * Neither ships with a key: a keymap file binds them.
 */
export function vaultCommands(host: VaultSwitchHost, openPicker: () => void): Command[] {
  const t = getLL().web.vaults.commands
  const group = getLL().web.commands.groups.navigate()
  const open = (): boolean => host.currentRoom() !== null
  return [
    { id: 'vault.switch', title: t.switch(), group, when: open, run: openPicker },
    {
      id: 'vault.last',
      title: t.last(),
      group,
      when: () => open() && previousVault(host.list(), host.currentRoom()) !== null,
      run: () => {
        const previous = previousVault(host.list(), host.currentRoom())
        if (previous) host.switchTo(previous)
      },
    },
  ]
}

/**
 * One `vault.open:<room>` per registered vault — a provider's rows, re-read
 * on every ask, so a vault added, renamed or removed is in the palette (by
 * its name) and on its key at once. The room is the vault's own id, which is
 * what makes the id bindable in a keymap file.
 *
 * EVERY vault, the open one included: its key must be listed in Settings ›
 * Keys — to be seen, cleared and checked for clashes — whichever vault
 * happens to be open, and `switchTo` shows the open vault instead of booting
 * it. Offered only while a vault is open (there is no palette otherwise).
 */
export function vaultOpenCommands(host: Pick<VaultSwitchHost, 'list' | 'currentRoom' | 'switchTo'>): Command[] {
  const t = getLL().web.vaults.commands
  const group = getLL().web.commands.groups.navigate()
  const open = (): boolean => host.currentRoom() !== null
  return switchOrder(host.list(), host.currentRoom()).map((entry) => ({
    id: `${VAULT_OPEN_PREFIX}${entry.room}`,
    title: t.open({ name: entry.name }),
    group,
    when: open,
    run: () => host.switchTo(entry),
  }))
}
