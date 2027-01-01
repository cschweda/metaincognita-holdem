/**
 * The current hand's action log as the side panel shows it. The recorded log
 * opens with a deal block that lists every seat's hole cards (it is what the
 * replay and the export are built from); those lines never reach the panel.
 */
import { formatChips } from './chipFormat'

export interface HandLogEntry {
  kind: 'street' | 'action'
  text: string     // "Flop" or "Fred calls $2"
  cards?: string   // the cards a street marker dealt, display format
}

/** Whether `line` is the first bet of a street after the flop, which the log also writes as "raises to". */
export function opensBetting(log: readonly string[], line: string): boolean {
  if (!line.includes(' raises to ')) return false
  for (let i = log.lastIndexOf(line) - 1; i >= 0; i--) {
    const l = log[i]!
    if (typeof l !== 'string') continue
    if (l.startsWith('--- ')) return !l.startsWith('--- PREFLOP') && !l.startsWith('--- DEAL')
    if (l.includes(' raises to ') || l.includes(' goes ALL-IN ')) return false
  }
  return false
}

const STREET = /^--- (PREFLOP|FLOP|TURN|RIVER)(?::\s*(.*?))? ---$/

export function handLogView(log: readonly string[], fmt: (n: number) => string = formatChips): HandLogEntry[] {
  const out: HandLogEntry[] = []
  let betOpen = true // before the flop the blinds are the first bet
  for (const line of log) {
    if (typeof line !== 'string') continue // a stored log is untrusted
    if (/^\s/.test(line)) continue // deal block: "  Name (POS): cards"
    const m = line.match(STREET)
    if (m) {
      const name = m[1]!
      betOpen = name === 'PREFLOP'
      out.push({ kind: 'street', text: name[0] + name.slice(1).toLowerCase(), cards: m[2] || undefined })
      continue
    }
    if (line.startsWith('---')) continue // any other marker (the deal header)
    const named = betOpen || !/ raises to /.test(line) ? line : line.replace(' raises to ', ' bets ')
    if (/ raises to | goes ALL-IN /.test(line)) betOpen = true
    out.push({ kind: 'action', text: named.replace(/\$(\d+(?:\.\d+)?)/g, (_, n) => fmt(parseFloat(n))) })
  }
  return out
}
