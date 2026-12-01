/**
 * What the folder browser shows of one folder (`navigation-shaping` N4):
 * its sub-folders, then its files, in the file tree's own order — read off
 * the tree `buildTree` already derives, never sorted a second way, so the
 * browser and the tree cannot disagree about what comes first.
 *
 * Pure, over the tree model: the component is a renderer, and the missing
 * folder (a restored tab whose folder was deleted or renamed away) is a
 * value here rather than a branch in markup.
 *
 * A row carries only what the app knows without asking: a name, a path, and
 * for a folder how many notes are under it. No change time — the app's file
 * rows carry none, and the index knows one only where its feeder walked the
 * disk (the CLI's does; the app's live docs do not).
 */
import { folderLevels, pickerName, type FolderLevel } from './path-names.js'
import type { TreeNode } from './tree-model.js'

export interface BrowseFolder {
  name: string
  path: string
  /** Notes anywhere under it: every text file (a collection is one), no binary. */
  notes: number
}

export interface BrowseFile {
  /** A note without its `.md`; anything else as it is (`pickerName`: this is a list to choose from). */
  name: string
  path: string
  /** `binary` is listed as the tree lists it — there, named, not openable. */
  kind: 'text' | 'binary'
}

export interface FolderContents {
  /** False when no such folder is in the vault; the top of the vault always exists. */
  exists: boolean
  folders: BrowseFolder[]
  files: BrowseFile[]
}

/** How the browser lays a folder out; the device remembers the choice (`config.ts`). */
export const BROWSE_LAYOUTS = ['grid', 'list'] as const
export type BrowseLayout = (typeof BROWSE_LAYOUTS)[number]
export const BROWSE_LAYOUT_DEFAULT: BrowseLayout = 'grid'

/** Text files under a node, at any depth. */
export function notesUnder(node: TreeNode): number {
  let count = 0
  for (const child of node.children) count += child.kind === 'dir' ? notesUnder(child) : child.kind === 'text' ? 1 : 0
  return count
}

/** The children of `folder` ('' = the top of the vault) in a built tree, or null when it is not there. */
function childrenOf(tree: readonly TreeNode[], folder: string): readonly TreeNode[] | null {
  let nodes = tree
  for (const level of folderLevels(folder)) {
    const next = nodes.find((n) => n.kind === 'dir' && n.path === level.path)
    if (!next) return null
    nodes = next.children
  }
  return nodes
}

/** One folder as the browser draws it, from the tree `buildTree(files)` gave. */
export function folderContents(tree: readonly TreeNode[], folder: string): FolderContents {
  const nodes = childrenOf(tree, folder)
  if (!nodes) return { exists: false, folders: [], files: [] }
  const folders: BrowseFolder[] = []
  const files: BrowseFile[] = []
  for (const node of nodes) {
    if (node.kind === 'dir') folders.push({ name: node.name, path: node.path, notes: notesUnder(node) })
    else files.push({ name: pickerName(node.path), path: node.path, kind: node.kind })
  }
  return { exists: true, folders, files }
}

/**
 * The nearest folder that is still there, walking up from `folder` — where a
 * missing folder's *Go up* lands. The top of the vault at worst.
 */
export function nearestFolder(tree: readonly TreeNode[], folder: string): string {
  const levels = folderLevels(folder)
  for (let i = levels.length - 1; i >= 0; i--) if (childrenOf(tree, levels[i].path)) return levels[i].path
  return ''
}

// ---- the toolbar's `path` readout ----

/**
 * More levels than this (the vault's included) and the readout collapses
 * even on a wide bar: a deep path would otherwise squeeze every crumb down
 * to an ellipsis.
 */
export const PATH_MAX_LEVELS = 4

export interface PathCrumbs {
  /** Drawn in the bar, outermost first; the vault itself is `path: ''`. */
  shown: FolderLevel[]
  /** Collapsed: every level, top first, behind one menu. Null when all of them are in the bar. */
  menu: FolderLevel[] | null
}

/**
 * The crumbs for a folder (`navigation-shaping` N4, D5): the vault's name
 * first, then every folder down to `folder` — directories only, never a
 * note's name. `narrow` (the shell's small-screen breakpoint) or a path
 * deeper than `PATH_MAX_LEVELS` collapses them to the nearest folder, the
 * whole path behind a menu. The top of the vault is the vault's name alone,
 * and one level never collapses.
 */
export function pathCrumbs(folder: string, vaultName: string, opts: { narrow?: boolean } = {}): PathCrumbs {
  const all: FolderLevel[] = [{ name: vaultName, path: '' }, ...folderLevels(folder)]
  const collapse = all.length > 1 && (opts.narrow === true || all.length > PATH_MAX_LEVELS)
  return collapse ? { shown: [all[all.length - 1]], menu: all } : { shown: all, menu: null }
}
