// Durable todo storage: one JSON file under the DSH home directory.
//
// Single entry point shared by the sidebar panel's same-origin routes, the
// `todo` agent tool, and the system-prompt section, so every caller sees
// the same list. Writes are atomic (temp file + rename in the same
// directory); reads are sanitized and cached by the file's mtime and size,
// so edits made outside this process still show up on the next read.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const ITEMS_MAX = 1000
export const TEXT_MAX = 500

let idCounter = 0
/** Fresh, short, char-safe id; unique enough for a local todo list. */
export function createId() {
  idCounter += 1
  return 't' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 8)
}

/** IDs need only be unique strings; keep them short and char-safe. */
function cleanId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null
}

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/**
 * Coerce one stored entry into a well-formed todo; null drops it.
 * `source` marks who created the item ('user' by default, 'agent' when the
 * model added it through the todo tool); `createdBySession` and `updatedAt`
 * are best-effort provenance. Older files simply lack the new fields.
 */
export function cleanTodo(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, TEXT_MAX) : ''
  if (text === '') return null
  return {
    id: cleanId(raw.id) ?? createId(),
    text,
    done: raw.done === true,
    createdAt: finite(raw.createdAt) ?? Date.now(),
    dueAt: finite(raw.dueAt),
    doneAt: finite(raw.doneAt),
    source: raw.source === 'agent' ? 'agent' : 'user',
    createdBySession: typeof raw.createdBySession === 'string' && raw.createdBySession !== ''
      ? raw.createdBySession.slice(0, 128)
      : null,
    updatedAt: finite(raw.updatedAt),
  }
}

/** Coerce a whole stored list; null when the payload is not a list. */
export function cleanItems(value) {
  if (!Array.isArray(value)) return null
  const items = []
  for (const raw of value.slice(0, ITEMS_MAX)) {
    const item = cleanTodo(raw)
    if (item !== null) items.push(item)
  }
  return items
}

export class TodoStore {
  /**
   * @param {string} file absolute path of the items.json to own.
   */
  constructor(file) {
    this.file = file
    /** @type {any[] | null} sanitized list cached from the file */
    this.items = null
    /** @type {string | undefined} `mtimeMs:size` the cache was read at */
    this.stamp = undefined
  }

  /**
   * The sanitized list; null only when the file exists but cannot be read,
   * parsed, or shaped. A missing file is a legitimate empty list (first use).
   */
  read() {
    let stamp
    try {
      const stat = statSync(this.file)
      stamp = stat.mtimeMs + ':' + stat.size
    } catch (error) {
      if (error?.code === 'ENOENT') {
        this.items = []
        this.stamp = 'missing'
        return this.items
      }
      return null
    }
    if (this.items !== null && stamp === this.stamp) return this.items
    let raw
    try {
      raw = readFileSync(this.file, 'utf8')
    } catch {
      return null
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch {
      // A corrupt file counts as unreadable, not as an empty list.
      return null
    }
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null
    if (list === null) return null
    this.items = cleanItems(list) ?? []
    this.stamp = stamp
    return this.items
  }

  /**
   * Write a full list atomically: the temp file sits beside the data file,
   * so rename cannot cross volumes, and a crash mid-write leaves the
   * previous list intact. Throws on failure.
   */
  write(items) {
    const file = this.file
    mkdirSync(join(file, '..'), { recursive: true })
    const temp = file + '.tmp'
    writeFileSync(temp, JSON.stringify({ v: 1, items }), 'utf8')
    renameSync(temp, file)
    this.items = items
    try {
      const stat = statSync(file)
      this.stamp = stat.mtimeMs + ':' + stat.size
    } catch {
      this.stamp = undefined
    }
  }

  /**
   * Snapshot the list: counts for every filter plus one filtered page.
   * @param {{ filter?: 'active' | 'done' | 'all', limit?: number }} [page]
   */
  list({ filter = 'active', limit = 100 } = {}) {
    const items = this.read()
    if (items === null) return { error: 'unreadable' }
    const counts = { active: 0, done: 0 }
    for (const item of items) {
      if (item.done) counts.done += 1
      else counts.active += 1
    }
    const selected = items.filter((item) =>
      filter === 'done' ? item.done : filter === 'all' ? true : !item.done)
    return {
      counts,
      total: selected.length,
      items: selected.slice(0, Math.max(0, Math.min(limit, ITEMS_MAX))),
    }
  }

  /**
   * Prepend one item. `source` records who created it; `session` is the
   * best-effort id of the conversation that did.
   * @returns {{ item: any } | { error: string }}
   */
  add({ text, dueAt = null, source = 'user', session = null }) {
    const item = cleanTodo({ text, dueAt, source, createdBySession: session })
    if (item === null) return { error: 'invalid-text' }
    item.updatedAt = item.createdAt
    const items = this.read()
    if (items === null) return { error: 'unreadable' }
    this.write([item, ...items].slice(0, ITEMS_MAX))
    return { item }
  }

  /**
   * Patch one item by id. `patch.text` replaces the text; `patch.dueAt` is a
   * timestamp, or null to clear the due time; `patch.done` toggles the done
   * state and maintains `doneAt`. Omitted fields stay unchanged.
   * @returns {{ item: any } | { error: string }}
   */
  update(id, patch = {}) {
    const items = this.read()
    if (items === null) return { error: 'unreadable' }
    const index = items.findIndex((item) => item.id === id)
    if (index === -1) return { error: 'not-found' }
    const before = items[index]
    const done = patch.done === undefined ? before.done : patch.done === true
    const next = cleanTodo({
      ...before,
      text: patch.text === undefined ? before.text : patch.text,
      dueAt: patch.dueAt === undefined ? before.dueAt : patch.dueAt,
      done,
      doneAt: done ? (before.done ? before.doneAt : Date.now()) : null,
      updatedAt: Date.now(),
    })
    if (next === null) return { error: 'invalid-text' }
    const updated = items.slice()
    updated[index] = next
    this.write(updated)
    return { item: next }
  }

  /**
   * Delete one item by id and return what was removed.
   * @returns {{ item: any } | { error: string }}
   */
  remove(id) {
    const items = this.read()
    if (items === null) return { error: 'unreadable' }
    const index = items.findIndex((item) => item.id === id)
    if (index === -1) return { error: 'not-found' }
    const [removed] = items.slice(index, index + 1)
    this.write(items.filter((_, at) => at !== index))
    return { item: removed }
  }
}