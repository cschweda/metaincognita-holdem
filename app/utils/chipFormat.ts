/**
 * How chip amounts are written at the table: dollars, or big blinds when the
 * player switches the table to BB. The table page provides one formatter and
 * every table component injects it; a page that provides none (the replay
 * viewers) gets dollars.
 */
import { inject, type InjectionKey } from 'vue'

export type ChipUnit = '$' | 'bb'

export function formatChips(n: number, unit: ChipUnit = '$', bb: number = 1): string {
  if (unit === 'bb' && bb > 0) {
    const v = Math.round((n / bb) * 10) / 10
    return `${Number.isInteger(v) ? v : v.toFixed(1)} BB`
  }
  if (n >= 10000) return `$${(n / 1000).toFixed(1)}k`
  if (Number.isInteger(n)) return `$${n}`
  return `$${n.toFixed(2)}`
}

/**
 * A win or loss in dollars with the sign in front of the currency: "+$12",
 * "−$346", "$0". (Writing the sign after the dollar printed "$-346".)
 */
export function signedMoney(n: number, digits?: number): string {
  const abs = Math.abs(n)
  const body = digits !== undefined ? abs.toFixed(digits) : Number.isInteger(abs) ? String(abs) : abs.toFixed(2)
  return (n > 0 ? '+' : n < 0 ? '−' : '') + '$' + body
}

/** Money outside the table: "$60,000", "$0.50". Cents only when there are any. */
export function money(n: number): string {
  const digits = Number.isInteger(n) ? 0 : 2
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

/** The blinds as a stake is named: "$0.25/$0.50", "$2.50/$5". */
export const stakeLabel = (sb: number, bb: number): string => `${money(sb)}/${money(bb)}`

export type ChipFormatter = (n: number) => string

export const CHIP_FORMAT_KEY: InjectionKey<ChipFormatter> = Symbol('chipFormat')

/** The table's chip formatter, or plain dollars outside a table that provides one. */
export function useChipFormat(): ChipFormatter {
  return inject(CHIP_FORMAT_KEY, (n: number) => formatChips(n))
}
