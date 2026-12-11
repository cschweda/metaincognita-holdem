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

export type ChipFormatter = (n: number) => string

export const CHIP_FORMAT_KEY: InjectionKey<ChipFormatter> = Symbol('chipFormat')

/** The table's chip formatter, or plain dollars outside a table that provides one. */
export function useChipFormat(): ChipFormatter {
  return inject(CHIP_FORMAT_KEY, (n: number) => formatChips(n))
}
