/**
 * The side panel's small pure pieces: the hand log never shows the deal
 * block (which lists every seat's hole cards), and chip amounts format in
 * dollars or big blinds.
 */
import { describe, it, expect } from 'vitest'
import { handLogView } from '../app/utils/handLogView'
import { formatChips } from '../app/utils/chipFormat'

describe('handLogView', () => {
  const log = [
    '--- DEAL ---',
    '  Hero (BTN): A♠ K♥ ← Hero',
    '  Fred (SB): 7♦ 2♣',
    '  Anders (BB): Q♠ Q♥',
    '--- PREFLOP ---',
    'Hero raises to $6',
    'Fred folds',
    'Anders calls $4',
    '--- FLOP: A♦ 10♦ 7♣ ---',
    'Anders checks',
    '--- TURN: 2♥ ---',
  ]

  it('never shows the deal block: no opponent hole cards reach the panel', () => {
    const view = handLogView(log)
    const text = JSON.stringify(view)
    expect(text).not.toContain('7♦ 2♣')
    expect(text).not.toContain('Q♠ Q♥')
    expect(text).not.toContain('DEAL')
    expect(view.every(e => !/^\s/.test(e.text))).toBe(true)
  })

  it('turns street markers into headers that carry their cards', () => {
    const view = handLogView(log)
    expect(view.filter(e => e.kind === 'street')).toEqual([
      { kind: 'street', text: 'Preflop', cards: undefined },
      { kind: 'street', text: 'Flop', cards: 'A♦ 10♦ 7♣' },
      { kind: 'street', text: 'Turn', cards: '2♥' },
    ])
  })

  it('keeps the actions in order', () => {
    expect(handLogView(log).filter(e => e.kind === 'action').map(e => e.text))
      .toEqual(['Hero raises to $6', 'Fred folds', 'Anders calls $4', 'Anders checks'])
  })
})

describe('formatChips', () => {
  it('dollars: whole, fractional, and thousands', () => {
    expect(formatChips(7)).toBe('$7')
    expect(formatChips(1.25)).toBe('$1.25')
    expect(formatChips(12500)).toBe('$12.5k')
  })
  it('big blinds, to one decimal', () => {
    expect(formatChips(200, 'bb', 2)).toBe('100 BB')
    expect(formatChips(7, 'bb', 2)).toBe('3.5 BB')
    expect(formatChips(1, 'bb', 3)).toBe('0.3 BB')
  })
  it('falls back to dollars without a big blind', () => {
    expect(formatChips(7, 'bb', 0)).toBe('$7')
  })
})
