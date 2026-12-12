/**
 * Side pot calculation for multi-way all-in scenarios.
 *
 * When players are all-in for different amounts, the pot is split into
 * buckets. Each bucket has a set of eligible players (those who contributed
 * enough to compete for that portion). The best hand among eligible players
 * wins each bucket.
 */
import type { Card } from './cards'
import { rank7 } from './handAnalysis'

export interface PotContributor {
  id: number
  totalInvested: number  // total chips put in this hand (blinds + all bets)
  folded: boolean
  holeCards: [Card, Card] | null
}

export interface SidePot {
  amount: number
  eligible: number[]  // player IDs who can win this pot
}

/**
 * Calculate main pot and side pots from player contributions.
 * Returns pots ordered from main pot (everyone eligible) to
 * smallest side pot (fewest eligible).
 */
export function calculateSidePots(contributors: PotContributor[]): SidePot[] {
  // Only consider non-folded players for pot eligibility,
  // but ALL players' investments contribute to pot sizes
  const active = contributors.filter(c => !c.folded)
  if (active.length === 0) return []

  // Get unique investment levels from non-folded players, sorted ascending
  const investLevels = [...new Set(active.map(c => c.totalInvested))].sort((a, b) => a - b)

  const pots: SidePot[] = []
  let prevLevel = 0

  for (const level of investLevels) {
    const increment = level - prevLevel
    if (increment <= 0) continue

    // Every contributor — folded or not — pays into this slice up to what
    // they actually invested. A folded blind smaller than the level still
    // counts for the part it covers (counting only players who reached the
    // level made those chips vanish from the table).
    let amount = 0
    for (const c of contributors) {
      amount += Math.min(c.totalInvested, level) - Math.min(c.totalInvested, prevLevel)
    }

    // Only non-folded players who invested at least this level are eligible to win
    const eligible = active
      .filter(c => c.totalInvested >= level)
      .map(c => c.id)

    if (amount > 0 && eligible.length > 0) {
      pots.push({ amount, eligible })
    }

    prevLevel = level
  }

  // Dead money above the highest live level (a player who folded after
  // putting in more than anyone still in) belongs to the last pot.
  const last = pots[pots.length - 1]
  if (last) {
    for (const c of contributors) last.amount += Math.max(0, c.totalInvested - prevLevel)
  }

  return pots
}

/**
 * The part of the biggest bet that nobody matched. It was never at risk, so
 * it goes back to the bettor and is not part of the pot: a $854 shove into a
 * $346 stack is a $692 pot, not $1200 with a "+$1200" win.
 *
 * Returns the player and the amount, or null when every chip was matched.
 * Only a player still in the hand can have an uncalled bet (chips a folded
 * player put in beyond everyone else are dead money and stay in the pot).
 */
export function uncalledBet(contributors: readonly Pick<PotContributor, 'id' | 'totalInvested' | 'folded'>[]): { id: number; amount: number } | null {
  if (contributors.length < 2) return null
  const sorted = [...contributors].sort((a, b) => b.totalInvested - a.totalInvested)
  const top = sorted[0]!
  const next = sorted[1]!
  const amount = top.totalInvested - next.totalInvested
  if (top.folded || !(amount > 0)) return null
  return { id: top.id, amount }
}

/**
 * The smallest chip in play at a table with this big blind: a quarter at
 * $0.25/$0.50, a half where the small blind is $0.50 or $2.50, a dollar
 * otherwise. Bets and split pots are whole numbers of it.
 */
export function chipUnitFor(bb: number): number {
  if (Number.isInteger(bb / 2)) return 1
  return Number.isInteger(bb) ? 0.5 : 0.25
}

/** An amount to the nearest chip. */
export function roundToChip(amount: number, chipUnit: number): number {
  return chipUnit === 1 ? Math.round(amount) : Math.round(amount / chipUnit) * chipUnit
}

/**
 * Determine winners for each pot and return chip awards.
 * Returns a map of playerId → chips won.
 */
