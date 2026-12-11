/**
 * The current hand's action log as the side panel shows it. The recorded log
 * opens with a deal block that lists every seat's hole cards (it is what the
 * replay and the export are built from); those lines never reach the panel.
 */
export interface HandLogEntry {
  kind: 'street' | 'action'
  text: string     // "Flop" or "Fred calls $2"
  cards?: string   // the cards a street marker dealt, display format
}

const STREET = /^--- (PREFLOP|FLOP|TURN|RIVER)(?::\s*(.*?))? ---$/

export function handLogView(log: readonly string[]): HandLogEntry[] {
  const out: HandLogEntry[] = []
  for (const line of log) {
    if (typeof line !== 'string') continue // a stored log is untrusted
    if (/^\s/.test(line)) continue // deal block: "  Name (POS): cards"
    const m = line.match(STREET)
    if (m) {
      const name = m[1]!
      out.push({ kind: 'street', text: name[0] + name.slice(1).toLowerCase(), cards: m[2] || undefined })
      continue
    }
    if (line.startsWith('---')) continue // any other marker (the deal header)
    out.push({ kind: 'action', text: line })
  }
  return out
}
