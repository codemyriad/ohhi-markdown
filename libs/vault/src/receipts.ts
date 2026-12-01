/**
 * Write receipts (`outside-changes-shaping` D1, spike OC-S1): how the app
 * recognises a write a known tool made.
 *
 * Before a tool writes a note it leaves a small file saying "I am about to
 * make `path` hold bytes with this hash". When the app later meets a file
 * that changed outside it, it hashes the bytes on disk (it does that anyway)
 * and looks for a receipt with that path and hash. A match means the bytes
 * on disk are exactly what the tool wrote; anything written afterwards by
 * someone else has another hash and matches nothing.
 *
 * Receipts live in the vault's own `.ohhi/receipts/`, so every host that can
 * open the vault can read them. `.ohhi/` is never synced: a receipt vouches
 * for bytes on THIS device only. A receipt is a claim any local process could
 * make, and it buys nothing a real call to the tool would not: a recognised
 * write skips the heuristics built for stale editors (the mass-change hold,
 * the rewrite review), never the pre-image journal.
 */
import { hashText } from './hash.js'
import type { VaultAdapter } from './types.js'

export const RECEIPTS_DIR = '.ohhi/receipts'

/** A receipt older than this is pruned by the next writer. */
export const RECEIPT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/** Pruning only starts once the folder holds more than this many receipts. */
export const RECEIPT_PRUNE_ABOVE = 256

export interface WriteReceipt {
  v: 1
  /** Vault-relative POSIX path of the note written. */
  path: string
  /** SHA-256 (hex) of the bytes written; '' for a removal. */
  hash: string
  /** When the receipt was written, ms since the epoch on the writer's clock. */
  at: number
  /** The tool that wrote, as a person would name it. */
  writer: string
}

/** The receipt file for one (path, hash): derivable, so a lookup is one read. */
export function receiptPath(path: string, hash: string): string {
  return `${RECEIPTS_DIR}/${hashText(path).slice(0, 24)}.${hash.slice(0, 24) || 'gone'}.json`
}

const enc = new TextEncoder()
const dec = new TextDecoder()

/** Record a receipt. Call BEFORE the write it describes. */
export async function writeReceipt(adapter: VaultAdapter, receipt: WriteReceipt): Promise<void> {
  await adapter.writeAtomic(receiptPath(receipt.path, receipt.hash), enc.encode(`${JSON.stringify(receipt)}\n`))
}

function parse(bytes: Uint8Array | null): WriteReceipt | null {
  if (!bytes) return null
  try {
    const r = JSON.parse(dec.decode(bytes)) as Partial<WriteReceipt>
    if (r.v !== 1 || typeof r.path !== 'string' || typeof r.hash !== 'string') return null
    if (typeof r.at !== 'number' || typeof r.writer !== 'string' || !r.writer) return null
    return r as WriteReceipt
  } catch {
    return null
  }
}

/** The receipt for exactly these bytes at this path, if a tool left one. */
export async function readReceipt(
  adapter: VaultAdapter,
  path: string,
  hash: string
): Promise<WriteReceipt | null> {
  const receipt = parse(await adapter.read(receiptPath(path, hash)))
  // The name is a prefix of two hashes; the content is what is believed.
  return receipt && receipt.path === path && receipt.hash === hash ? receipt : null
}

/**
 * Drop receipts older than `RECEIPT_MAX_AGE_MS` (and unreadable ones), once
 * the folder has grown past `RECEIPT_PRUNE_ABOVE`. Best effort: an adapter
 * that cannot list an app folder prunes nothing.
 */
export async function pruneReceipts(adapter: VaultAdapter, now: number): Promise<number> {
  const files = (await adapter.listAppDir?.(RECEIPTS_DIR)) ?? []
  if (files.length <= RECEIPT_PRUNE_ABOVE) return 0
  let removed = 0
  for (const file of files) {
    const receipt = parse(await adapter.read(file))
    if (receipt && now - receipt.at <= RECEIPT_MAX_AGE_MS) continue
    await adapter.remove(file)
    removed++
  }
  return removed
}
