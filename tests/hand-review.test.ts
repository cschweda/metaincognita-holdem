/**
 * Hand review (utils/handReview.ts, pages/replay-hand.vue): the saved hand
 * as a reader sees it. Titles in plain words, the street-by-street breakdown
 * with the pot going into each street, filters, stars, and a stored session
 * that is never trusted.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import {
  readStoredSession, readStars, starKey, handTitle, buildHandReview, matchesFilter, heroPlayed, coachDiffers,
  readDisplayCards, REVIEW_FILTERS, BIG_POT_BB,
} from '../app/utils/handReview'
import type { ReviewHand } from '../app/utils/handReview'
import { gradeDecision } from '../app/utils/coach'

const STAKE = { sb: 1, bb: 2 }
const seat = (name: string, position: string, holeCards: string, folded: boolean, isHero = false, i = 0) =>
  ({ name, position, holeCards, folded, isHero, chips: 200, seatIndex: i })

// Heads-up, raised before the flop, check-raised on it, checked down: the hero wins at showdown
const showdownWin: ReviewHand = {
  handNumber: 3, holeCards: 'A♥ K♦', board: 'A♠ 10♦ 7♣ 2♥ 9♠', result: 'won', profit: 30, position: 'D/SB', potSize: 60,
  players: [seat('Hero', 'D/SB', 'A♥ K♦', false, true, 0), seat('Villain', 'BB', 'Q♠ Q♦', false, false, 1)],
  winnerName: 'Hero',
  actions: ['--- DEAL ---', '  Hero (D/SB): A♥ K♦ ← Hero', '  Villain (BB): Q♠ Q♦', '--- PREFLOP ---',
    'Hero raises to $6', 'Villain calls $4', '--- FLOP: A♠ 10♦ 7♣ ---', 'Villain checks', 'Hero raises to $8',
    'Villain raises to $24', 'Hero calls $16', '--- TURN: 2♥ ---', 'Villain checks', 'Hero checks',
    '--- RIVER: 9♠ ---', 'Villain checks', 'Hero checks'],
}
// Four-handed: the hero opens the cutoff and everyone folds
const steal: ReviewHand = {
  handNumber: 4, holeCards: 'A♥ K♦', board: '', result: 'won', profit: 3, position: 'CO', potSize: 9,
  players: [seat('Hero', 'CO', 'A♥ K♦', false, true, 0), seat('Ann', 'BTN', '7♣ 2♦', true, false, 1), seat('Bob', 'SB', '9♣ 4♦', true, false, 2), seat('Cy', 'BB', 'J♣ 3♦', true, false, 3)],
  winnerName: 'Hero',
  actions: ['--- DEAL ---', '  Hero (CO): A♥ K♦ ← Hero', '--- PREFLOP ---', 'Hero raises to $6', 'Ann folds', 'Bob folds', 'Cy folds'],
}
// The hero folds the big blind to a raise
const blindFold: ReviewHand = {
  ...steal, handNumber: 5, holeCards: 'J♣ 3♦', result: 'folded', profit: -2, position: 'BB', potSize: 9, winnerName: 'Ann',
  players: [seat('Ann', 'CO', 'A♥ K♦', false, false, 0), seat('Bob', 'BTN', '7♣ 2♦', true, false, 1), seat('Cy', 'SB', '9♣ 4♦', true, false, 2), seat('Hero', 'BB', 'J♣ 3♦', true, true, 3)],
  actions: ['--- DEAL ---', '--- PREFLOP ---', 'Ann raises to $6', 'Bob folds', 'Cy folds', 'Hero folds'],
}
// The hero calls before the flop and folds to a bet on the turn
const turnFold: ReviewHand = {
  handNumber: 6, holeCards: 'Q♠ Q♦', board: 'A♠ 10♦ 7♣ 2♥', result: 'folded', profit: -14, position: 'BB', potSize: 44,
  players: [seat('Villain', 'D/SB', 'A♥ K♦', false, false, 0), seat('Hero', 'BB', 'Q♠ Q♦', true, true, 1)],
  winnerName: 'Villain',
  actions: ['--- DEAL ---', '--- PREFLOP ---', 'Villain raises to $6', 'Hero calls $4', '--- FLOP: A♠ 10♦ 7♣ ---',
    'Hero checks', 'Villain raises to $8', 'Hero calls $8', '--- TURN: 2♥ ---', 'Hero checks', 'Villain raises to $16', 'Hero folds'],
}
const showdownLoss: ReviewHand = {
  ...showdownWin, handNumber: 7, holeCards: 'Q♠ Q♦', result: 'lost', profit: -30, position: 'BB', winnerName: 'Villain',
  players: [seat('Villain', 'D/SB', 'A♥ K♦', false, false, 0), seat('Hero', 'BB', 'Q♠ Q♦', false, true, 1)],
  actions: showdownWin.actions.map(a => a.replace(/\bHero\b/g, '@').replace(/\bVillain\b/g, 'Hero').replace(/@/g, 'Villain')),
}
const ctx = { bb: 2, starred: () => false }

describe('titles say what happened, in plain words', () => {
  it('a showdown win names the amount and the hand', () => {
    expect(handTitle(showdownWin)).toBe('Won $30 at showdown with Top Pair, K-kicker')
  })
  it('a pot taken without a showdown says so', () => {
    expect(handTitle(steal)).toBe('Won $3 without a showdown')
  })
  it('a fold names the street and what it cost', () => {
    expect(handTitle(blindFold)).toBe('Folded before the flop, $2 in')
    expect(handTitle(turnFold)).toBe('Folded on the turn, $14 in')
    expect(handTitle({ ...blindFold, profit: 0 })).toBe('Folded before the flop')
  })
  it('a showdown loss names the hand and who won', () => {
    expect(handTitle(showdownLoss)).toMatch(/^Lost \$30 at showdown with .* to Villain$/)
  })
  it('a split is called a split, never a win of the whole pot', () => {
    expect(handTitle({ ...showdownWin, profit: 0, winnerName: 'Split: Hero & Villain' })).toMatch(/^Split the pot/)
  })
  it('two bots splitting a pot the hero is not in is not the hero\'s split', () => {
    // the hero took the main pot; the bots tied for the side pot
    expect(handTitle({ ...showdownWin, profit: 12, winnerName: 'Split: Villain & Other' })).toMatch(/^Won \$12 at showdown/)
    expect(handTitle({ ...showdownLoss, winnerName: 'Split: Villain & Other' })).toMatch(/^Lost \$30 at showdown with [^:]*$/)
  })
  it('a hero whose own name begins "Split: " still wins outright', () => {
    const named = { ...showdownWin, winnerName: 'Split: ha', players: [{ ...showdownWin.players[0]!, name: 'Split: ha' }, showdownWin.players[1]!] }
    expect(handTitle(named)).toMatch(/^Won \$30/)
  })
  it('a pot won on a hand that lost money overall says both', () => {
    expect(handTitle({ ...showdownWin, profit: -40 })).toMatch(/^Won a pot, \$40 down on the hand/)
  })
  it('never prints a minus sign or NaN in the amount', () => {
    for (const h of [showdownWin, steal, blindFold, turnFold, showdownLoss]) expect(handTitle(h)).not.toMatch(/-\$|−|NaN|undefined/)
  })
})

describe('street by street', () => {
  const r = buildHandReview(showdownWin, STAKE)!
  it('every street is there, in order, with its cards', () => {
    expect(r.streets.map(s => s.label)).toEqual(['Preflop', 'Flop', 'Turn', 'River'])
    expect(r.streets.map(s => s.newCards.length)).toEqual([0, 3, 1, 1])
    expect(r.streets.map(s => s.board.length)).toEqual([0, 3, 4, 5])
  })
  it('the pot going into each street is the chips put in before it', () => {
    expect(r.streets.map(s => s.potBefore)).toEqual([0, 12, 60, 60])
    expect(r.streets.map(s => s.potAfter)).toEqual([12, 60, 60, 60])
    expect(r.totalPot).toBe(60)
  })
  it('a raise adds only the difference to what the player already had in', () => {
    // Flop: bet 8, raised to 24 (adds 24), called 16 → 48 on the street
    const flop = r.streets[1]!
    expect(flop.potAfter - flop.potBefore).toBe(48)
    expect(flop.actions.map(a => `${a.player} ${a.text}`)).toEqual(['Villain checks', 'Hero bet $8', 'Villain raises to $24', 'Hero call $16'])
  })
  it('the blinds are posted in the preflop street', () => {
    expect(r.streets[0]!.actions.slice(0, 2).map(a => a.kind)).toEqual(['sb', 'bb'])
  })
  it('the hero\'s lines are marked and read after "You"', () => {
    const mine = r.streets.flatMap(s => s.actions).filter(a => a.isHero)
    expect(mine.length).toBe(6)
    for (const a of mine) expect(a.text).toMatch(/^(post|raise|bet|call|check|fold|are)\b/)
    for (const a of r.streets.flatMap(s => s.actions).filter(a => !a.isHero)) expect(a.text).toMatch(/^(posts|raises|bets|calls|checks|folds|is)\b/)
  })
  it('the players still in are counted as each street begins', () => {
    const four = buildHandReview({ ...turnFold, handNumber: 9 }, STAKE)!
    expect(four.streets.map(s => s.playersIn)).toEqual([2, 2, 2])
  })
  it('who showed what, and who was paid', () => {
    expect(r.players.map(p => [p.name, p.isHero, p.folded, p.won])).toEqual([['Hero', true, false, 60], ['Villain', false, false, 0]])
    expect(r.players[0]!.hand).toBe('Top Pair, K-kicker')
  })
  it('a bet only partly called: the unmatched part leaves the pot before the next street', () => {
    // Hero shoves 200 before the flop, the villain has 80 and calls all-in: 160 in the middle, 120 back
    const shove: ReviewHand = {
      ...showdownWin, handNumber: 20, potSize: 160, profit: 80,
      players: [seat('Hero', 'D/SB', 'A♥ K♦', false, true, 0), { ...seat('Villain', 'BB', 'Q♠ Q♦', false, false, 1), chips: 80 }],
      actions: ['--- DEAL ---', '--- PREFLOP ---', 'Hero goes ALL-IN $200', 'Villain calls $78',
        '--- FLOP: A♠ 10♦ 7♣ ---', '--- TURN: 2♥ ---', '--- RIVER: 9♠ ---'],
    }
    const rv = buildHandReview(shove, STAKE)!
    expect(rv.streets[0]!.returned).toBe(120)
    expect(rv.streets.map(s => s.potBefore)).toEqual([0, 160, 160, 160])
    expect(rv.streets[rv.streets.length - 1]!.potAfter).toBe(rv.totalPot)
    expect(rv.returned).toEqual([{ player: 'Hero', amount: 120 }])
    // both are marked all-in, and the streets with no betting are there with their cards
    const pre = rv.streets[0]!.actions
    expect(pre.filter(a => a.allIn).map(a => a.player)).toEqual(['Hero', 'Villain'])
    expect(pre.find(a => a.player === 'Villain' && a.kind === 'call')!.text).toBe('calls $78, all-in')
    expect(rv.streets.slice(1).every(s => s.actions.length === 0 && s.newCards.length > 0)).toBe(true)
  })
  it('three-way: a flop bet called only by a short stack returns the difference', () => {
    const three: ReviewHand = {
      handNumber: 21, holeCards: 'A♥ K♦', board: 'A♠ 10♦ 7♣ 2♥ 9♠', result: 'won', profit: 26, position: 'BTN', potSize: 58,
      players: [seat('Hero', 'BTN', 'A♥ K♦', false, true, 0), { ...seat('Shorty', 'SB', 'Q♠ Q♦', false, false, 1), chips: 26 }, seat('Cy', 'BB', '7♥ 2♣', true, false, 2)],
      winnerName: 'Hero',
      actions: ['--- DEAL ---', '--- PREFLOP ---', 'Hero raises to $6', 'Shorty calls $5', 'Cy calls $4',
        '--- FLOP: A♠ 10♦ 7♣ ---', 'Shorty checks', 'Cy checks', 'Hero raises to $50', 'Shorty calls $20', 'Cy folds',
        '--- TURN: 2♥ ---', '--- RIVER: 9♠ ---'],
    }
    const rv = buildHandReview(three, STAKE)!
    expect(rv.streets.map(s => s.potBefore)).toEqual([0, 18, 58, 58])
    expect(rv.streets[1]!.returned).toBe(30)
    expect(rv.totalPot).toBe(58)
  })
  it('the replay text deals every seat in, so folded hands are face up there too', () => {
    const rv = buildHandReview(steal, STAKE)!
    expect(rv.parsed.players.every(p => p.holeCards !== null)).toBe(true)
  })
  it('an uncalled bet is returned, not counted in the pot', () => {
    const s = buildHandReview(steal, STAKE)!
    expect(s.returned).toEqual([{ player: 'Hero', amount: 4 }])
    expect(s.totalPot).toBe(5)                       // blinds 3 + the 2 of the raise that was matched
    expect(s.players.find(p => p.isHero)!.won).toBe(5)
    expect(s.streets.length).toBe(1)
  })
  it('the same numbers as the export it is built from', () => {
    expect(r.text).toContain('Total pot $60')
    expect(r.parsed.totalPot).toBe(r.totalPot)
    expect(r.parsed.winners.reduce((a, w) => a + w.amount, 0)).toBe(60)
  })
  it('chips are conserved across the breakdown for every fixture', () => {
    for (const h of [showdownWin, steal, blindFold, turnFold, showdownLoss]) {
      const rv = buildHandReview(h, STAKE)!
      const final = rv.streets[rv.streets.length - 1]!.potAfter
      const back = rv.returned.reduce((a, x) => a + x.amount, 0)
      const paid = rv.players.reduce((a, p) => a + p.won, 0)
      expect(final, `hand ${h.handNumber}`).toBe(paid)
      // what the streets returned is what the export says was returned
      expect(rv.streets.reduce((a, s) => a + s.returned, 0), `hand ${h.handNumber}`).toBe(back)
      expect(paid, `hand ${h.handNumber}`).toBe(rv.totalPot)
    }
  })
  it('a hand that cannot be rebuilt gives null instead of throwing', () => {
    expect(buildHandReview({ ...showdownWin, players: [] }, STAKE)).toBeNull()
    expect(() => buildHandReview({ ...showdownWin, actions: ['garbage', '--- FLOP: zz ---'] }, STAKE)).not.toThrow()
  })
})

describe('filters', () => {
  it('"played" is chips put in by choice: a blind folded is not, a call is', () => {
    expect(heroPlayed(blindFold)).toBe(false)
    expect(heroPlayed(turnFold)).toBe(true)
    expect(heroPlayed(steal)).toBe(true)
    // a big blind who checks and sees a flop played the hand
    const freeFlop: ReviewHand = { ...turnFold, actions: ['--- PREFLOP ---', 'Villain calls $1', 'Hero checks', '--- FLOP: A♠ 10♦ 7♣ ---', 'Hero checks', 'Villain raises to $4', 'Hero folds'], board: 'A♠ 10♦ 7♣', profit: -2 }
    expect(heroPlayed(freeFlop)).toBe(true)
  })
  it('each filter keeps what its name says', () => {
    const hands = [showdownWin, steal, blindFold, turnFold, showdownLoss]
    const pick = (f: Parameters<typeof matchesFilter>[1]) => hands.filter(h => matchesFilter(h, f, ctx)).map(h => h.handNumber)
    expect(pick('all')).toEqual([3, 4, 5, 6, 7])
    expect(pick('played')).toEqual([3, 4, 6, 7])
    expect(pick('won')).toEqual([3, 4])
    expect(pick('lost')).toEqual([6, 7])              // the folded blind is not a hand played and lost
    expect(pick('showdown')).toEqual([3, 7])
    expect(pick('big')).toEqual([3, 6, 7])            // 20 big blinds = $40
    expect(BIG_POT_BB).toBe(20)
  })
  it('a hand\'s own blinds decide "big pot" when it recorded them', () => {
    expect(matchesFilter({ ...steal, potSize: 30, bb: 1 }, 'big', ctx)).toBe(true)
    expect(matchesFilter({ ...steal, potSize: 30 }, 'big', ctx)).toBe(false)
  })
  it('"coach differed" needs a decision the coach would have played differently', () => {
    const note = (grade: 'match' | 'close' | 'differs') => ({ street: 'flop', grade, played: 'You called $6', advised: 'fold', text: 'x' })
    expect(coachDiffers({ ...steal, coach: [note('match'), note('close')] })).toBe(0)
    expect(matchesFilter({ ...steal, coach: [note('match'), note('differs')] }, 'coach', ctx)).toBe(true)
    expect(matchesFilter(steal, 'coach', ctx)).toBe(false)
  })
  it('"starred" asks the caller', () => {
    expect(matchesFilter(steal, 'starred', { bb: 2, starred: h => h.handNumber === 4 })).toBe(true)
    expect(matchesFilter(blindFold, 'starred', { bb: 2, starred: h => h.handNumber === 4 })).toBe(false)
  })
  it('every filter has a label and a hint', () => {
    expect(REVIEW_FILTERS.map(f => f.id)).toEqual(['all', 'played', 'won', 'lost', 'showdown', 'big', 'coach', 'starred'])
    for (const f of REVIEW_FILTERS) { expect(f.label.length).toBeGreaterThan(1); expect(f.hint.length).toBeGreaterThan(5) }
  })
})

describe('the stored session is not trusted', () => {
  const good = { id: 'abc', stakeLevel: 3, startedAt: '2026-12-12T00:00:00Z', hands: [showdownWin, steal] }
  it('reads a real session', () => {
    const s = readStoredSession(JSON.stringify(good))!
    expect(s.id).toBe('abc')
    expect(s.hands.map(h => h.handNumber)).toEqual([3, 4])
  })
  it('nothing, bad JSON, or the wrong shape is no session', () => {
    for (const raw of [null, undefined, '', '{', 'null', '42', '"x"', '[]', '{"hands":5}', '{"hands":null}']) {
      expect(readStoredSession(raw as any), String(raw)).toBeNull()
    }
  })
  it('drops hands it could not review, keeps the rest', () => {
    const s = readStoredSession(JSON.stringify({ hands: [
      null, 5, 'x', {}, { handNumber: 'a' },
      { ...showdownWin, players: 'nope' },
      { ...showdownWin, actions: null },
      { ...showdownWin, result: 'exploded' },
      { ...showdownWin, players: [showdownWin.players[0]] },
      { ...showdownWin, handNumber: 11, actions: [1, null, 'Hero folds'], profit: 'lots', potSize: null, board: 7, winnerName: {}, coach: 'x' },
    ] }))!
    expect(s.hands.map(h => h.handNumber)).toEqual([11])
    expect(s.hands[0]).toMatchObject({ actions: ['Hero folds'], profit: 0, potSize: 0, board: '', winnerName: undefined, coach: undefined })
    expect(s.id).toBe('session')
    expect(s.stakeLevel).toBe(3)
  })
  it('a tampered hand never throws further down', () => {
    const s = readStoredSession(JSON.stringify({ hands: [
      { ...showdownWin, handNumber: 12, holeCards: '<img src=x onerror=alert(1)>', board: '$$$ ???', actions: ['--- FLOP: <b> ---', 'x'.repeat(5000)] },
      { ...showdownWin, handNumber: 13, players: [{ name: '.*', position: 3, holeCards: '', folded: false, isHero: true }, { name: 'B', holeCards: 'x', folded: true, isHero: false }] },
    ] }))!
    for (const h of s.hands) {
      expect(() => handTitle(h)).not.toThrow()
      expect(() => buildHandReview(h, STAKE)).not.toThrow()
      for (const f of REVIEW_FILTERS) expect(() => matchesFilter(h, f.id, ctx)).not.toThrow()
    }
    expect(s.hands[1]!.players[0]!.position).toBe('')
  })
  it('coach notes are kept only when well-formed, and capped', () => {
    const s = readStoredSession(JSON.stringify({ hands: [{ ...showdownWin, coach: [
      { street: 'flop', grade: 'differs', played: 'You called $6', advised: 'fold', text: 'The coach would fold.' },
      { street: 'flop', grade: 'brilliant', played: 'x', advised: 'y', text: 'z' },
      { street: 'flop', grade: 'match', played: 5, advised: 'y', text: 'z' },
      null,
      { street: 'turn', grade: 'match', played: 'p'.repeat(500), advised: 'a', text: 't'.repeat(900) },
    ] }] }))!
    const notes = s.hands[0]!.coach!
    expect(notes.map(n => n.grade)).toEqual(['differs', 'match'])
    expect(notes[1]!.played.length).toBe(80)
    expect(notes[1]!.text.length).toBe(200)
  })
})

describe('stars', () => {
  it('are "session:hand" strings; anything else is dropped', () => {
    expect([...readStars(JSON.stringify(['abc:3', 'abc:4']))]).toEqual(['abc:3', 'abc:4'])
    expect(starKey('abc', 3)).toBe('abc:3')
    for (const raw of [null, '', '{', '{}', '5', '"abc:3"']) expect(readStars(raw as any).size, String(raw)).toBe(0)
    expect([...readStars(JSON.stringify(['abc:3', 7, null, 'no-colon', 'a:b', '<script>:1', 'x'.repeat(80) + ':1', 'ok_id-2:15']))]).toEqual(['abc:3', 'ok_id-2:15'])
  })
})

describe('reading cards back from display text', () => {
  it('reads every rank and suit, and drops what it cannot read', () => {
    expect(readDisplayCards('A♥ 10♦ 2♣ K♠')).toEqual([
      { rank: 14, suit: 'hearts' }, { rank: 10, suit: 'diamonds' }, { rank: 2, suit: 'clubs' }, { rank: 13, suit: 'spades' },
    ])
    expect(readDisplayCards('')).toEqual([])
    expect(readDisplayCards('?? 1♥ Z♠ ♥ 11♦')).toEqual([])
  })
})

describe('coach notes are saved in dollars', () => {
  it('the default formatter is dollars; a big-blind formatter changes the display copy only', () => {
    const advice = { action: 'RAISE', verb: 'raise to', raiseTo: 18, isAllIn: false, mix: [{ action: 'RAISE', pct: 100 }] } as any
    const inBB = gradeDecision(advice, { type: 'raise', amount: 6 }, n => `${n / 2}bb`)
    const saved = gradeDecision(advice, { type: 'raise', amount: 6 })
    expect(inBB.played).toBe('You raised to 3bb')
    expect(saved.played).toBe('You raised to $6')
    expect(saved.text).toMatch(/\$18/)
    expect(saved.text).not.toMatch(/bb/)
  })
})

describe('the page', () => {
  const page = readFileSync('app/pages/replay-hand.vue', 'utf-8')
  const table = readFileSync('app/pages/index.vue', 'utf-8')
  it('opens on the session\'s hands, with the paste as the second tab', () => {
    expect(page).toMatch(/const tab = ref<'session' \| 'paste'>\('session'\)/)
    expect(page).toMatch(/\{ id: 'session', label: 'This session' \}, \{ id: 'paste', label: 'Paste a hand history' \}/)
    expect(page).toMatch(/if \(!reviewSession\.value\?\.hands\.length\) tab\.value = 'paste'/)
  })
  it('reads the session through the guarded reader, never JSON.parse on its own', () => {
    expect(page).toMatch(/reviewSession\.value = readStoredSession\(raw\)/)
    expect(page).not.toMatch(/JSON\.parse/)
    expect(page).not.toMatch(/v-html/)
  })
  it('any hand of the session can be replayed, and Prev/Next walk the list being shown', () => {
    expect(page).toMatch(/for \(const x of shownHands\.value\)/)
    expect(page).toMatch(/@click="replaySessionHand\(h\)"/)
    expect(page).toMatch(/viewingFrom\.value = 'session'/)
    expect(page).toMatch(/tab\.value = viewingFrom\.value/)
  })
  it('?n= opens only a hand that exists', () => {
    expect(page).toMatch(/Number\.isInteger\(n\) && n > 0 && reviewSession\.value\?\.hands\.some\(h => h\.handNumber === n\)/)
  })
  it('controls say what they are: tabs, pressed filters and stars, expanded rows', () => {
    expect(page).toMatch(/role="tablist"/)
    expect(page).toMatch(/:aria-selected="tab === t\.id"/)
    expect(page).toMatch(/:aria-pressed="filter === f\.id"/)
    expect(page).toMatch(/:aria-pressed="isStarred\(h\)"/)
    expect(page).toMatch(/:aria-expanded="openHand === h\.handNumber"/)
  })
  it('the table saves the coach\'s verdicts with the hand and links to its review', () => {
    // saved in dollars whatever unit the table shows (r.saved), so the review reads in one unit
    expect(table).toMatch(/coach: coach\.reviews\.value\.map\(r => \(\{ street: r\.street, grade: r\.grade, played: r\.saved\.played, advised: r\.saved\.advised, text: r\.saved\.text \}\)\)/)
    expect(readFileSync('app/composables/useTableCoach.ts', 'utf-8')).toMatch(/saved: gradeDecision\(a, decision\),/)
    expect(table).toMatch(/:to="`\/replay-hand\?n=\$\{session\.handsPlayed\}`"/)
    expect(table).toMatch(/v-if="gs\.street\.value === 'showdown' && session\.handsPlayed > 0"/)
  })
})
