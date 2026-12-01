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
 * A note made WITH a name (Home's field) asks for the other end: its text
 * (`requestText`). It has its name, so the caret goes into its body — the
 * same slot and window, so a person who made a note never ends on nothing.
 *
 * One slot, not a queue: only the note made last is waiting to be named.
 */

/** How long a new note waits for its title to mount. */
export const NAMING_WINDOW_MS = 2000

/** Where a note just made takes the keyboard: its title (to be named) or its text. */
export type Arrival = 'title' | 'text'

let pending: { path: string; at: number; focus: Arrival } | null = null

/** The note at `path` was just created (at `now`) and is about to be opened: ask for its name. */
export function requestNaming(path: string, now: number): void {
  pending = { path, at: now, focus: 'title' }
}

/** The note at `path` was just created (at `now`) with its name: the caret goes into its text. */
export function requestText(path: string, now: number): void {
  pending = { path, at: now, focus: 'text' }
}

/**
 * Where the note at `path` takes the keyboard — once — when it is the note
 * just made and the wait has not run out; null otherwise. A request that
 * has run out is dropped whoever asks.
 */
export function takeArrival(path: string, now: number): Arrival | null {
  if (!pending) return null
  if (now - pending.at > NAMING_WINDOW_MS || now < pending.at) {
    pending = null
    return null
  }
  if (pending.path !== path) return null
  const { focus } = pending
  pending = null
  return focus
}

/** True — once — when `path` is the note waiting to be named (`takeArrival` is `'title'`). */
export function takeNaming(path: string, now: number): boolean {
  return takeArrival(path, now) === 'title'
}
