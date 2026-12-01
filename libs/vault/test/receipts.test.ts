/**
 * Write receipts (`outside-changes-shaping` D1): a tool's claim "I wrote
 * these bytes to this path", matched on the path and the hash.
 */
import { describe, expect, it } from 'vitest'
import {
  hashText,
  MemVaultAdapter,
  pruneReceipts,
  readReceipt,
  RECEIPT_MAX_AGE_MS,
  RECEIPT_PRUNE_ABOVE,
  receiptPath,
  RECEIPTS_DIR,
  writeReceipt,
} from '../src/index.js'

const enc = new TextEncoder()
const receipt = (path: string, text: string, at = 1000) =>
  ({ v: 1, path, hash: hashText(text), at, writer: 'ohhi' }) as const

describe('write receipts', () => {
  it('is found by the path and hash it was written for, and by nothing else', async () => {
    const adapter = new MemVaultAdapter()
    await writeReceipt(adapter, receipt('notes/a.md', 'new text\n'))
    expect(await readReceipt(adapter, 'notes/a.md', hashText('new text\n'))).toMatchObject({ writer: 'ohhi' })
    expect(await readReceipt(adapter, 'notes/a.md', hashText('other text\n'))).toBeNull()
    expect(await readReceipt(adapter, 'notes/b.md', hashText('new text\n'))).toBeNull()
  })

  it('lives in the app folder, which no listing of the vault shows', async () => {
    const adapter = new MemVaultAdapter()
    await writeReceipt(adapter, receipt('a.md', 'x\n'))
    expect(receiptPath('a.md', hashText('x\n')).startsWith(`${RECEIPTS_DIR}/`)).toBe(true)
    expect(await adapter.list()).toEqual([])
    expect(await adapter.listAppDir(RECEIPTS_DIR)).toHaveLength(1)
  })

  it('does not believe a file whose content names another path or hash', async () => {
    const adapter = new MemVaultAdapter()
    const lie = { ...receipt('other.md', 'x\n') }
    await adapter.writeAtomic(receiptPath('a.md', hashText('x\n')), enc.encode(JSON.stringify(lie)))
    expect(await readReceipt(adapter, 'a.md', hashText('x\n'))).toBeNull()
    await adapter.writeAtomic(receiptPath('b.md', hashText('y\n')), enc.encode('not json'))
    expect(await readReceipt(adapter, 'b.md', hashText('y\n'))).toBeNull()
  })

  it('prunes old receipts once the folder is large, and keeps recent ones', async () => {
    const adapter = new MemVaultAdapter()
    const now = RECEIPT_MAX_AGE_MS * 3
    for (let i = 0; i <= RECEIPT_PRUNE_ABOVE; i++) await writeReceipt(adapter, receipt(`old/${i}.md`, 'x\n', 1000))
    await writeReceipt(adapter, receipt('fresh.md', 'x\n', now - 1000))
    expect(await pruneReceipts(adapter, now)).toBe(RECEIPT_PRUNE_ABOVE + 1)
    expect(await adapter.listAppDir(RECEIPTS_DIR)).toHaveLength(1)
    expect(await readReceipt(adapter, 'fresh.md', hashText('x\n'))).not.toBeNull()
  })

  it('prunes nothing while the folder is small', async () => {
    const adapter = new MemVaultAdapter()
    await writeReceipt(adapter, receipt('old.md', 'x\n', 1000))
    expect(await pruneReceipts(adapter, RECEIPT_MAX_AGE_MS * 3)).toBe(0)
  })
})
