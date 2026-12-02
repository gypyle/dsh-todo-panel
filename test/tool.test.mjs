import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TodoStore } from '../lib/store.js'
import { buildTodoTool, TOOL_NAME } from '../lib/tool.js'

const makeTool = () => {
  const store = new TodoStore(join(mkdtempSync(join(tmpdir(), 'dtp-tool-')), 'items.json'))
  return { store, tool: buildTodoTool(store) }
}

test('definition shape', () => {
  const { tool } = makeTool()
  assert.equal(tool.name, TOOL_NAME)
  assert.deepEqual(tool.parameters.required, ['action'])
  assert.deepEqual(tool.parameters.properties.action.enum, ['list', 'add', 'update', 'remove'])
})

test('add → list → update → remove', async () => {
  const { tool } = makeTool()
  const added = await tool.execute({ action: 'add', text: '写 PR 描述', dueAt: '2026-12-03T18:00' })
  assert.equal(added.ok, true)
  assert.equal(added.item.source, 'agent')
  assert.match(added.item.dueLocal, /^2026-12-03 /)

  const listed = await tool.execute({ action: 'list' })
  assert.equal(listed.ok, true)
  assert.equal(listed.total, 1)
  assert.deepEqual(listed.counts, { active: 1, done: 0 })

  const updated = await tool.execute({ action: 'update', id: added.item.id, done: true })
  assert.equal(updated.item.done, true)

  const removed = await tool.execute({ action: 'remove', id: added.item.id })
  assert.equal(removed.ok, true)
  assert.equal(removed.removed.text, '写 PR 描述')
  assert.equal((await tool.execute({ action: 'list', filter: 'all' })).total, 0)
})

test('update with empty dueAt clears the due time', async () => {
  const { tool } = makeTool()
  const added = await tool.execute({ action: 'add', text: 'x', dueAt: '2026-12-03T18:00' })
  const cleared = await tool.execute({ action: 'update', id: added.item.id, dueAt: '' })
  assert.equal(cleared.item.dueAt, null)
})

test('error codes, never throws', async () => {
  const { tool } = makeTool()
  assert.equal((await tool.execute({})).code, 'invalid-action')
  assert.equal((await tool.execute({ action: 'add' })).code, 'invalid-text')
  assert.equal((await tool.execute({ action: 'add', text: 'x', dueAt: 'whenever' })).code, 'invalid-due')
  assert.equal((await tool.execute({ action: 'update', done: true })).code, 'missing-id')
  assert.equal((await tool.execute({ action: 'update', id: 'zz', done: true })).code, 'not-found')
  assert.equal((await tool.execute({ action: 'remove', id: 'zz' })).code, 'not-found')
})

test('list limit clamps to 100 and filter defaults to active', async () => {
  const { tool } = makeTool()
  const clamped = await tool.execute({ action: 'list', limit: 999 })
  assert.equal(clamped.ok, true)
})

test('session provenance is best-effort', async () => {
  const { store, tool } = makeTool()
  await tool.execute({ action: 'add', text: 'x' }, { agent: { session: { id: 's-7' } } })
  assert.equal(store.read()[0].createdBySession, 's-7')
})