import { describe, expect, it } from 'vitest'
import type { SyncRecordSnapshot } from './pill-status.js'
import type { MountLike } from './share-status.js'
import { inRelayMount, mountAround, mountRollup, mountRollups, noteRowStatus, rowMountRoots, rowStatus } from './tree-status.js'

const rec = (over: Partial<SyncRecordSnapshot>): SyncRecordSnapshot => ({
  connected: true,
  synced: true,
  pendingLocal: false,
  diskMatchesCrdt: true,
  diverged: false,
  ...over,
})

describe('inRelayMount', () => {
  it('is true inside a mount root or its subtree, and everywhere in a root-shared vault', () => {
    expect(inRelayMount('team/a.md', ['team'], false)).toBe(true)
    expect(inRelayMount('team', ['team'], false)).toBe(true)
    expect(inRelayMount('teamwork/a.md', ['team'], false)).toBe(false)
    expect(inRelayMount('notes/a.md', ['team'], false)).toBe(false)
    expect(inRelayMount('notes/a.md', [], true)).toBe(true)
  })
})

describe('rowStatus — quiet when good, loud when not', () => {
  it('hides green inside a shared folder and shows every other state', () => {
    expect(rowStatus('green', true)).toBeNull()
    expect(rowStatus('yellow', true)).toBe('yellow')
    expect(rowStatus('offline', true)).toBe('offline')
    expect(rowStatus('red', true)).toBe('red')
  })

  it('shows nothing for a local file except a divergence', () => {
    // A local record never connects: "offline" would be the absence of a relay, not a state.
    expect(rowStatus('offline', false)).toBeNull()
    expect(rowStatus('yellow', false)).toBeNull()
    expect(rowStatus('green', false)).toBeNull()
    expect(rowStatus('red', false)).toBe('red')
  })
})

describe('mountRollup', () => {
  const files = [
    { path: 'team/a.md', kind: 'text', guid: 'a' },
    { path: 'team/b.md', kind: 'text', guid: 'b' },
    { path: 'team/pic.png', kind: 'binary', guid: 'p' },
    { path: 'notes/c.md', kind: 'text', guid: 'c' },
  ]

  it('is the worst of the mount’s docs, ignoring files outside it and binaries', () => {
    const records = { a: rec({}), b: rec({ pendingLocal: true }), c: rec({ diverged: true }) }
    expect(mountRollup(files, records, 'team', 'room-1')).toBe('yellow')
  })

  it('counts the folder doc, so an empty shared folder still reports its connection', () => {
    expect(mountRollup([], { '//folder:room-1': rec({ connected: false }) }, 'team', 'room-1')).toBe(
      'offline'
    )
    expect(mountRollup([], { '//folder:room-1': rec({}) }, 'team', 'room-1')).toBe('green')
  })

  it('claims less, not more, with nothing to report', () => {
    expect(mountRollup([], {}, 'team', 'room-1')).toBe('offline')
  })
})

describe('noteRowStatus — the pill on a note’s row, wherever notes are rows', () => {
  const mount = (path: string, status: MountLike['status'] = 'active'): MountLike => ({
    path,
    provenance: 'joined',
    status,
    room: `room:${path}`,
    link: null,
  })

  it('draws none for a note with no record', () => {
    expect(noteRowStatus(undefined, 'team/a.md', rowMountRoots([mount('team')]), false)).toBeNull()
  })

  it('inside a shared folder: everything but green', () => {
    const mounts = [mount('team')]
    expect(noteRowStatus(rec({}), 'team/a.md', rowMountRoots(mounts), false)).toBeNull()
    expect(noteRowStatus(rec({ pendingLocal: true }), 'team/a.md', rowMountRoots(mounts), false)).toBe('yellow')
    expect(noteRowStatus(rec({ connected: false }), 'team/a.md', rowMountRoots(mounts), false)).toBe('offline')
    expect(noteRowStatus(rec({ diverged: true }), 'team/a.md', rowMountRoots(mounts), false)).toBe('red')
  })

  it('outside one: only a divergence, unless the whole vault is shared', () => {
    const mounts = [mount('team')]
    expect(noteRowStatus(rec({ connected: false }), 'notes/a.md', rowMountRoots(mounts), false)).toBeNull()
    expect(noteRowStatus(rec({ diverged: true }), 'notes/a.md', rowMountRoots(mounts), false)).toBe('red')
    expect(noteRowStatus(rec({ connected: false }), 'notes/a.md', rowMountRoots(mounts), true)).toBe('offline')
  })

  it('claims nothing inside a share this device holds no link for: it is not offline, it has no relay', () => {
    const mounts = [mount('team', 'needs-token')]
    expect(noteRowStatus(rec({ connected: false }), 'team/a.md', rowMountRoots(mounts), false)).toBeNull()
    expect(noteRowStatus(rec({ diverged: true }), 'team/a.md', rowMountRoots(mounts), false)).toBeNull()
  })
})

describe('mountRollups and mountAround — a share’s state, wherever its folder is drawn', () => {
  const mount = (path: string, status: MountLike['status'] = 'active'): MountLike => ({
    path,
    provenance: 'joined',
    status,
    room: `room:${path}`,
    link: null,
  })

  it('rolls up every mount with a relay, and none without one', () => {
    const files = [{ path: 'team/a.md', kind: 'text', guid: 'a' }]
    const rollups = mountRollups(files, { a: rec({ pendingLocal: true }) }, [mount('team'), mount('keyless', 'needs-token')])
    expect([...rollups]).toEqual([['team', 'yellow']])
  })

  it('finds the share a folder is, or is inside — the innermost — and never the vault’s own root', () => {
    const mounts = [mount(''), mount('team'), mount('team/inner'), mount('other')]
    expect(mountAround('team', mounts)?.path).toBe('team')
    expect(mountAround('team/sub/deep', mounts)?.path).toBe('team')
    expect(mountAround('team/inner/x', mounts)?.path).toBe('team/inner')
    expect(mountAround('teamwork', mounts)).toBeUndefined()
    expect(mountAround('', mounts)).toBeUndefined()
  })
})
