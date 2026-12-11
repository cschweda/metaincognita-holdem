/**
 * Seat names. Everything the app knows about a hand is parsed back out of
 * the action log, where a line is `${name} <verb> …`, so a name is an
 * identifier as well as a label: two seats with one name cannot be told
 * apart, and a name that starts like a log marker is read as one.
 */

const MAX_NAME_LENGTH = 20

/** The hero's name as typed, made safe to use in the action log. */
export function cleanHeroName(raw: string | null | undefined, fallback: string): string {
  const name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ') // control characters, line breaks
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, '')        // a log marker starts with "---"; a deal line with a space
    .slice(0, MAX_NAME_LENGTH)
    .trim()
  return name || fallback
}

/**
 * One distinct name per seat. The bots keep theirs (a bot's name is what the
 * Nemesis book and its profile are filed under); a hero who took a bot's
 * name is marked "(you)", and a repeated bot name gets a number.
 */
export function uniqueSeatNames(heroName: string, botNames: readonly string[]): { hero: string; bots: string[] } {
  const taken = new Set<string>()
  const bots = botNames.map((name) => {
    let unique = name
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${name} ${n}`
    taken.add(unique.toLowerCase())
    return unique
  })
  let hero = heroName
  for (let n = 1; taken.has(hero.toLowerCase()); n++) hero = n === 1 ? `${heroName} (you)` : `${heroName} (you ${n})`
  return { hero, bots }
}
