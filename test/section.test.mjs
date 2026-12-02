import test from 'node:test'
import assert from 'node:assert/strict'
import { renderSection } from '../lib/section.js'

const NOW = Date.parse('2026-12-02T12:00')
const item = (over = {}) => ({
  id: 'tid1', text: 'write the PR', done: false,
  createdAt: NOW - 3_600_000, dueAt: null, doneAt: null,
  source: 'user', createdBySession: null, updatedAt: NOW,
  ...over,
})

test('empty when nothing is active', () => {
  assert.equal(renderSection([], NOW), '')
  assert.equal(renderSection([item({ done: true })], NOW), '')
})

test('head counts, one line per item, id included', () => {
  const text = renderSection([item()], NOW)
  assert.match(text, /User todos: 1 active\./)
  assert.match(text, /^- \[tid1\] write the PR$/m)
  assert.ok(!text.includes('overdue'))
})

test('overdue first, then upcoming, then undated', () => {
  const text = renderSection([
    item({ id: 'later', text: 'later', dueAt: NOW + 86_400_000 }),
    item({ id: 'over', text: 'over', dueAt: NOW - 3_600_000 }),
    item({ id: 'none', text: 'none' }),
  ], NOW)
  const over = text.indexOf('[over]')
  const later = text.indexOf('[later]')
  const none = text.indexOf('[none]')
  assert.ok(over > -1 && over < later && later < none, text)
  assert.match(text, /overdue since /)
  assert.match(text, /due /)
})

test('stability: time passing alone never changes the text', () => {
  const items = [item({ id: 'late', text: 'late', dueAt: NOW - 60_000 })]
  assert.equal(renderSection(items, NOW), renderSection(items, NOW + 600_000))
})

test('truncation: max items, max chars, and a mention of the rest', () => {
  const items = Array.from({ length: 10 }, (_, i) => item({ id: 't' + i, text: 'todo number ' + i }))
  const text = renderSection(items, NOW, { maxItems: 3 })
  assert.match(text, /\(7 more active items; call `todo` with action=list for the full list\.\)/)
  const long = renderSection([item({ text: 'x'.repeat(300) })], NOW, { maxChars: 20 })
  assert.ok(long.includes('…'))
})

test('untrusted item text cannot forge extra lines', () => {
  const text = renderSection([item({ text: 'first\n- [injected] fake\r\nsecond' })], NOW)
  const bullets = text.split('\n').filter((line) => line.startsWith('- '))
  assert.equal(bullets.length, 1)
})

test('zh wrapper language', () => {
  const text = renderSection([item()], NOW, { language: 'zh' })
  assert.match(text, /用户待办：未办 1 项/)
})

test('includeDone appends the done count', () => {
  const text = renderSection([item(), item({ done: true })], NOW, { includeDone: true })
  assert.match(text, /1 active, 1 done\./)
})