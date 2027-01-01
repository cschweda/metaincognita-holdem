/**
 * Everything the table page's coaching panel runs on, in one place: the
 * analysis of the hero's hand, the read on each opponent, which opponent the
 * panel is about, the coach's advice, and the review of each decision the
 * hero makes. The page owns the game; this only watches it.
 */
import { computed, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { Card } from '~/utils/cards'
import { analyzeHand, type HandAnalysis } from '~/utils/handAnalysis'
import { computeObservedStats, emptyObservedStats, type RecordedHandLike } from '~/utils/observedStats'
import { readOpponent, pickFocusOpponent, raisesFacedThisStreet, FOCUS_REASON_LABEL } from '~/utils/opponentRead'
import { callOdds, coachAdvice, gradeDecision, isCallForStack, readPreflopSituation, spotSeed, type CoachAdvice, type CoachContext, type HeroDecision } from '~/utils/coach'
import { mulberry32 } from '~/utils/rng'
import { handPercentile } from '~/utils/ranges'
import type { useGameState } from '~/composables/useGameState'
import type { CoachMode, CoachReviewEntry } from '~/components/CoachCard.vue'
import type { OpponentEntry } from '~/components/OpponentCard.vue'

const MODE_KEY = 'holdem-coach-mode'

function loadMode(): CoachMode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    return v === 'after' || v === 'off' ? v : 'before'
  } catch { return 'before' }
}

