/**
 * What the shell remembers when the person opens a note (`navigation-shaping`
 * N5) — the one function behind the pane shell's open listener
 * (`PaneShell.setOpenListener`), so every way a note is opened into view (the
 * tree, quick open, search, a followed link, Home's field and lists, a new
 * note) is recorded once, in one place:
 *
 *  - the vault's recent list (`recent.ts`), always — a note whose tab was
 *    only brought forward is still the note looked at last;
 *  - its top folder's usage count (`folder-usage.ts`, D8), only when the open
 *    was `fresh`: a tab already there is not a note opened again.
 *
 * The time is the caller's (golden rule 5).
 */
import { recordStoredOpen } from './folder-usage.js'
import { touchPath } from './recent.js'

export function recordNoteOpen(room: string, path: string, info: { fresh: boolean }, now: number): void {
  touchPath(room, path)
  if (info.fresh) recordStoredOpen(room, path, now)
}
