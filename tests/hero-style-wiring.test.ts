/**
 * The live table must feed the hero-style tracker and hand its read to the
 * bots. There is no unit harness for the table page, so this pins the wiring
 * at source level (the style probe pins the behaviour).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'

const page = readFileSync('app/pages/index.vue', 'utf-8')
const fn = (name: string) => {
  const i = page.indexOf(`function ${name}(`)
  expect(i, `${name} exists`).toBeGreaterThan(-1)
  return page.slice(i, page.indexOf('\n}\n', i))
}

describe('the hero\'s style is tracked at the live table', () => {
  it('every hero action is noted, before the engine acts on it', () => {
    for (const [name, type, handler] of [['heroFold', 'fold', 'handleFold'], ['heroCheck', 'check', 'handleCheck'], ['heroCall', 'call', 'handleCall'], ['heroRaise', 'raise', 'handleRaise']] as const) {
      const body = fn(name)
      const note = body.indexOf(type === 'raise' ? `noteHeroStyle('raise', amount)` : `noteHeroStyle('${type}')`)
      expect(note, `${name} notes a ${type}`).toBeGreaterThan(-1)
      expect(note, `${name} notes it before engine.${handler}`).toBeLessThan(body.indexOf(`engine.${handler}(`))
    }
  })
  it('a raise that is really a call (betting closed) is noted as a call, not a raise', () => {
    const body = fn('heroRaise')
    expect(body.indexOf('heroCall(); return')).toBeGreaterThan(-1)
    expect(body.indexOf('heroCall(); return')).toBeLessThan(body.indexOf('noteHeroStyle('))
  })
  it('nothing is noted when it is not the hero\'s turn', () => {
    for (const name of ['heroFold', 'heroCheck', 'heroCall', 'heroRaise']) {
      const body = fn(name)
      expect(body.indexOf('if (!gs.heroTurn.value) return')).toBeLessThan(body.indexOf('noteHeroStyle('))
    }
  })
  it('the preflop raise count comes from the hand log, as the coach reads it', () => {
    expect(fn('noteHeroStyle')).toMatch(/const situation = street === 'preflop'\s*\?\s*readPreflopSituation\(/)
    expect(fn('noteHeroStyle')).toMatch(/preflopRaisesBefore: situation\?\.raises,/)
  })
  it('a first-in chance on the cutoff or button is marked, and aged by the configured half-lives', () => {
    // folded to the hero: no raise and no limper in front
    expect(fn('noteHeroStyle')).toMatch(/firstInLate: street === 'preflop' && situation\?\.raises === 0 && situation\.limpers === 0 && heroInStealSeat\(\),\s*\}, config\.strategy\.heroStyle\)/)
    expect(page).toMatch(/return isStealSeat\(positions\.value\[0\], gs\.playerStates\.value\.filter\(p => !p\.eliminated\)\.length\)/)
  })
  it('a timeout on the hero\'s turn is noted as the fold it is', () => {
    expect(page).toMatch(/if \(gs\.waitingForHero\.value && !heroState\.folded\) noteHeroStyle\('fold'\)\s*\n\s*gs\.waitingForHero\.value = false/)
  })
  it('the hand is closed with what the hero showed, and only at a real showdown', () => {
    expect(page).toMatch(/finishHeroStyleHand\(heroStyle, heroAtShowdown \? \(heroStrong \? 'strong' : 'weak'\) : null, config\.strategy\.heroStyle\)/)
    expect(page).toMatch(/const heroAtShowdown = !heroState\.folded && othersAtShowdown > 0/)
  })
  it('a new session starts a new read', () => {
    expect(page).toMatch(/heroProfileStore\.reset\(\)\s*\n\s*heroStyle = createHeroStyleState\(\)/)
  })
})

describe('the read reaches the bots', () => {
  it('only while the hero is in the hand', () => {
    const i = page.indexOf('if (!heroInHand) heroProfile = undefined')
    expect(i).toBeGreaterThan(-1)
    const after = page.slice(i, i + 900)
    expect(after).toMatch(/else \{\s*const style = styleForHand\(currentHeroStyleRead\(\), heroInStealSeat\(\), config\.strategy\.heroStyle\)/)
  })
  it('scaled for the table size', () => {
    // by the players still at the table, not the number the session began with
    expect(page).toMatch(/tableScale\(seatsInPlay\(\), config\.strategy\.heroStyle\.perSeatScale\)/)
    expect(page).toMatch(/const live = gs\.playerStates\.value\.filter\(p => !p\.eliminated\)\.length/)
  })
  it('the hero is told how the table reads them, refreshed when a hand ends and cleared for a new session', () => {
    expect(page).toMatch(/heroImage\.value = describeHeroImage\(\s*readHeroStyle\(heroStyle, badgeCfg, tableScale\(seatsInPlay\(\), badgeCfg\.perSeatScale\)\), config\.strategy\.heroStyle, seatsInPlay\(\)\)/)
    expect(page).toMatch(/heroStyle = createHeroStyleState\(\)\s*\n\s*heroImage\.value = null/)
    expect(page).toMatch(/<UTooltip v-if="heroImage"/)
  })
  it('a free rebuy is a new table: the read of the hero starts again with the table reads', () => {
    const i = page.indexOf('function handleRebuy()')
    expect(page.slice(i, i + 900)).toMatch(/engine\.resetTableReads\(\)[^\n]*\n[^\n]*\n\s*heroStyle = createHeroStyleState\(\)\s*\n\s*heroImage\.value = null/)
  })
  it('and applies only to a bet the hero made', () => {
    expect(page).toMatch(/facingHeroBet: lastAggressor\?\.id === 0/)
    const bot = readFileSync('app/utils/botDecision.ts', 'utf-8')
    expect(bot).toMatch(/ctx\.facingHeroBet === true/)
  })
  it('with the nemesis book on, a bot acts on it only as far as it knows the hero', () => {
    expect(page).toMatch(/readStrength: settings\.value\?\.nemesisEnabled \? nemesisStore\.familiarityFor\(botConfig\.name\) : undefined/)
  })
})