export function useTableCoach(o: {
  gs: ReturnType<typeof useGameState>
  hands: ComputedRef<readonly RecordedHandLike[]> | Ref<readonly RecordedHandLike[]>
  opponentNames: ComputedRef<string[]>
  heroPosition: ComputedRef<string>
  bb: Ref<number>
  fmt: (n: number) => string
  /** The table's read of the hero as it applies to this hand, and how the bots blend it. Read when the advice is computed. */
  heroImage?: () => CoachContext['heroImage']
  imageBlend?: CoachContext['imageBlend']
}) {
  const { gs } = o

  const mode = ref<CoachMode>(loadMode())
  watch(mode, (v) => { try { localStorage.setItem(MODE_KEY, v) } catch { /* not saved; still applies */ } })

  // ── The hero's hand ──
  // Real pot and call amounts: the advice compares equity with the price of
  // the call, so it re-runs when the bet in front of the hero changes.
  // How much raising there has been: a pot raised twice is not the spot a
  // single bet is, and the advice (here and in the coach) depends on it.
  const preflopSituation = computed(() => {
    const hero = gs.hero.value
    if (!hero || gs.street.value !== 'preflop') return undefined
    return readPreflopSituation(gs.handActionLog.value, gs.playerStates.value.map(p => p.name), hero.name)
  })
  const raisesFaced = computed(() => {
    const hero = gs.hero.value
    if (!hero) return 0
    return raisesFacedThisStreet(gs.handActionLog.value, gs.playerStates.value.map(p => p.name), hero.name)
  })
  const analysis = computed<HandAnalysis | null>(() => {
    const hole = gs.heroHoleCards.value as [Card, Card] | null
    if (!hole) return null
    const board = gs.visibleCommunity.value
    const opponentCount = Math.max(gs.activePlayers.value.length - 1, 1)
    return analyzeHand(
      hole,
      board,
      gs.street.value,
      opponentCount,
      o.heroPosition.value,
      gs.toCall.value,
      // Seeded by the spot: the equity is a simulation, and an unseeded one
      // would show a different number (and sometimes different advice) each
      // time the pot changed.
      mulberry32(spotSeed(hole, board, opponentCount)),
      gs.pot.value,
      { heroChips: gs.hero.value?.chips || 0, bb: o.bb.value, raisesFaced: raisesFaced.value, preflopRaises: preflopSituation.value?.raises },
    )
  })

  // ── The opponents: observed at this table, never read from persona config ──
  // Depends on the recorded hands alone, so it runs when a hand is recorded
  // and not on every action of the hand in progress.
  const observed = computed(() => {
    const stats = computeObservedStats(o.hands.value)
    return new Map(o.opponentNames.value.map((name) => {
      const s = stats.get(name) ?? emptyObservedStats(name)
      return [name, { stats: s, read: readOpponent(s) }] as const
    }))
  })
  const opponents = computed<OpponentEntry[]>(() => {
    return o.opponentNames.value.map((name) => {
      const { stats, read } = observed.value.get(name)!
      const seat = gs.playerStates.value.find(p => !p.isHero && p.name === name)
      return { name, stats, read, folded: !!seat?.folded, eliminated: !!seat?.eliminated }
    })
  })

  // The opponent the action points at. The coach always plays against this
  // one; the card shows it too unless the player has pinned someone else.
  const autoFocus = computed(() => pickFocusOpponent({
    log: gs.handActionLog.value,
    opponents: gs.playerStates.value.filter(p => !p.isHero).map(p => ({
      name: p.name, folded: p.folded, eliminated: p.eliminated, acting: gs.activeSeat.value === p.id,
    })),
  }))
  const pinnedName = ref<string | null>(null)
  // Hold the last player shown while nobody is in focus (everyone folded, or between hands)
  const lastFocusName = ref<string | null>(null)
  watch(autoFocus, (f) => { if (f) lastFocusName.value = f.name }, { immediate: true })

  const focus = computed<{ name: string | null; label: string; pinned: boolean }>(() => {
    const names = o.opponentNames.value
    if (pinnedName.value && names.includes(pinnedName.value)) return { name: pinnedName.value, label: 'Pinned', pinned: true }
    if (autoFocus.value) return { name: autoFocus.value.name, label: FOCUS_REASON_LABEL[autoFocus.value.reason], pinned: false }
    const last = lastFocusName.value && names.includes(lastFocusName.value) ? lastFocusName.value : null
    return { name: last, label: 'Last hand', pinned: false }
  })
  function pin(name: string | null) { pinnedName.value = name }

  // ── The advice ──
  const advice = computed<CoachAdvice | null>(() => {
    const hero = gs.hero.value
    if (!analysis.value || !hero || hero.folded || !gs.dealt.value || gs.street.value === 'showdown') return null
    // Nothing left to decide: the hero is all-in, or has acted and nobody has
    // raised since. (It used to advise CHECK against the hero's own shove.)
    if (gs.runout.value || hero.chips <= 0 || (gs.needsToAct.value.size > 0 && !gs.needsToAct.value.has(hero.id))) return null
    const target = autoFocus.value ? opponents.value.find(x => x.name === autoFocus.value!.name)?.read ?? null : null
    return coachAdvice(analysis.value, {
      street: gs.street.value,
      position: o.heroPosition.value,
      pot: gs.pot.value,
      toCall: gs.toCall.value,
      heroBet: hero.betThisRound,
      heroChips: hero.chips,
      bb: o.bb.value,
      minRaise: gs.minRaise.value,
      canRaise: gs.heroCanRaise.value,
      preflop: preflopSituation.value,
      raisesFaced: raisesFaced.value,
      opponent: target,
      opponentsInHand: Math.max(gs.activePlayers.value.length - 1, 0),
      tablePlayers: gs.playerStates.value.filter(p => !p.eliminated).length || undefined,
      heroImage: o.heroImage?.(),
      imageBlend: o.imageBlend,
      handPct: gs.heroHoleCards.value ? handPercentile(gs.heroHoleCards.value as [Card, Card]) : undefined,
      fmt: o.fmt,
    })
  })

  // ── The price of the call, as the numbers panel shows it ──
  const odds = computed(() => {
    const hero = gs.hero.value
    const hole = gs.heroHoleCards.value as [Card, Card] | null
    if (!analysis.value || !hero || !hole || gs.toCall.value <= 0) return null
    const pre = preflopSituation.value
    const allInCall = isCallForStack(gs.toCall.value, hero.chips) || !gs.heroCanRaise.value
    return callOdds({
      street: gs.street.value,
      equity: analysis.value.equityVsRange,
      needed: analysis.value.potOddsNeeded,
      allInCall,
      raisers: pre && pre.raises > 0
        ? { handPct: handPercentile(hole), raises: pre.raises, callers: pre.callers, betBB: gs.currentBet.value / o.bb.value, allIn: allInCall, allIns: pre.allIns }
        : null,
      action: advice.value?.action,
    })
  })

  // ── Reviews: what the coach advised at the moment the hero acted ──
  const reviews = ref<CoachReviewEntry[]>([])
  const tally = ref({ match: 0, close: 0, differs: 0 })

  /** Call BEFORE the action is applied: the advice is for the spot as the hero saw it. */
  function noteDecision(decision: HeroDecision) {
    const a = advice.value
    if (!a || mode.value === 'off') return
    const review = gradeDecision(a, decision, o.fmt)
    reviews.value.push({
      ...review,
      street: gs.street.value,
      reasoning: [a.situation, a.reasoning, a.sizing, a.opponentNote].filter(Boolean).join(' '),
      saved: gradeDecision(a, decision),
    })
    tally.value[review.grade]++
  }
  function startHand() { reviews.value = [] }
  function startSession() {
    reviews.value = []
    tally.value = { match: 0, close: 0, differs: 0 }
    pinnedName.value = null
    lastFocusName.value = null
  }

  return { mode, analysis, opponents, focus, pin, advice, odds, reviews, tally, noteDecision, startHand, startSession }
}
