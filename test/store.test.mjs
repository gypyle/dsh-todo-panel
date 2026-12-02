import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TodoStore } from '../lib/store.js'

const makeStore = () => new TodoStore(join(mkdtempSync(join(tmpdir(), 'dtp-test-')), 'items.json'))

test('read: a missing file is an empty list', () => {
  assert.deepEqual(makeStore().read(), [])
})

test('add / update / remove round trip, persisted across instances', () => {
  const store = makeStore()
  const added = store.add({ text: '  write PR  ', dueAt: Date.parse('2026-12-03T18:00'), source: 'agent', session: 'session-1' })
  assert.equal(added.item.text, 'write PR')
  assert.equal(added.item.source, 'agent')
  assert.equal(added.item.createdBySession, 'session-1')
  assert.equal(new TodoStore(store.file).read().length, 1)

  const updated = store.update(added.item.id, { done: true })
  assert.equal(updated.item.done, true)
  assert.ok(updated.item.doneAt > 0)

  const restored = store.update(added.item.id, { done: false })
  assert.equal(restored.item.done, false)
  assert.equal(restored.item.doneAt, null)

  store.update(added.item.id, { dueAt: '' })
  assert.equal(store.read()[0].dueAt, null)

  const removed = store.remove(added.item.id)
  assert.equal(removed.item.text, 'write PR')
  assert.deepEqual(store.read(), [])
})

test('items created without a source default to user', () => {
  const store = makeStore()
  assert.equal(store.add({ text: 'x' }).item.source, 'user')
})

test('update errors: not-found and invalid-text', () => {
  const store = makeStore()
  assert.equal(store.update('nope', { done: true }).error, 'not-found')
  const added = store.add({ text: 'x' })
  assert.equal(store.update(added.item.id, { text: '   ' }).error, 'invalid-text')
})

test('unreadable and invalid files read as null, never throw', () => {
  const store = makeStore()
  writeFileSync(store.file, '{oops', 'utf8')
  assert.equal(store.read(), null)
  writeFileSync(store.file, '{"v":1,"items":"no"}', 'utf8')
  assert.equal(store.read(), null)
})

test('atomic write keeps {v:1, items} and caps the list at 1000', () => {
  const store = makeStore()
  for (let i = 0; i < 1005; i += 1) store.add({ text: 'item ' + i })
  const parsed = JSON.parse(readFileSync(store.file, 'utf8'))
  assert.equal(parsed.v, 1)
  assert.equal(parsed.items.length, 1000)
  assert.equal(store.read().length, 1000)
})

test('list: counts, filters, pages', () => {
  const store = makeStore()
  store.add({ text: 'a' })
  store.add({ text: 'b' })
  store.update(store.read()[0].id, { done: true })
  const active = store.list({ filter: 'active', limit: 10 })
  assert.deepEqual(active.counts, { active: 1, done: 1 })
  assert.equal(active.total, 1)
  assert.equal(active.items[0].text, 'a')
  assert.equal(store.list({ filter: 'done' }).items[0].text, 'b')
})

test('external edits show up through the mtime cache', () => {
  const store = makeStore()
  store.add({ text: 'mine' })
  const other = new TodoStore(store.file)
  other.write([{ ...other.read()[0], text: 'edited by another process' }])
  assert.equal(store.read()[0].text, 'edited by another process')
})