export function awardPots(
  pots: SidePot[],
  players: { id: number; holeCards: [Card, Card] | null }[],
  community: Card[],
  buttonSeat?: number,
  chipUnit: number = 1,
): { awards: Map<number, number>; potWinners: { potAmount: number; winnerId: number; tiedIds: number[]; winnerName?: string }[] } {
  const awards = new Map<number, number>()
  // tiedIds: everyone who shares the pot (one id when it is not split). The
  // amounts cannot say this: an odd chip makes the shares of a split unequal.
  const potWinners: { potAmount: number; winnerId: number; tiedIds: number[] }[] = []

  for (const pot of pots) {
    // Find best hand among eligible players (rank7: integer strength, equal ⇔ tie)
    let bestVal = -1
    let bestId = -1
    const tiedIds: number[] = []

    for (const pid of pot.eligible) {
      const player = players.find(p => p.id === pid)
      if (!player?.holeCards) continue

      const val = rank7([...player.holeCards, ...community])

      if (val > bestVal) {
        bestVal = val
        bestId = pid
        tiedIds.length = 0
        tiedIds.push(pid)
      } else if (val === bestVal) {
        tiedIds.push(pid)
      }
    }

    // Award pot (split if tied)
    if (tiedIds.length > 1) {
      // Odd chip goes to the first tied player clockwise from the button
      // (standard flop-game rule). Without a button, keep ascending-id order.
      const n = players.length
      const orderedIds = buttonSeat === undefined
        ? tiedIds
        : [...tiedIds].sort((a, b) =>
            ((a - buttonSeat - 1 + 2 * n) % n) - ((b - buttonSeat - 1 + 2 * n) % n))
      // Split in chips, not dollars: at $0.25/$0.50 a $1 pot is four chips,
      // two each, and flooring to the dollar paid it $1 and $0. The chips
      // left over go one each, clockwise from the button.
      const units = Math.round(pot.amount / chipUnit)
      const shareUnits = Math.floor(units / orderedIds.length)
      const spare = units - shareUnits * orderedIds.length
      for (let i = 0; i < orderedIds.length; i++) {
        const award = (shareUnits + (i < spare ? 1 : 0)) * chipUnit
        awards.set(orderedIds[i], (awards.get(orderedIds[i]) || 0) + award)
      }
      potWinners.push({ potAmount: pot.amount, winnerId: orderedIds[0]!, tiedIds: orderedIds })
    } else if (bestId >= 0) {
      awards.set(bestId, (awards.get(bestId) || 0) + pot.amount)
      potWinners.push({ potAmount: pot.amount, winnerId: bestId, tiedIds: [bestId] })
    }
  }

  return { awards, potWinners }
}

export interface ShowdownOutcome {
  /** The seat paid the most (the first such seat when amounts are equal); −1 when nobody was paid. */
  winnerId: number
  /** Seats that tie for the biggest pot; empty when one seat takes it. */
  sharers: number[]
  /** Every seat paid from any pot. */
  paid: number[]
  /** "Name", or "Split: A & B" when the biggest pot is shared. */
  winnerName: string
}

/**
 * Who won, as the table should say it. A split is read from who shares the
 * biggest pot, never from the amounts (an odd chip makes equal shares
 * unequal). A seat paid from any pot has won something: a short stack that
 * takes the main pot while a bigger side pot goes elsewhere did not lose.
 */
export function showdownOutcome(
  awards: ReadonlyMap<number, number>,
  potWinners: readonly { potAmount: number; tiedIds: number[] }[],
  nameOf: (id: number) => string | undefined,
): ShowdownOutcome {
  let winnerId = -1
  let most = 0
  const paid: number[] = []
  for (const [pid, amount] of awards) {
    if (amount > 0) paid.push(pid)
    if (amount > most) { most = amount; winnerId = pid }
  }
  let biggest: { potAmount: number; tiedIds: number[] } | undefined
  for (const w of potWinners) if (!biggest || w.potAmount > biggest.potAmount) biggest = w
  const sharers = biggest && biggest.tiedIds.length > 1 ? [...biggest.tiedIds] : []
  const winnerName = sharers.length > 1
    ? `Split: ${sharers.map(nameOf).filter(Boolean).join(' & ')}`
    : nameOf(winnerId) || 'Unknown'
  return { winnerId, sharers, paid, winnerName }
}
