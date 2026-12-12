/**
 * Round 12, the table: a split pot is a split whatever the odd chip does,
 * every hand is turned up once the hand is over, auto-deal is off unless the
 * player turns it on, the setup screen keeps its start button on screen, and
 * side pots conserve chips under random stacks.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { calculateSidePots, awardPots, uncalledBet } from '../app/utils/sidePots'
import { mulberry32 } from '../app/utils/rng'
import type { Card } from '../app/utils/cards'

const SUITS: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const RANKS: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 }
const c = (s: string): Card => ({ rank: RANKS[s[0]!] ?? parseInt(s[0]!, 10), suit: SUITS[s[1]!]! })
const src = (p: string) => readFileSync(p, 'utf-8')

describe('a split pot is read from the hands, not from the amounts', () => {
  // The hand that showed it: the board is a wheel, both players play it
  const board = ['5h', '2d', '3d', '4h', 'Ah'].map(c)
  const players = [
    { id: 0, holeCards: [c('Qs'), c('3s')] as [Card, Card] },
    { id: 1, holeCards: [c('9d'), c('2s')] as [Card, Card] },
    { id: 2, holeCards: [c('7c'), c('7d')] as [Card, Card] },
  ]
  const contributors = [
    { id: 0, totalInvested: 2, folded: false, holeCards: players[0]!.holeCards },
    { id: 1, totalInvested: 2, folded: false, holeCards: players[1]!.holeCards },
    { id: 2, totalInvested: 1, folded: true, holeCards: players[2]!.holeCards },
  ]

  it('an odd pot splits unevenly, and both players are still named as sharing it', () => {
    const pots = calculateSidePots(contributors)
    const { awards, potWinners } = awardPots(pots, players, board, 0)
    expect([...awards.values()].reduce((a, b) => a + b, 0)).toBe(5)
    expect(awards.get(0)).not.toBe(awards.get(1))          // $3 and $2: the amounts differ
    expect(potWinners[0]!.tiedIds.slice().sort()).toEqual([0, 1])
  })

  it('the odd chip goes to the first tied player left of the button', () => {
    const pots = calculateSidePots(contributors)
    expect(awardPots(pots, players, board, 0).awards.get(1)).toBe(3)   // button on seat 0: seat 1 is first
    expect(awardPots(pots, players, board, 1).awards.get(0)).toBe(3)   // button on seat 1: seat 2 folded, seat 0 next
  })

  it('a pot with one winner names only that winner', () => {
    const { potWinners } = awardPots(calculateSidePots(contributors), [players[0]!, { id: 1, holeCards: [c('6s'), c('7s')] }, players[2]!], board, 0)
    expect(potWinners[0]!.tiedIds).toEqual([1])   // 7-high straight beats the wheel
    expect(potWinners[0]!.winnerId).toBe(1)
  })

  it('both table pages decide a split from tiedIds, and the banner says so', () => {
    const page = src('app/pages/index.vue')
    expect(page).toMatch(/const sharers = biggest && biggest\.tiedIds\.length > 1 \? biggest\.tiedIds : \[\]/)
    expect(page).toMatch(/gs\.heroWonHand\.value = sharers\.includes\(0\)/)
    expect(page).not.toMatch(/awardList\.filter\(a => a\.amount === maxAward\)/)
    expect(src('app/pages/replay.vue')).toMatch(/if \(biggest && biggest\.tiedIds\.includes\(0\)\) winnerId = 0/)
    // The replay's profit is the hero's share, not the whole pot
    expect(src('app/pages/replay.vue')).toMatch(/heroAward = awards\.get\(0\) \?\? 0/)
    expect(src('app/pages/replay.vue')).toMatch(/\? heroAward - gs\.heroTotalWagered\.value/)
    // The saved hand and the bots' tilt agree with the banner
    expect(page).toMatch(/const heroWon = winnerId === 0 \|\| splitSharers\.value\.includes\(0\)/)
    expect(page).toMatch(/const won = p\.id === winnerId \|\| splitSharers\.value\.includes\(p\.id\)/)
    expect(src('app/components/StatsPanel.vue')).toMatch(/winnerName\?\.startsWith\('Split:'\) \? 'SPLIT POT' : 'YOU WIN'/)
    // Each sharer is marked and shown their own part, not the whole pot
    expect(page).toMatch(/splitSharers\.value\.includes\(p\.id\)/)
    expect(page).toMatch(/won: handAwards\.value\[p\.id\]/)
    expect(page).toMatch(/handAwards\.value = Object\.fromEntries\(awards\)/)
    expect(src('app/components/StatsPanel.vue')).toMatch(/\+\$\{\{ sp\.won \?\? winAmount \?\? 0 \}\}/)
  })
})

describe('side pots conserve chips (random stacks, 4,000 hands)', () => {
  it('every chip invested is awarded or returned, nobody is paid from a pot they are not in, and a folded seat wins nothing', () => {
    const rng = mulberry32(20261212)
    const deck: Card[] = []
    for (const s of Object.values(SUITS)) for (let r = 2; r <= 14; r++) deck.push({ rank: r, suit: s })
    for (let n = 0; n < 4000; n++) {
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!] }
      const count = 2 + Math.floor(rng() * 7)
      const contributors = Array.from({ length: count }, (_, id) => ({
        id,
        totalInvested: rng() < 0.15 ? 0 : 1 + Math.floor(rng() * (rng() < 0.3 ? 400 : 40)),
        folded: rng() < 0.45,
        holeCards: [deck[id * 2]!, deck[id * 2 + 1]!] as [Card, Card],
      }))
      if (contributors.every(p => p.folded)) contributors[0]!.folded = false
      if (contributors.find(p => !p.folded)!.totalInvested === 0) contributors.find(p => !p.folded)!.totalInvested = 5
      // A player cannot fold after putting in more than everyone still in:
      // the biggest stake always belongs to a live hand
      const liveMax = Math.max(...contributors.filter(p => !p.folded).map(p => p.totalInvested))
      for (const p of contributors) if (p.folded) p.totalInvested = Math.min(p.totalInvested, liveMax)
      const board = deck.slice(30, 35)
      const invested = contributors.reduce((a, p) => a + p.totalInvested, 0)

      // The table returns an unmatched bet before the pots are built
      const back = uncalledBet(contributors)
      let returned = 0
      if (back) {
        const p = contributors.find(x => x.id === back.id)!
        expect(p.folded, 'an uncalled bet belongs to a player still in').toBe(false)
        expect(back.amount).toBeGreaterThan(0)
        expect(back.amount).toBeLessThanOrEqual(p.totalInvested)
        p.totalInvested -= back.amount
        returned = back.amount
        expect(uncalledBet(contributors), 'nothing is left to return afterwards').toBeNull()
      }

      const pots = calculateSidePots(contributors)
      const { awards, potWinners } = awardPots(pots, contributors, board, Math.floor(rng() * count))
      const awarded = [...awards.values()].reduce((a, b) => a + b, 0)
      expect(awarded + returned, `hand ${n}`).toBe(invested)
      for (const [pid, amount] of awards) {
        expect(amount).toBeGreaterThanOrEqual(0)
        if (amount > 0) expect(contributors[pid]!.folded, `hand ${n}: folded seat ${pid} was paid`).toBe(false)
      }
      for (const [i, w] of potWinners.entries()) {
        expect(w.tiedIds.length).toBeGreaterThan(0)
        for (const pid of w.tiedIds) expect(pots[i]!.eligible, `hand ${n}: pot ${i}`).toContain(pid)
      }
      // Nobody takes out more than everyone put in up to their own stake
      for (const [pid, amount] of awards) {
        const mine = contributors[pid]!.totalInvested
        const cap = contributors.reduce((a, p) => a + Math.min(p.totalInvested, mine), 0)
        expect(amount, `hand ${n}: seat ${pid}`).toBeLessThanOrEqual(cap)
      }
    }
  })
})

describe('the finished hand stays on the table to be studied', () => {
  const seat = src('app/components/PlayerSeat.vue')
  const page = src('app/pages/index.vue')

  it('a folded seat turns its cards up only once the hand is over, and only if it was dealt in', () => {
    expect(seat).toMatch(/const shownFolded = computed\(\(\) => props\.folded && props\.revealFolded && !!props\.holeCards\)/)
    expect(seat).toMatch(/<template v-if="holeCards && shownFolded">[\s\S]*?face-up[\s\S]*?Folded<\/span>/)
    expect(page).toMatch(/:reveal-folded="gs\.street\.value === 'showdown'"/)
  })
  it('a hand that folded is see-through beside the ones that stayed, the hero\'s included', () => {
    const shown = seat.slice(seat.indexOf('<template v-if="holeCards && shownFolded">'), seat.indexOf('<template v-else-if="holeCards && !folded">'))
    expect(shown).toMatch(/class="flex opacity-55" data-testid="folded-cards"/)
    expect(shown).not.toMatch(/v-if="!isHero"/)                  // no exception for the hero's seat
    const live = seat.slice(seat.indexOf('<template v-else-if="holeCards && !folded">'), seat.indexOf('<template v-else>'))
    expect(live).not.toMatch(/opacity-/)                          // hands still in are solid
  })
  it('during the hand a folded seat still shows nothing', () => {
    // revealFolded defaults to off, and the page ties it to the hand being over
    expect(seat).toMatch(/revealFolded\?: boolean/)
    expect(seat).not.toMatch(/revealFolded: true/)
    expect((page.match(/reveal-folded/g) ?? []).length).toBe(1)
  })
  it('a folded bot cannot be peeked at mid-hand', () => {
    expect(page).toMatch(/:peekable="!gs\.playerStates\.value\[seatIndex\]\.isHero && !gs\.playerStates\.value\[seatIndex\]\.folded"/)
  })
  it('auto-deal is off unless the player has turned it on', () => {
    expect(page).toMatch(/const autoDeal = ref\(loadSetting\('holdem-auto-deal'\) === 'on'\)/)
  })
  it('the switch is offered beside the deal button, with its state in words and its key', () => {
    const i = page.indexOf('Deal Next Hand')
    expect(i).toBeGreaterThan(-1)
    const after = page.slice(i, i + 1900)
    expect(after).toMatch(/role="switch"[\s\S]*?:aria-checked="autoDeal"[\s\S]*?aria-label="Auto-deal"/)
    expect(after).toMatch(/Auto-deal \{\{ autoDeal \? 'on' : 'off' \}\}/)
    expect(after).toMatch(/study the table, then deal/)
  })
})

describe('the setup screen fits a wide window', () => {
  const setup = src('app/components/SetupScreen.vue')
  it('lays the table and the options out in two columns from the lg breakpoint', () => {
    expect(setup).toMatch(/class="grid gap-6 lg:grid-cols-2 lg:gap-8 lg:items-start"/)
    expect(setup).toMatch(/max-w-2xl lg:max-w-6xl/)
  })
  it('keeps the start button at the bottom of the window', () => {
    expect(setup).toMatch(/<div class="sticky bottom-0 [^"]*">\s*<UButton[\s\S]*?Deal Me In/)
  })
  it('still has one start button and every option', () => {
    expect((setup.match(/Deal Me In/g) ?? []).length).toBe(1)
    for (const label of ['Your Name', 'Stake Level', 'Your Table', 'Live Commentary', 'Bots Remember You', 'Show Bot Thinking', 'Advanced: Bot Configuration']) {
      expect(setup, label).toContain(label)
    }
  })
})
