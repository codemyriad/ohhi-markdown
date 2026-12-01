/**
 * What the tree shows about sync, per row (chrome-shaping Fork 3, shape B):
 * quiet when good, loud when not. Pure, so the policy is provable without a
 * browser — the pill itself stays `f(record)` (golden rule 4); this decides
 * only WHICH rows get one and what a mount root's rollup is.
 */
import { pillStatus, worstStatus, type PillStatus, type SyncRecordSnapshot } from './pill-status.js'
import { mountHasRelay, quietMountRoots, type MountLike } from './share-status.js'

/** Is `path` inside a relay-attached mount (a carved/joined subtree, or a root-shared vault)? */
export function inRelayMount(path: string, mountPaths: string[], rootShared: boolean): boolean {
  if (rootShared) return true
  return mountPaths.some((root) => root !== '' && (path === root || path.startsWith(`${root}/`)))
}

/**
 * The pill a file row shows, or null for none.
 *
 * In a shared folder: everything but green — the folder's rollup already
 * vouches for green rows, and a yellow/red/offline row is louder for being
 * alone. Outside one: only red. A local file's record never connects, so
 * its "offline" is not a state, it is the absence of a relay; but a
 * divergence is real wherever it happens and must stay findable.
 */
export function rowStatus(status: PillStatus, inRelay: boolean): PillStatus | null {
  if (inRelay) return status === 'green' ? null : status
  return status === 'red' ? 'red' : null
}

/**
 * The pill a note's row shows wherever a vault's notes are listed as rows —
 * the tree, and the navigator's one-folder list — or null for none. The pill
 * stays `f(record)`; this only applies the row policy above to where the
 * note lives.
 */
export function noteRowStatus(
  record: SyncRecordSnapshot | undefined,
  path: string,
  roots: RowMountRoots,
  rootShared: boolean
): PillStatus | null {
  if (!record) return null
  // Inside a mount with no relay there is nothing to be in sync with: those
  // records never connect, and an offline dot would blame the network for a
  // missing key (spike S10 Q2, golden rule 4).
  if (roots.quiet.some((root) => path === root || path.startsWith(`${root}/`))) return null
  return rowStatus(pillStatus(record), inRelayMount(path, roots.relay, rootShared))
}

/**
 * The mount roots `noteRowStatus` reads, sorted out once for a whole list of
 * rows rather than per row: those with a relay, and those without one yet.
 */
export interface RowMountRoots {
  relay: string[]
  quiet: string[]
}

export function rowMountRoots(mounts: MountLike[]): RowMountRoots {
  return { relay: mounts.filter(mountHasRelay).map((mo) => mo.path), quiet: quietMountRoots(mounts) }
}

/** Per relay-attached mount root: its rollup (`mountRollup`). A mount without a relay has none. */
export function mountRollups(
  files: { path: string; kind: string; guid: string }[],
  records: Record<string, SyncRecordSnapshot>,
  mounts: MountLike[]
): Map<string, PillStatus> {
  return new Map(mounts.filter(mountHasRelay).map((mo) => [mo.path, mountRollup(files, records, mo.path, mo.room)]))
}

/** The shared folder `folder` is or is inside — the innermost — or undefined. Never the vault's own root. */
export function mountAround<M extends { path: string }>(folder: string, mounts: readonly M[]): M | undefined {
  let found: M | undefined
  for (const mo of mounts) {
    if (mo.path === '' || !(folder === mo.path || folder.startsWith(`${mo.path}/`))) continue
    if (!found || mo.path.length > found.path.length) found = mo
  }
  return found
}

/**
 * A mount root's rollup: worst of its docs AND its folder doc. The folder doc
 * is what keeps an empty shared folder honest — with no files there is still
 * a live (or dead) connection to report.
 */
export function mountRollup(
  files: { path: string; kind: string; guid: string }[],
  records: Record<string, SyncRecordSnapshot>,
  mountPath: string,
  room: string
): PillStatus {
  const statuses: PillStatus[] = []
  const folder = records[`//folder:${room}`]
  if (folder) statuses.push(pillStatus(folder))
  for (const f of files) {
    if (f.kind !== 'text') continue
    if (mountPath !== '' && !(f.path.startsWith(`${mountPath}/`))) continue
    const rec = records[f.guid]
    if (rec) statuses.push(pillStatus(rec))
  }
  return worstStatus(statuses)
}
