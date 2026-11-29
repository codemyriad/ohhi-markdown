/**
 * "This note was just made: ask for its name" (`navigation-shaping` N1).
 *
 * A new note is created as `untitled-N.md` and opened. Whoever made it says
 * so here; the pane that mounts the note's inline title takes the request —
 * once — and puts the focus in the title with the placeholder name selected,
 * so the first thing typed names the note instead of landing in its body.
 *
 * One slot, not a queue: only the note made last is waiting to be named, and
 * a request nobody takes (the note opened where no title is drawn) is
 * replaced by the next one rather than firing on some later visit.
 */
let pending: string | null = null

/** The note at `path` was just created and is about to be opened. */
export function requestNaming(path: string): void {
  pending = path
}

/** True — once — when `path` is the note waiting to be named. */
export function takeNaming(path: string): boolean {
  if (pending !== path) return false
  pending = null
  return true
}
