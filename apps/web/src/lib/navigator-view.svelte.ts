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
 * A rename or a move is different — the folder is known to be somewhere
 * else — so `renamed` follows it.
 */
import { tick } from 'svelte'
import { navigatorFolder, navigatorView, setNavigatorFolder, setNavigatorView } from './config.js'
import { renamedFolder, type NavigatorView } from './navigator-list.js'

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
  /**
   * Paths renamed or moved in `room`'s vault: its listed folder follows when
   * it, or a folder above it, is one of them. Room-scoped like the folds and
   * the favourites — a vault still opening reports renames while another is
   * on screen, and its folder is the stored one.
   */
  renamed(room: string, moves: readonly { from: string; to: string }[]): void {
    const was = this.folder(room)
    const now = renamedFolder(was, moves)
    if (now !== was) this.setFolder(room, now)
  },
}

/**
 * Switch the Files view — to `next`, or to the other one. The ONE way to do
 * it: the header's toggle and `nav.files-view` both run this, so both keep
 * the keyboard somewhere. Each view draws its own header, so whatever held
 * the focus inside the section — the toggle that was pressed, a tree row a
 * command was run over — leaves with it; the focus then goes to the new
 * view's toggle. A focus that was elsewhere (the editor) stays there.
 */
export async function switchFilesView(next?: NavigatorView): Promise<void> {
  const to = next ?? (filesView.view === 'tree' ? 'list' : 'tree')
  if (to === filesView.view) return
  const doc = typeof document === 'undefined' ? null : document
  const inSection = doc?.activeElement?.closest('[data-testid="navigator-files"]') != null
  filesView.view = to
  if (!doc) return
  await tick()
  const active = doc.activeElement
  if (!inSection && active && active !== doc.body) return
  doc.querySelector<HTMLElement>(`[data-testid="navigator-files"] [data-testid="files-view:${to}"]`)?.focus()
}

/** Tests only: forget the live values, so the next read is the stored one. */
export function resetFilesViewForTest(): void {
  chosen = null
  moved = {}
}
