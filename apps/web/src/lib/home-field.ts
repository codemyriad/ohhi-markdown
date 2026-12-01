/**
 * What Home's field lists for a query (`navigation-shaping` N5): the notes
 * quick open's matcher found, and — unless a note already carries exactly
 * that name — one last row that makes a note of that name.
 *
 * Pure, and it is NOT a matcher: which notes match and in what order is the
 * index's answer, handed in. Two things are decided here, both from the
 * vault's own file list rather than from that answer:
 *
 *  - **Does a note of this name exist?** The matcher is a fuzzy one, so
 *    "nothing matched" is almost never true in a real vault and says nothing
 *    about the name; and an index that has not filled yet answers with no
 *    rows at all. The file list knows. A note whose name IS the query (case
 *    ignored, in any folder) goes first, and nothing offers to make a second.
 *  - **Is the answer the current one?** Rows that answer an older query are
 *    not listed, and `pending` says the list is not settled — Enter waits.
 */
import type { Span } from './highlight.js'
import { pickerName } from './path-names.js'

/** A note the matcher found: its path and where the query hit it. */
export interface FieldRow {
  path: string
  spans?: Span[]
}

export type FieldOption = ({ kind: 'note' } & FieldRow) | { kind: 'create'; name: string }

export interface FieldList {
  /** What the field shows, top first; the create row, when there is one, is last. */
  options: FieldOption[]
  /** The matcher has not answered THIS query yet: Enter must not act. */
  pending: boolean
}

const NOTE = /\.md$/i

/** The query as a search and as a name: the text without the spaces around it. */
export function fieldQuery(typed: string): string {
  return typed.trim()
}

/** The notes whose name is exactly `name` (without or with its `.md`), case ignored, in the file list's order. */
export function notesNamed(name: string, files: readonly { path: string; kind: string }[]): string[] {
  const wanted = name.replace(NOTE, '').toLowerCase()
  if (!wanted) return []
  return files
    .filter((f) => f.kind === 'text' && NOTE.test(f.path) && pickerName(f.path).toLowerCase() === wanted)
    .map((f) => f.path)
}

/**
 * The field's list for `typed`. `rows` is the matcher's answer to the query
 * `answered` (already trimmed); when that is not this query the rows are
 * left out and the list is pending.
 */
export function fieldList(
  typed: string,
  rows: readonly FieldRow[],
  answered: string | null,
  files: readonly { path: string; kind: string }[]
): FieldList {
  const query = fieldQuery(typed)
  if (!query) return { options: [], pending: false }
  const pending = answered !== query
  const found = pending ? [] : rows
  const byPath = new Map(found.map((row) => [row.path, row]))
  const exact = notesNamed(query, files)
  const first = new Set(exact)
  const options: FieldOption[] = [
    ...exact.map((path): FieldOption => ({ kind: 'note', ...(byPath.get(path) ?? { path }) })),
    ...found.filter((row) => !first.has(row.path)).map((row): FieldOption => ({ kind: 'note', ...row })),
  ]
  if (exact.length === 0) options.push({ kind: 'create', name: query })
  return { options, pending }
}

/** A stable key for an option — its row's id suffix and its `{#each}` key. */
export function optionKey(option: FieldOption): string {
  return option.kind === 'create' ? 'create' : `note:${option.path}`
}
