/**
 * What the shell calls a file. One place splits a vault path into its folder
 * and its name, and one place each says which extension a surface drops:
 *
 *  - **A tab, a title, a crumb, the dock's context line** name ONE file the
 *    person already has in hand, so both `.md` and `.base` go (`displayName`,
 *    `nameAndFolder`).
 *  - **A picker** — quick open, search, the empty tab's list, the composer's
 *    mentions — lists files to choose between, and `Projects.md` beside
 *    `Projects.base` must not read as the same row twice. Only `.md` goes;
 *    every other extension stays (`pickerName`, `pickerPath`;
 *    `navigation-shaping` N1).
 */

const NOTE_EXT = /\.md$/i
const NOTE_OR_COLLECTION_EXT = /\.(md|base)$/i

/** A path's folder ('' at the vault root) and its file name, extension and all. */
export function splitPath(path: string): { folder: string; base: string } {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? { folder: '', base: path } : { folder: path.slice(0, slash), base: path.slice(slash + 1) }
}

/** What a tab, a title or a crumb calls a file: the basename without `.md` or `.base`. */
export function displayName(path: string): string {
  return splitPath(path).base.replace(NOTE_OR_COLLECTION_EXT, '')
}

/** `displayName` with the folder beside it — how the dock's context line names a note. */
export function nameAndFolder(path: string): { name: string; folder: string } {
  return { name: displayName(path), folder: splitPath(path).folder }
}

/** A file's name in a picker: a note without its `.md`, anything else as it is. */
export function pickerName(path: string): string {
  return splitPath(path).base.replace(NOTE_EXT, '')
}

/**
 * A whole path in a picker: the folders kept, the name as `pickerName` gives
 * it. Always a prefix of `path`, so match spans into the path still land on
 * the right characters.
 */
export function pickerPath(path: string): string {
  return path.replace(NOTE_EXT, '')
}
