/**
 * The navigator's Files view as ONE reactive value (`navigation-shaping`
 * N8): which of the two views is drawn — the tree, or one folder at a time —
 * and the folder that list is on in each vault. The navigator, its drawer
 * form and the two commands read and write the same value, and the device
 * keeps it (`config.navigator`). Read from the config on first use, not at
 * import — the config is the record, this is its live mirror
 * (`browse-layout.svelte.ts` is the pattern).
 *
 * The folder is stored as the person left it and never rewritten because it
 * is missing from the file list at hand: that list can still be filling, and
 * the folder a missing one resolves to is `listedFolder`'s to say at render.
 */
import { navigatorFolder, navigatorView, setNavigatorFolder, setNavigatorView } from './config.js'
import type { NavigatorView } from './navigator-list.js'

let chosen = $state<NavigatorView | null>(null)
/** Folders moved to since load, by vault room; a vault not in here reads the stored one. */
let moved = $state<Record<string, string>>({})

export const filesView = {
  get view(): NavigatorView {
    return chosen ?? navigatorView()
  },
  set view(next: NavigatorView) {
    chosen = next
    setNavigatorView(next)
  },
  /** The folder this vault's list was left on ('' = the top of the vault). */
  folder(room: string): string {
    return moved[room] ?? navigatorFolder(room)
  },
  setFolder(room: string, folder: string): void {
    moved = { ...moved, [room]: folder }
    setNavigatorFolder(room, folder)
  },
}

/** Tests only: forget the live values, so the next read is the stored one. */
export function resetFilesViewForTest(): void {
  chosen = null
  moved = {}
}
