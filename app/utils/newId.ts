/**
 * A random id (UUID v4) for a session. `crypto.randomUUID` exists only in a
 * secure context: HTTPS, or localhost. Opened over plain HTTP at a network
 * address (the dev server from another computer on the LAN), it is undefined,
 * and calling it took the whole page down with "crypto.randomUUID is not a
 * function". `crypto.getRandomValues` has no such restriction, so the id is
 * built from that when randomUUID is missing.
 */
export function newId(c: Partial<Pick<Crypto, 'randomUUID' | 'getRandomValues'>> | undefined = globalThis.crypto): string {
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const b = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6]! & 0x0f) | 0x40 // version 4
  b[8] = (b[8]! & 0x3f) | 0x80 // RFC 4122 variant
  const h = [...b].map(x => x.toString(16).padStart(2, '0'))
  return `${h.slice(0, 4).join('')}-${h.slice(4, 6).join('')}-${h.slice(6, 8).join('')}-${h.slice(8, 10).join('')}-${h.slice(10).join('')}`
}
