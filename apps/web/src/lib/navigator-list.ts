/**
 * The navigator's *Files* section, one folder at a time (`navigation-shaping`
 * N8): the second view of the vault beside the tree. Which of the two is
 * drawn, and which folder the list is on, are the device's (`config.ts`,
 * mirrored live by `navigator-view.svelte.ts`).
 *
 * Pure. What a folder holds is `folder-browse.ts`'s — the folder browser's
 * own lister, so the two cannot disagree about what is in a folder or in
 * which order. This adds only what the list needs on top of it: the folder a
 * remembered one resolves to, and the levels above it.
 */
import { folderContents, nearestFolder, pathCrumbs } from './folder-browse.js'
import { parentFolder, type FolderLevel } from './path-names.js'
import type { TreeNode } from './tree-model.js'

/** The two views of the Files section; the device remembers the choice. */
export const NAVIGATOR_VIEWS = ['tree', 'list'] as const
export type NavigatorView = (typeof NAVIGATOR_VIEWS)[number]
export const NAVIGATOR_VIEW_DEFAULT: NavigatorView = 'tree'

/**
 * The folder the list draws for a remembered one ('' = the top of the
 * vault): itself while it is there, else the nearest folder above it that
 * is. A folder deleted, moved or renamed away — on this device or another —
 * never leaves the list on nothing.
 */
export function listedFolder(tree: readonly TreeNode[], remembered: string): string {
  return folderContents(tree, remembered).exists ? remembered : nearestFolder(tree, remembered)
}

/**
 * Where a remembered folder is after renames and moves, applied in order:
 * the folder itself, or any folder above it, took a new path and the list
 * goes with it. The same string back when none of them touched it.
 */
export function renamedFolder(folder: string, moves: readonly { from: string; to: string }[]): string {
  let next = folder
  for (const { from, to } of moves) {
    if (!from || !to || from === to || next === '') continue
    if (next === from) next = to
    else if (next.startsWith(`${from}/`)) next = to + next.slice(from.length)
  }
  return next
}

/**
 * The levels above `folder`, outermost first: the vault's name, then every
 * folder down to the one around it. Empty at the top of the vault — nothing
 * is above it. Every level, however deep: the list's path line wraps rather
 * than collapsing behind a menu.
 */
export function ancestorLevels(folder: string, vaultName: string): FolderLevel[] {
  if (folder === '') return []
  const crumbs = pathCrumbs(parentFolder(folder), vaultName)
  return crumbs.menu ?? crumbs.shown
}
