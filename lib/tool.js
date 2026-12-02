// The `todo` agent tool: one tool, four actions, backed by the same
// TodoStore the sidebar panel serves. Deletes are unconditional (the
// owner's decision); the host's tool approval policy remains the only
// gate, and the description says removal is permanent. Business failures
// return `{ ok: false, code, message }` values — never throws — so the
// model can react without ending the turn.
import { TEXT_MAX } from './store.js'

export const TOOL_NAME = 'todo'

/** ISO 8601 local date-time string -> ms; '' or null clears; undefined = no change. */
function parseDue(value) {
  if (value === undefined) return { ok: true, value: undefined }
  if (value === null || value === '') return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false }
  const time = Date.parse(value)
  if (Number.isNaN(time)) return { ok: false }
  return { ok: true, value: time }
}

/**
 * Best-effort provenance: the id of the session whose agent called us.
 * Shapes come from the shipped git_worktree tool's `exec.agent?.session`;
 * when nothing matches, the item simply carries no session id.
 */
function sessionOf(exec) {
  return exec?.agent?.session?.id ?? exec?.agent?.session?.header?.id ?? null
}

/** What the model sees per item. `dueLocal` reads without timezone math. */
function publicItem(item) {
  return {
    id: item.id,
    text: item.text,
    done: item.done,
    dueAt: item.dueAt,
    dueLocal: item.dueAt == null ? null : new Date(item.dueAt).toLocaleString('sv'),
    source: item.source,
  }
}

const fail = (code, message) => ({ ok: false, code, message })

/**
 * Build the tool definition bound to one TodoStore.
 * @param {import('./store.js').TodoStore} store
 */
export function buildTodoTool(store) {
  return {
    name: TOOL_NAME,
    description: [
      "Read and update the user's Todos on this machine (the sidebar Todos panel).",
      'list returns items with their ids, done state and due times;',
      'add creates one item (text required, optional ISO 8601 local dueAt);',
      'update changes text, due time or done state of one item by id;',
      'remove permanently deletes one item by id — there is no undo.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'add', 'update', 'remove'],
          description: 'The todo operation to perform.',
        },
        id: {
          type: 'string',
          description: 'update/remove: the item id exactly as returned by list or add.',
        },
        text: {
          type: 'string',
          description: 'add/update: item text, at most ' + TEXT_MAX + ' characters; whitespace-only is rejected.',
        },
        dueAt: {
          type: 'string',
          description: 'add/update: ISO 8601 local date-time, e.g. 2026-12-24T18:00; an empty string clears the due time.',
        },
        done: {
          type: 'boolean',
          description: 'update: true marks the item done, false restores it to active.',
        },
        filter: {
          type: 'string',
          enum: ['active', 'done', 'all'],
          description: 'list: which items to return; default active.',
        },
        limit: {
          type: 'integer',
          description: 'list: at most how many items to return; default 20, at most 100.',
        },
      },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: 15000,
    async execute(args, exec) {
      const input = typeof args === 'object' && args !== null ? args : {}
      switch (input.action) {
        case 'list': {
          const filter = input.filter === 'done' || input.filter === 'all' ? input.filter : 'active'
          const limit = Number.isFinite(input.limit)
            ? Math.max(1, Math.min(100, Math.trunc(input.limit)))
            : 20
          const page = store.list({ filter, limit })
          if (page.error !== undefined) return fail(page.error, 'the todo data file is unreadable.')
          return {
            ok: true,
            filter,
            total: page.total,
            counts: page.counts,
            items: page.items.map(publicItem),
          }
        }
        case 'add': {
          if (typeof input.text !== 'string' || input.text.trim() === '') {
            return fail('invalid-text', 'add requires non-empty text.')
          }
          if (input.text.trim().length > TEXT_MAX) {
            return fail('text-too-long', 'text is limited to ' + TEXT_MAX + ' characters.')
          }
          const due = parseDue(input.dueAt)
          if (!due.ok) return fail('invalid-due', 'dueAt must be an ISO 8601 local date-time, or empty to omit.')
          const result = store.add({ text: input.text, dueAt: due.value, source: 'agent', session: sessionOf(exec) })
          if (result.error !== undefined) return fail(result.error, 'the todo data file is unreadable.')
          return { ok: true, item: publicItem(result.item) }
        }
        case 'update': {
          if (typeof input.id !== 'string' || input.id === '') {
            return fail('missing-id', 'update requires the item id from list or add.')
          }
          const due = parseDue(input.dueAt)
          if (!due.ok) return fail('invalid-due', 'dueAt must be an ISO 8601 local date-time, an empty string to clear, or omitted.')
          const result = store.update(input.id, {
            text: input.text,
            dueAt: due.value,
            done: typeof input.done === 'boolean' ? input.done : undefined,
          })
          if (result.error !== undefined) {
            const text = result.error === 'not-found'
              ? 'no todo has this id; call list to see the current ids.'
              : result.error === 'invalid-text'
                ? 'the new text is whitespace-only.'
                : 'the todo data file is unreadable.'
            return fail(result.error, text)
          }
          return { ok: true, item: publicItem(result.item) }
        }
        case 'remove': {
          if (typeof input.id !== 'string' || input.id === '') {
            return fail('missing-id', 'remove requires the item id from list or add.')
          }
          const result = store.remove(input.id)
          if (result.error !== undefined) {
            const text = result.error === 'not-found'
              ? 'no todo has this id; call list to see the current ids.'
              : 'the todo data file is unreadable.'
            return fail(result.error, text)
          }
          return { ok: true, removed: publicItem(result.item) }
        }
        default:
          return fail('invalid-action', 'action must be one of list, add, update, remove.')
      }
    },
  }
}