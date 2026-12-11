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
import { readOpponent, pickFocusOpponent, FOCUS_REASON_LABEL } from '~/utils/opponentRead'
import { coachAdvice, gradeDecision, readPreflopSituation, type CoachAdvice, type HeroDecision } from '~/utils/coach'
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
}) {
  const { gs } = o

  const mode = ref<CoachMode>(loadMode())
  watch(mode, (v) => { try { localStorage.setItem(MODE_KEY, v) } catch { /* not saved; still applies */ } })

  // ── The hero's hand ──
  // Real pot and call amounts: the advice compares equity with the price of
  // the call, so it re-runs when the bet in front of the hero changes.
  const analysis = computed<HandAnalysis | null>(() => {
    const hole = gs.heroHoleCards.value as [Card, Card] | null
    if (!hole) return null
    return analyzeHand(
      hole,
      gs.visibleCommunity.value,
      gs.street.value,
      Math.max(gs.activePlayers.value.length - 1, 1),
      o.heroPosition.value,
      gs.toCall.value,
      undefined,
      gs.pot.value,
      { heroChips: gs.hero.value?.chips || 0, bb: o.bb.value },
    )
  })

  // ── The opponents: observed at this table, never read from persona config ──
  const opponents = computed<OpponentEntry[]>(() => {
    const observed = computeObservedStats(o.hands.value)
    return o.opponentNames.value.map((name) => {
      const stats = observed.get(name) ?? emptyObservedStats(name)
      const seat = gs.playerStates.value.find(p => !p.isHero && p.name === name)
      return { name, stats, read: readOpponent(stats), folded: !!seat?.folded, eliminated: !!seat?.eliminated }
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
    const names = gs.playerStates.value.map(p => p.name)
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
      preflop: gs.street.value === 'preflop' ? readPreflopSituation(gs.handActionLog.value, names, hero.name) : undefined,
      opponent: target,
      fmt: o.fmt,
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

  return { mode, analysis, opponents, focus, pin, advice, reviews, tally, noteDecision, startHand, startSession }
}
