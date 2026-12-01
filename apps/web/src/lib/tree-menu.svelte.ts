/**
 * The row menu's state, for every surface that lists a vault's folders and
 * notes as rows: the tree, and the navigator's one-folder list
 * (`navigation-shaping` N8). One mechanism — which menu is open and where,
 * which row gets the focus back, the keys that open it or bypass it — over
 * `tree-model.ts`'s items and ops, so a row's menu offers the same actions
 * and asks the host for the same `TreeOp` wherever the row is drawn.
 *
 * The host renders `current` through `TreeContextMenu.svelte`.
 */
import { getLL } from '@ohhi/i18n'
import {
  menuOp,
  rowKeyPlan,
  treeMenuItems,
  type MountLike,
  type TreeMenuItem,
  type TreeMenuTarget,
  type TreeOp,
} from './tree-model.js'

export interface TreeMenuHost {
  mounts(): MountLike[]
  rootShared(): boolean
  /** Whether a path is a favourite; undefined when the host keeps none (no menu item). */
  isFavourite(): ((path: string) => boolean) | undefined
  /** The layout offers the folder browser: a folder has *Browse this folder*. */
  browse(): boolean
  onOp(op: TreeOp): void
  /** A refused key (F2 / Delete on a shared folder's root), to be said aloud. */
  onNotice(level: 'warn' | 'error', text: string, path?: string): void
}

export interface OpenTreeMenu {
  x: number
  y: number
  label: string
  target: TreeMenuTarget
  items: TreeMenuItem[]
}

export interface TreeMenu {
  /** The open menu, or null. */
  readonly current: OpenTreeMenu | null
  /**
   * Open the menu for a target: at the pointer, at `at`, or — from the
   * keyboard — under the row. The focus goes back to the element the event
   * was on when the menu closes; `returnTo` names another one, for a surface
   * that cannot hold the focus itself (a list's empty space).
   */
  open(e: Event, target: TreeMenuTarget, at?: { x: number; y: number }, returnTo?: HTMLElement | null): void
  close(): void
  /** A picked item: close, then ask the host for its op. */
  run(item: TreeMenuItem): void
  /**
   * Row keys: Shift+F10 / Menu open the same menu; F2 renames and Delete
   * deletes, through the dialogs the menu uses (chrome U3).
   */
  key(e: KeyboardEvent, target: TreeMenuTarget): void
}

export function createTreeMenu(host: TreeMenuHost): TreeMenu {
  let current = $state<OpenTreeMenu | null>(null)
  /** The row that opened the menu — focus goes back to it on close. */
  let origin: HTMLElement | null = null

  function open(e: Event, target: TreeMenuTarget, at?: { x: number; y: number }, returnTo?: HTMLElement | null): void {
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
    let point = at
    if (!point && e instanceof MouseEvent && (e.clientX || e.clientY)) {
      point = { x: e.clientX, y: e.clientY }
    }
    if (!point) {
      // Keyboard invocation: hang the menu off the row's bottom-left corner.
      const r = el?.getBoundingClientRect()
      point = { x: r ? r.left + 8 : 24, y: r ? r.bottom : 24 }
    }
    origin = returnTo ?? el
    // Right-click focuses nothing on its own in Chromium, so take focus here:
    // the menu restores focus to this element when it closes.
    origin?.focus?.()
    const t = getLL().web.tree
    const isFavourite = host.isFavourite()
    current = {
      ...point,
      label: target.kind === 'root' ? t.root_actions() : t.actions_for({ path: target.path }),
      target,
      items: treeMenuItems(target, {
        mounts: host.mounts(),
        rootShared: host.rootShared(),
        ...(isFavourite && target.kind !== 'root' ? { favourite: isFavourite(target.path) } : {}),
        browse: host.browse(),
      }),
    }
  }

  function close(): void {
    current = null
    origin?.focus()
    origin = null
  }

  function run(item: TreeMenuItem): void {
    const target = current?.target
    close()
    if (!target) return
    const op = menuOp(item.action, target)
    if (op) host.onOp(op)
  }

  function key(e: KeyboardEvent, target: TreeMenuTarget): void {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      open(e, target)
      return
    }
    const plan = rowKeyPlan(
      e.key,
      target,
      host.mounts().map((mo) => mo.path)
    )
    if (!plan) return
    e.preventDefault()
    if ('op' in plan) host.onOp(plan.op)
    else host.onNotice('warn', plan.refusal, plan.path)
  }

  return {
    get current() {
      return current
    },
    open,
    close,
    run,
    key,
  }
}
