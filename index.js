/**
 * Host half of the Todos bundle.
 *
 * One store, three callers: the sidebar panel's same-origin routes, the
 * `todo` agent tool, and a system-prompt section that tells top-level
 * agents which todos are still open. Durable storage stays one JSON file
 * under the DSH home directory, written atomically. The tool and the
 * section are optional assemblies: a profile without the `tools` or
 * `systemPrompt` services keeps the panel working.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { TodoStore, cleanItems } from './lib/store.js'
import { renderSection } from './lib/section.js'
import { buildTodoTool } from './lib/tool.js'

const ROUTES = {
  get: '/api/dsh-todo-panel/items',
  put: '/api/dsh-todo-panel/items.save',
}
const READ_RETRY_MS = 100
const READ_TRIES = 100

/**
 * Tunable knobs, editable in cordis.patch.yml. Booleans read with
 * `!== false` so an unconfigured row behaves like the defaults.
 */
export const Config = z.object({
  tools: z.boolean().default(true).description('expose the `todo` agent tool'),
  prompt: z.boolean().default(true).description('contribute the pending-todos system-prompt section'),
  promptMaxItems: z.number().min(1).max(50).step(1).default(8).description('todos listed in the section'),
  promptMaxChars: z.number().min(1).max(500).step(1).default(80).description('characters kept per listed todo text'),
  promptIncludeDone: z.boolean().default(false).description('mention the done count in the section head'),
  promptInSubagents: z.boolean().default(false).description('also contribute the section to subagents'),
  promptOrder: z.number().min(0).max(99999).step(1).default(9600).description('system-prompt section order'),
  promptLanguage: z.string().default('en').description('section wrapper language: en or zh'),
})

function dshHome() {
  const set = process.env.DSH_HOME?.trim()
  return set ? set : join(homedir(), '.dsh')
}

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Panel routes over the shared store. */
function registerRoutes(register, store) {
  register({
    // The connection API allows only GET/HEAD/POST; saving is a POST with a
    // distinct endpoint path, following the shipped marketplace plugins.
    path: ROUTES.get,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      const items = store.read()
      return items === null ? json({ error: 'unreadable' }, 500) : json({ items })
    },
  })
  register({
    path: ROUTES.put,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const body = await request.json().catch(() => null)
      if (body === null || typeof body !== 'object' || !Array.isArray(body.items)) {
        return json({ error: 'not a list' }, 400)
      }
      const items = cleanItems(body.items) ?? []
      try {
        store.write(items)
      } catch (error) {
        return json({ error: String(error?.message ?? error) }, 500)
      }
      return json({ items })
    },
  })
}

/**
 * Register the panel routes while this profile has a connection service.
 * Re-registering after a reload can briefly conflict with the previous
 * activation, so registration retries on an "already registered" error.
 */
function registerConnectionRoutes(ctx, store) {
  ctx.inject?.(['connection'], (sub) => {
    let timer
    let gone = false
    // `fetch.register` resolves to an asynchronous disposer; keep the
    // promises and await them at teardown, so a route registered a moment
    // before disposal still comes off the shared channel.
    const disposers = new Set()
    const settle = (promise) => {
      promise.then((dispose) => { try { dispose?.() } catch { /* best effort */ } }).catch(() => {})
    }
    sub.effect?.(() => () => {
      gone = true
      clearTimeout(timer)
      for (const promise of [...disposers]) settle(promise)
      disposers.clear()
    }, 'dsh-todo-panel: storage routes')
    const attempt = (left) => {
      if (gone) return
      const rolling = []
      try {
        registerRoutes((route) => {
          const disposer = Promise.resolve(sub.connection.fetch.register(route))
          disposers.add(disposer)
          rolling.push(disposer)
          return disposer
        }, store)
      } catch (error) {
        // Roll this attempt's partial registration back before any retry so a
        // later attempt starts from a clean route table.
        for (const promise of rolling) {
          disposers.delete(promise)
          settle(promise)
        }
        const message = String(error?.message ?? error)
        if (left > 1 && /already registered/i.test(message)) timer = setTimeout(() => attempt(left - 1), READ_RETRY_MS)
        else ctx.logger?.warn?.(`dsh-todo-panel: storage routes: ${message}`)
      }
    }
    attempt(READ_TRIES)
  })
}

/** The `todo` agent tool over the shared store. */
function registerTodoTool(ctx, store) {
  ctx.inject?.(['tools'], (sub) => {
    const dispose = sub.tools.register(buildTodoTool(store))
    sub.effect?.(() => () => {
      try {
        if (typeof dispose === 'function') dispose()
      } catch { /* best effort */ }
    }, 'dsh-todo-panel: todo tool')
  })
}

/**
 * The pending-todos system-prompt section. Only top-level agents receive
 * it (subagents would each pay the tokens), and only while something is
 * active: an empty text withdraws the section instead of adding noise.
 */
function registerPromptSection(ctx, store, config) {
  ctx.inject?.(['systemPrompt'], (sub) => {
    const dispose = sub.systemPrompt.section({
      name: 'dsh-todo-panel:todos',
      order: config.promptOrder ?? 9600,
      text: ({ agent } = {}) => {
        if (agent == null) return ''
        const depth = agent?.session?.header?.delegationDepth ?? 0
        if (depth > 0 && config.promptInSubagents !== true) return ''
        const items = store.read()
        if (items === null) return ''
        return renderSection(items, Date.now(), {
          maxItems: config.promptMaxItems ?? 8,
          maxChars: config.promptMaxChars ?? 80,
          includeDone: config.promptIncludeDone === true,
          language: config.promptLanguage ?? 'en',
        })
      },
    })
    sub.effect?.(() => () => {
      try {
        if (typeof dispose === 'function') dispose()
      } catch { /* best effort */ }
    }, 'dsh-todo-panel: pending-todos section')
  })
}

/**
 * Assemble the three callers over one store. Every registration lives on
 * this plugin's context and is removed with it.
 * @param ctx - host context providing `inject`, `effect` and effects.
 * @param config - validated row config (see `Config`).
 */
export function apply(ctx, config = {}) {
  const store = new TodoStore(join(dshHome(), 'dsh-todo-panel', 'items.json'))
  registerConnectionRoutes(ctx, store)
  if (config.tools !== false) registerTodoTool(ctx, store)
  if (config.prompt !== false) registerPromptSection(ctx, store, config)
}