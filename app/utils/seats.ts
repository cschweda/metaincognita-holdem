/**
 * Seat position assignment and coordinate calculation for 2–8 player tables.
 * Positions are assigned clockwise from the dealer button.
 * Coordinates place seats around an elliptical table using polar math.
 */

const POSITION_MAPS: Record<number, string[]> = {
  2: ['D/SB', 'BB'],
  3: ['D/BTN', 'SB', 'BB'],
  4: ['D/BTN', 'SB', 'BB', 'UTG'],
  5: ['D', 'SB', 'BB', 'UTG', 'CO'],
  6: ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'],
  7: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'CO'],
  8: ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'MP+1', 'CO'],
}

/**
 * Returns an array indexed by seat number, where each value is the
 * position label for that seat given the dealer's seat index.
 */
export function assignPositions(playerCount: number, dealerSeat: number): string[] {
  const template = POSITION_MAPS[playerCount]
  if (!template) throw new Error(`Invalid player count: ${playerCount}`)

  const positions = new Array<string>(playerCount)
  for (let i = 0; i < playerCount; i++) {
    const seatIndex = (dealerSeat + i) % playerCount
    positions[seatIndex] = template[i]
  }
  return positions
}

/**
 * Position labels when some seats are empty (busted players). Only live seats
 * get a label — the layout for the number of players still in the game,
 * dealt clockwise from the button — and empty seats get ''. If the button
 * seat itself is empty, the button is the next live seat.
 */
export function assignLivePositions(alive: boolean[], dealerSeat: number): string[] {
  const n = alive.length
  const positions = new Array<string>(n).fill('')
  const live: number[] = []
  for (let i = 0; i < n; i++) {
    const seat = (dealerSeat + i) % n
    if (alive[seat]) live.push(seat)
  }
  const template = POSITION_MAPS[live.length]
  if (!template) return positions // fewer than two players: no hand to play
  live.forEach((seat, i) => { positions[seat] = template[i]! })
  return positions
}

/** The next live seat clockwise from `from` (exclusive). Returns `from` if none. */
export function nextLiveSeat(alive: boolean[], from: number): number {
  const n = alive.length
  for (let i = 1; i <= n; i++) {
    const seat = (from + i) % n
    if (alive[seat]) return seat
  }
  return from
}

/**
 * Returns the seat index for a given position label.
 */
export function findSeatByPosition(
  positions: string[],
  label: string,
): number {
  return positions.findIndex(p => p === label || p.includes(label))
}

/**
 * Calculates seat coordinates around an elliptical table.
 * Hero is always at seat 0 (bottom center).
 * Returns { x, y } percentages relative to the table container.
 */
export function getSeatCoordinates(
  seatIndex: number,
  totalSeats: number,
): { x: number; y: number } {
  // Start from bottom (π/2) and go clockwise (subtract angle for CW direction)
  const angle = (Math.PI / 2) - (seatIndex / totalSeats) * 2 * Math.PI
  const rx = 45 // horizontal radius (% of container)
  const ry = 38 // vertical radius (% of container)

  return {
    x: 50 - rx * Math.cos(angle),
    y: 50 + ry * Math.sin(angle),
  }
}

export interface UprightSeat {
  /** Centre of the seat, in percent of the table. */
  seat: { x: number; y: number }
  /** Where the seat's bet is written. */
  bet: { x: number; y: number }
  /** Where the dealer button sits when this seat has it. */
  button: { x: number; y: number }
}

/** Heights of the seats up one side, bottom first, by how many there are. */
const SIDE_ROWS: Record<number, number[]> = { 0: [], 1: [30], 2: [68, 25], 3: [68, 34, 14] }

/**
 * Seats for the upright table a phone held upright gets: the hero at the
 * bottom, opponents up the left side, across the top and down the right, in
 * the same clockwise order as the oval. The band from 43% to 57% is left
 * clear all the way across for the board, which is nearly as wide as the
 * screen there; on the oval, seats, board and hole cards overlapped.
 */
export function getUprightSeat(seatIndex: number, totalSeats: number): UprightSeat {
  if (seatIndex === 0) return { seat: { x: 50, y: 87 }, bet: { x: 50, y: 66 }, button: { x: 27, y: 84 } }
  const opponents = totalSeats - 1
  const perSide = Math.floor(opponents / 2)
  const rows = SIDE_ROWS[perSide]!
  if (opponents % 2 === 1 && seatIndex === perSide + 1) {
    return { seat: { x: 50, y: 9 }, bet: { x: 50, y: 22 }, button: { x: 68, y: 9 } }
  }
  const left = seatIndex <= perSide
  const y = left ? rows[seatIndex - 1]! : rows[totalSeats - 1 - seatIndex]!
  const side = (x: number) => (left ? x : 100 - x)
  return { seat: { x: side(12), y }, bet: { x: side(32), y: y - 2 }, button: { x: side(28), y: y + 5 } }
}
