/**
 * The folder browser's grid / list choice as ONE reactive value
 * (`navigation-shaping` N4): every browser on screen reads it, so switching
 * one switches them all at once, and the device keeps it (`config.browse`).
 * Read from the config on first use, not at import — the config is the
 * record, this is its live mirror.
 */
import { browseLayout, setBrowseLayout } from './config.js'
import type { BrowseLayout } from './folder-browse.js'

let chosen = $state<BrowseLayout | null>(null)

export const browsePref = {
  get layout(): BrowseLayout {
    return chosen ?? browseLayout()
  },
  set layout(next: BrowseLayout) {
    chosen = next
    setBrowseLayout(next)
  },
}

/** Tests only: forget the live value, so the next read is the stored one. */
export function resetBrowsePrefForTest(): void {
  chosen = null
}
