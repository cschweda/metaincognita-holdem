/**
 * Session ids must not depend on a secure context: over plain HTTP at a
 * network address `crypto.randomUUID` is undefined, and calling it crashed
 * the page ("crypto.randomUUID is not a function").
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { newId } from '../app/utils/newId'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newId', () => {
  it('uses crypto.randomUUID where it exists', () => {
    expect(newId({ randomUUID: () => '11111111-1111-4111-8111-111111111111' })).toBe('11111111-1111-4111-8111-111111111111')
  })
  it('builds a v4 UUID from getRandomValues when randomUUID is missing (plain HTTP)', () => {
    const insecure = { getRandomValues: <T extends ArrayBufferView | null>(a: T) => globalThis.crypto.getRandomValues(a) }
    const ids = Array.from({ length: 50 }, () => newId(insecure))
    for (const id of ids) expect(id).toMatch(UUID_V4)
    expect(new Set(ids).size).toBe(50)
  })
  it('still returns a v4 UUID with no crypto object at all', () => {
    expect(newId({})).toMatch(UUID_V4)
  })
  it('nothing in the app calls crypto.randomUUID directly', () => {
    const src = readFileSync('app/composables/useSessionStats.ts', 'utf-8')
    expect(src).toContain('id: newId()')
    expect(src).not.toMatch(/id: crypto\.randomUUID\(\)/)
  })
})
