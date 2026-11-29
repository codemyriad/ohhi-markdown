/**
 * "This note was just made: ask for its name" (`navigation-shaping` N1).
 *
 * A new note is created as `untitled-N.md` and opened. Whoever made it says
 * so here; the pane takes the request — once — as the note's editor mounts,
 * and puts the focus in the inline title with the placeholder name selected,
 * so the first thing typed names the note instead of landing in its body.
 *
 * The request is good for `NAMING_WINDOW_MS` and no longer. A pane mounts a
 * note's editor some turns after the note is opened (a flush, then the
 * editor's own mount), so "the end of the creating turn" is too early to
 * withdraw it; but a request nobody takes — the note opened where no title
 * is drawn, or not opened at all — must not fire when that path is visited
 * minutes later. So the time is passed in (the host's clock) and a late
 * taker gets nothing.
 *
 * One slot, not a queue: only the note made last is waiting to be named.
 */

/** How long a new note waits for its title to mount. */
export const NAMING_WINDOW_MS = 2000

let pending: { path: string; at: number } | null = null

/** The note at `path` was just created (at `now`) and is about to be opened. */
export function requestNaming(path: string, now: number): void {
  pending = { path, at: now }
}

/**
 * True — once — when `path` is the note waiting to be named and the wait has
 * not run out. A request that has run out is dropped whoever asks.
 */
export function takeNaming(path: string, now: number): boolean {
  if (!pending) return false
  if (now - pending.at > NAMING_WINDOW_MS || now < pending.at) {
    pending = null
    return false
  }
  if (pending.path !== path) return false
  pending = null
  return true
}
