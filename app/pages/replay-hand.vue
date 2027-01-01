<script setup lang="ts">
/**
 * Hand review and replay.
 *
 * Opens on the hands of the current session: a list with a plain-words title
 * for each hand, filters, stars, and for any hand a street-by-street
 * breakdown (board, pot going into the street, every action, the coach's
 * note on the hero's decisions). Any of them can be replayed step by step
 * on the table, all cards face up.
 *
 * A PokerStars hand history can be pasted instead (second tab), or passed
 * as ?hand=. ?n=12 opens the session's hand 12.
 */
import { parsePokerStarsHand, parseMultipleHands } from '~/utils/pokerStarsParser'
import type { PSHandHistory, PSAction } from '~/utils/pokerStarsParser'
import type { Card } from '~/utils/cards'
import { displayCard } from '~/utils/cards'
import config from '@config'
import { money, signedMoney } from '~/utils/chipFormat'
import {
  readStoredSession, readStars, starKey, STARS_KEY, handTitle, buildHandReview, matchesFilter, coachDiffers,
  readDisplayCards, REVIEW_FILTERS,
} from '~/utils/handReview'
import type { ReviewSession, ReviewHand, ReviewFilter, HandReview } from '~/utils/handReview'

defineOptions({ name: 'replay-hand' })
useHead({ title: 'Hand Review' })

// ─── The session's hands ──────────────────────────────────
const tab = ref<'session' | 'paste'>('session')
const reviewSession = ref<ReviewSession | null>(null)
const filter = ref<ReviewFilter>('all')
const stars = ref(new Set<string>())
const openHand = ref<number | null>(null)
// Where the replay viewer was opened from, so Back returns there
const viewingFrom = ref<'session' | 'paste'>('paste')

const stake = computed(() => {
  const s = config.stakes.find(x => x.level === reviewSession.value?.stakeLevel)
  return { sb: s?.sb ?? 1, bb: s?.bb ?? 2 }
})
const isStarred = (h: ReviewHand) => !!reviewSession.value && stars.value.has(starKey(reviewSession.value.id, h.handNumber))
const filterCtx = computed(() => ({ bb: stake.value.bb, starred: isStarred }))

// Newest first: the hand just played is the one most often wanted
const allHands = computed(() => [...(reviewSession.value?.hands ?? [])].reverse())
const shownHands = computed(() => allHands.value.filter(h => matchesFilter(h, filter.value, filterCtx.value)))
const filterCounts = computed(() => {
  const out = {} as Record<ReviewFilter, number>
  for (const f of REVIEW_FILTERS) out[f.id] = allHands.value.filter(h => matchesFilter(h, f.id, filterCtx.value)).length
  return out
})
const sessionNet = computed(() => allHands.value.reduce((a, h) => a + h.profit, 0))

// The breakdown is built when a hand is opened, and kept
const reviews = new Map<number, HandReview | null>()
function reviewOf(h: ReviewHand): HandReview | null {
  if (!reviews.has(h.handNumber)) reviews.set(h.handNumber, buildHandReview(h, stake.value))
  return reviews.get(h.handNumber) ?? null
}
// Only the decisions the coach would have played differently get a note:
// "same as the coach" on every line is noise (the row's badge has the count)
const notesFor = (h: ReviewHand, street: string) => h.coach?.filter(n => n.street === street && n.grade !== 'match') ?? []
function coachSummary(h: ReviewHand): string {
  if (!h.coach?.length) return ''
  const same = h.coach.filter(n => n.grade === 'match').length
  return `${same} of ${h.coach.length} with the coach`
}

function loadSession() {
  let raw: string | null = null
  let rawStars: string | null = null
  try { raw = localStorage.getItem('holdem-session-stats'); rawStars = localStorage.getItem(STARS_KEY) } catch { /* storage blocked: nothing to show */ }
  reviewSession.value = readStoredSession(raw)
  stars.value = readStars(rawStars)
  reviews.clear()
}
function toggleStar(h: ReviewHand) {
  if (!reviewSession.value) return
  const key = starKey(reviewSession.value.id, h.handNumber)
  const next = new Set(stars.value)
  if (next.has(key)) next.delete(key); else next.add(key)
  stars.value = next
  try { localStorage.setItem(STARS_KEY, JSON.stringify([...next])) } catch { /* not saved; still shown */ }
}
// Arrow keys move between the two tabs, and the focus goes with them
function switchTab(to: 'session' | 'paste') {
  tab.value = to
  nextTick(() => document.getElementById(`tab-${to}`)?.focus())
}
function toggleOpen(h: ReviewHand) {
  openHand.value = openHand.value === h.handNumber ? null : h.handNumber
}

/** Replay a session hand on the table. Prev/Next then walk the hands the list is showing. */
function replaySessionHand(h: ReviewHand) {
  const list: PSHandHistory[] = []
  let at = 0
  for (const x of shownHands.value) {
    const r = reviewOf(x)
    if (!r) continue
    if (x.handNumber === h.handNumber) at = list.length
    list.push(r.parsed)
  }
  if (!list.length) return
  parsedHands.value = list
  selectedHandIndex.value = at
  viewingFrom.value = 'session'
  phase.value = 'viewing'
  nextTick(() => { resetPlayback(); applyStep(0) })
}

interface PlaybackStep {
  type: 'blind' | 'deal' | 'action' | 'street' | 'showdown' | 'refund' | 'award'
  description: string
  player?: string
  actionType?: string
  amount?: number
  newCards?: Card[]
}

// ─── Input state ──────────────────────────────────────────
const inputText = ref('')
const parseError = ref<string | null>(null)
const parsedHands = ref<PSHandHistory[]>([])
const selectedHandIndex = ref(0)
const phase = ref<'input' | 'viewing'>('input')

// ─── Playback state ───────────────────────────────────────
const stepIndex = ref(0)
const playing = ref(false)
const speed = ref(1000)
const playerChips = ref(new Map<string, number>())
const playerBetThisRound = ref(new Map<string, number>())
const playerFolded = ref(new Set<string>())
const playerLastAction = ref(new Map<string, string>())
const pot = ref(0)
const currentBet = ref(0)
const visibleBoard = ref<Card[]>([])
const currentStreet = ref('preflop')
let playTimer: ReturnType<typeof setInterval> | null = null

const hand = computed(() => parsedHands.value[selectedHandIndex.value] || null)

// Build flat action queue from parsed hand
const actionQueue = computed<PlaybackStep[]>(() => {
  const h = hand.value
  if (!h) return []
  const steps: PlaybackStep[] = []

  for (const street of h.streets) {
    // Street card reveal
    if (street.name !== 'preflop' && street.newCards.length > 0) {
      const cardStr = street.newCards.map(displayCard).join(' ')
      steps.push({ type: 'street', description: `--- ${street.name.toUpperCase()}: ${cardStr} ---`, newCards: street.newCards })
    }

    // Actions
    for (const a of street.actions) {
      const desc = a.type === 'sb' ? `${a.player} posts SB $${a.amount}`
        : a.type === 'bb' ? `${a.player} posts BB $${a.amount}`
        : a.type === 'fold' ? `${a.player} folds`
        : a.type === 'check' ? `${a.player} checks`
        : a.type === 'call' ? `${a.player} calls $${a.amount}`
        : a.type === 'raise' ? `${a.player} raises to $${a.amount}`
        : a.type === 'bet' ? `${a.player} bets $${a.amount}`
        : a.type === 'all-in' ? `${a.player} ALL-IN $${a.amount}`
        : `${a.player} ${a.type}`
      steps.push({ type: a.type === 'sb' || a.type === 'bb' ? 'blind' : 'action', description: desc, player: a.player, actionType: a.type, amount: a.amount })
    }
  }

  // Uncalled bets go back to the bettor before anything is awarded
  for (const u of h.uncalledReturns ?? []) {
    steps.push({ type: 'refund', description: `Uncalled $${u.amount} returned to ${u.player}`, player: u.player, amount: u.amount })
  }

  // Awards
  for (const w of h.winners) {
    steps.push({ type: 'award', description: `${w.player} wins $${w.amount}`, player: w.player, amount: w.amount })
  }

  return steps
})

function resetPlayback() {
  const h = hand.value
  if (!h) return
  stepIndex.value = -1
  pot.value = 0
  currentBet.value = 0
  visibleBoard.value = []
  currentStreet.value = 'preflop'
  playerChips.value = new Map(h.players.map(p => [p.name, p.chips]))
  playerBetThisRound.value = new Map()
  playerFolded.value = new Set()
  playerLastAction.value = new Map()
}

function applyStep(idx: number) {
  const step = actionQueue.value[idx]
  if (!step) return

  if (step.type === 'street') {
    visibleBoard.value = [...visibleBoard.value, ...(step.newCards || [])]
    currentStreet.value = step.description.includes('FLOP') ? 'flop' : step.description.includes('TURN') ? 'turn' : 'river'
    // Reset round bets
    playerBetThisRound.value = new Map()
    currentBet.value = 0
    playerLastAction.value = new Map()
  } else if (step.type === 'blind' || step.type === 'action') {
    const name = step.player!
    const type = step.actionType!
    const amount = step.amount || 0

    if (type === 'fold') {
      playerFolded.value = new Set([...playerFolded.value, name])
      playerLastAction.value = new Map([...playerLastAction.value, [name, 'fold']])
    } else if (type === 'check') {
      playerLastAction.value = new Map([...playerLastAction.value, [name, 'check']])
    } else if (type === 'call') {
      const chips = playerChips.value.get(name) || 0
      const paid = Math.min(amount, chips)
      playerChips.value = new Map([...playerChips.value, [name, chips - paid]])
      pot.value += paid
      playerBetThisRound.value = new Map([...playerBetThisRound.value, [name, (playerBetThisRound.value.get(name) || 0) + paid]])
      playerLastAction.value = new Map([...playerLastAction.value, [name, 'call']])
    } else if (type === 'raise' || type === 'bet' || type === 'all-in') {
      const chips = playerChips.value.get(name) || 0
      const alreadyIn = playerBetThisRound.value.get(name) || 0
      const totalBet = type === 'raise' ? amount : amount // for bet/all-in, amount is the bet size
      const toAdd = type === 'raise' ? Math.min(totalBet - alreadyIn, chips) : Math.min(amount, chips)
      playerChips.value = new Map([...playerChips.value, [name, chips - toAdd]])
      pot.value += toAdd
      const newBetTotal = alreadyIn + toAdd
      playerBetThisRound.value = new Map([...playerBetThisRound.value, [name, newBetTotal]])
      if (newBetTotal > currentBet.value) currentBet.value = newBetTotal
      playerLastAction.value = new Map([...playerLastAction.value, [name, type === 'all-in' ? 'all-in' : type === 'bet' ? 'bet' : 'raise']])
    } else if (type === 'sb' || type === 'bb') {
      const chips = playerChips.value.get(name) || 0
      const paid = Math.min(amount, chips)
      playerChips.value = new Map([...playerChips.value, [name, chips - paid]])
      pot.value += paid
      playerBetThisRound.value = new Map([...playerBetThisRound.value, [name, paid]])
      if (paid > currentBet.value) currentBet.value = paid
      playerLastAction.value = new Map([...playerLastAction.value, [name, type]])
    }
  } else if (step.type === 'refund') {
    const chips = playerChips.value.get(step.player!) || 0
    playerChips.value = new Map([...playerChips.value, [step.player!, chips + (step.amount || 0)]])
    pot.value = Math.max(0, pot.value - (step.amount || 0))
  } else if (step.type === 'award') {
    const chips = playerChips.value.get(step.player!) || 0
    playerChips.value = new Map([...playerChips.value, [step.player!, chips + (step.amount || 0)]])
  }

  stepIndex.value = idx
}

function stepForward() {
  const next = stepIndex.value + 1
  if (next < actionQueue.value.length) applyStep(next)
  else stopPlayback()
}

function stepBack() {
  const target = stepIndex.value - 1
  if (target < -1) return
  resetPlayback()
  for (let i = 0; i <= target; i++) applyStep(i)
}

function togglePlay() {
  if (playing.value) { stopPlayback() }
  else {
    playing.value = true
    playTimer = setInterval(() => {
      if (stepIndex.value >= actionQueue.value.length - 1) { stopPlayback(); return }
      stepForward()
    }, speed.value)
  }
}

function stopPlayback() {
  playing.value = false
  if (playTimer) { clearInterval(playTimer); playTimer = null }
}

function setSpeed(ms: number) {
  speed.value = ms
  if (playing.value) {
    if (playTimer) clearInterval(playTimer)
    playTimer = setInterval(() => {
      if (stepIndex.value >= actionQueue.value.length - 1) { stopPlayback(); return }
      stepForward()
    }, ms)
  }
}

// ─── Input handling ───────────────────────────────────────

function parseAndLoad() {
  parseError.value = null
  const text = inputText.value.trim()
  if (!text) { parseError.value = 'Please paste a PokerStars hand history'; return }

  const results = parseMultipleHands(text)
  const successful = results.filter(r => r.success && r.hand)
  if (successful.length === 0) {
    parseError.value = results[0]?.error || 'Could not parse any valid hands'
    return
  }

  parsedHands.value = successful.map(r => r.hand!)
  selectedHandIndex.value = 0
  viewingFrom.value = 'paste'
  phase.value = 'viewing'
  nextTick(() => { resetPlayback(); applyStep(0) })
}

function selectHand(idx: number) {
  stopPlayback()
  selectedHandIndex.value = idx
  nextTick(() => { resetPlayback(); applyStep(0) })
}

function backToInput() {
  stopPlayback()
  tab.value = viewingFrom.value
  phase.value = 'input'
}

async function loadSample() {
  try {
    const res = await fetch('/sample-hands.txt')
    if (!res.ok) { parseError.value = 'Could not load sample hands file'; return }
    const text = await res.text()
    // Take first 3 hands only
    const hands = text.split(/\n\s*\n(?=PokerStars Hand #)/).slice(0, 3)
    inputText.value = hands.join('\n\n')
    parseAndLoad()
  } catch { parseError.value = 'Failed to fetch sample hands' }
}

// ─── Query param / mount ──────────────────────────────────

function openFromQuery() {
  const route = useRoute()
  const n = Number(route.query.n)
  if (Number.isInteger(n) && n > 0 && reviewSession.value?.hands.some(h => h.handNumber === n)) {
    stopPlayback()
    phase.value = 'input'
    tab.value = 'session'
    filter.value = 'all'
    openHand.value = n
    // Bring the hand into view and put the keyboard on it
    nextTick(() => {
      const row = document.getElementById(`hand-${n}`)
      row?.scrollIntoView({ block: 'center' })
      row?.querySelector<HTMLElement>('[aria-expanded]')?.focus({ preventScroll: true })
    })
  }
}
onMounted(() => {
  loadSession()
  if (!reviewSession.value?.hands.length) tab.value = 'paste'
  openFromQuery()
  const route = useRoute()
  if (route.query.hand) {
    tab.value = 'paste'
    // Hand-crafted/shared URLs can carry malformed escapes ("?hand=%") —
    // decodeURIComponent throws URIError and would abort the whole mount.
    try {
      inputText.value = decodeURIComponent(route.query.hand as string)
      parseAndLoad()
    } catch {
      parseError.value = 'The hand in the URL is malformed — paste the hand history below instead.'
    }
  }
})

// ─── Keyboard shortcuts ──────────────────────────────────

function onKeydown(e: KeyboardEvent) {
  if (phase.value !== 'viewing') return
  if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
  if (e.code === 'Space') { e.preventDefault(); togglePlay() }
  if (e.code === 'ArrowRight' || e.key === 'n') stepForward()
  if (e.code === 'ArrowLeft' || e.key === 'p') stepBack()
  if (e.key === 'Escape') backToInput()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => { window.removeEventListener('keydown', onKeydown); stopPlayback() })

// ─── Computed for template ───────────────────────────────

const progressPct = computed(() => actionQueue.value.length > 1 ? (stepIndex.value / (actionQueue.value.length - 1)) * 100 : 0)
const activePlayer = computed(() => {
  const step = actionQueue.value[stepIndex.value]
  return step?.player || null
})

// ─── Hand completion detection ──────────────────────────
const isHandComplete = computed(() => {
  if (!actionQueue.value.length) return false
  const currentStep = actionQueue.value[stepIndex.value]
  // Complete when we're at or past the award step, or at the very last step
  return currentStep?.type === 'award' || stepIndex.value >= actionQueue.value.length - 1
})
const winnerNames = computed(() => {
  if (!hand.value) return new Set<string>()
  return new Set(hand.value.winners.map(w => w.player))
})
const winnerAmounts = computed(() => {
  if (!hand.value) return new Map<string, number>()
  const map = new Map<string, number>()
  for (const w of hand.value.winners) map.set(w.player, (map.get(w.player) ?? 0) + w.amount)
  return map
})

// ─── Per-player hand analysis for stats panel ────────────
import { bestHand, HAND_RANK_NAMES, detectDraws, estimateEquity, describeHand } from '~/utils/handAnalysis'

interface PlayerAnalysis {
  name: string
  position: string
  cards: string
  handDesc: string
  handRank: number
  equity: number
  draws: { type: string; outs: number }[]
  folded: boolean
  isLeader: boolean
  isWinner: boolean
  winAmount: number
}

const playerAnalyses = computed<PlayerAnalysis[]>(() => {
  if (!hand.value || visibleBoard.value.length < 3) return []
  const analyses: PlayerAnalysis[] = []
  let bestRank = -1

  for (const p of hand.value.players) {
    if (!p.holeCards) continue
    const folded = playerFolded.value.has(p.name)
    const result = bestHand(Array.from(p.holeCards), visibleBoard.value)
    // Don't show draws on river (no more cards to come)
    const isRiver = visibleBoard.value.length >= 5
    const draws = (folded || isRiver) ? [] : detectDraws(Array.from(p.holeCards), visibleBoard.value, { strict: true })
    const desc = folded ? 'Folded' : (result ? describeHand(p.holeCards, visibleBoard.value) : 'Unknown')
    const rank = result?.rank ?? -1
    if (!folded && rank > bestRank) bestRank = rank

    analyses.push({
      name: p.name,
      position: p.position,
      cards: p.holeCards.map(c => displayCard(c)).join(' '),
      handDesc: desc,
      handRank: rank,
      equity: folded ? 0 : estimateEquity(p.holeCards, visibleBoard.value, hand.value!.players.filter(pp => pp.holeCards && !playerFolded.value.has(pp.name)).length - 1 || 1, 150),
      draws,
      folded,
      isLeader: false,
      isWinner: isHandComplete.value && winnerNames.value.has(p.name),
      winAmount: isHandComplete.value ? (winnerAmounts.value.get(p.name) ?? 0) : 0,
    })
  }

  // Mark the leader(s)
  for (const a of analyses) {
    if (!a.folded && a.handRank === bestRank) a.isLeader = true
  }

  return analyses
})
</script>

<template>
  <div class="min-h-screen bg-[#0a0a0f] text-gray-200">
    <!-- Review: the session's hands, or a pasted history -->
    <div v-if="phase === 'input'" class="max-w-5xl mx-auto px-4 py-6">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 class="text-2xl font-bold text-white">Hand Review</h1>
          <p class="text-gray-400 text-sm mt-1">
            Every hand of this session, street by street. Open one to read it, or replay it on the table.
          </p>
        </div>
        <NuxtLink to="/">
          <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-arrow-left">Back to the table</UButton>
        </NuxtLink>
      </div>

      <div class="flex gap-1 border-b border-gray-800 mb-4" role="tablist" aria-label="Where the hands come from">
        <button
          v-for="t in ([{ id: 'session', label: 'This session' }, { id: 'paste', label: 'Paste a hand history' }] as const)"
          :key="t.id"
          :id="`tab-${t.id}`"
          role="tab"
          :aria-selected="tab === t.id"
          :aria-controls="`panel-${t.id}`"
          :tabindex="tab === t.id ? 0 : -1"
          @keydown.left.prevent="switchTab(t.id === 'session' ? 'paste' : 'session')"
          @keydown.right.prevent="switchTab(t.id === 'session' ? 'paste' : 'session')"
          class="px-3 py-2 text-sm font-semibold border-b-2 -mb-px transition-colors"
          :class="tab === t.id ? 'border-emerald-400 text-white' : 'border-transparent text-gray-400 hover:text-gray-200'"
          @click="tab = t.id"
        >
          {{ t.label }}
          <span v-if="t.id === 'session' && allHands.length" class="ml-1 text-xs font-normal text-gray-400">{{ allHands.length }}</span>
        </button>
      </div>

      <!-- This session -->
      <div v-if="tab === 'session'" id="panel-session" role="tabpanel" aria-labelledby="tab-session">
        <div v-if="!allHands.length" class="rounded-xl border border-gray-800 bg-gray-900/60 px-6 py-10 text-center">
          <p class="text-gray-200 font-semibold">No hands in this session yet.</p>
          <p class="text-gray-400 text-sm mt-1">Play a hand at the table and it appears here. You can also paste a PokerStars hand history.</p>
          <div class="flex justify-center gap-3 mt-4">
            <NuxtLink to="/"><UButton color="primary">Go to the table</UButton></NuxtLink>
            <UButton variant="outline" color="neutral" @click="tab = 'paste'">Paste a hand history</UButton>
          </div>
        </div>

        <template v-else>
          <!-- Session line and filters -->
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-sm">
            <span class="text-gray-300">{{ allHands.length }} {{ allHands.length === 1 ? 'hand' : 'hands' }}</span>
            <span class="font-mono font-semibold" :class="sessionNet > 0 ? 'text-green-400' : sessionNet < 0 ? 'text-red-400' : 'text-gray-300'">{{ signedMoney(sessionNet) }}</span>
            <span class="text-gray-400">{{ stakeLabel(stake.sb, stake.bb) }}</span>
          </div>
          <div class="flex flex-wrap gap-1.5 mb-4" role="group" aria-label="Filter hands">
            <button
              v-for="f in REVIEW_FILTERS"
              :key="f.id"
              :title="f.hint"
              :aria-pressed="filter === f.id"
              class="rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
              :class="filter === f.id
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                : 'border-gray-700 bg-gray-900 text-gray-300 hover:border-gray-500'"
              @click="filter = f.id"
            >
              {{ f.label }} <span class="font-normal opacity-70">{{ filterCounts[f.id] }}</span>
            </button>
          </div>

          <p v-if="!shownHands.length" class="rounded-xl border border-gray-800 bg-gray-900/60 px-4 py-6 text-center text-sm text-gray-400">
            No hands match this filter.
          </p>

          <ul class="space-y-2">
            <li
              v-for="h in shownHands"
              :id="`hand-${h.handNumber}`"
              :key="h.handNumber"
              class="rounded-xl border bg-gray-900/70"
              :class="openHand === h.handNumber ? 'border-emerald-500/40' : 'border-gray-800'"
            >
              <!-- The hand in one line -->
              <div class="flex items-center gap-2 px-3 py-2.5">
                <button
                  class="shrink-0 rounded p-1 hover:bg-gray-800"
                  :aria-pressed="isStarred(h)"
                  :aria-label="`Star hand ${h.handNumber}`"
                  @click="toggleStar(h)"
                >
                  <UIcon name="i-lucide-star" class="size-4 block" :class="isStarred(h) ? 'text-yellow-400' : 'text-gray-500'" />
                </button>
                <button
                  class="flex flex-1 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-left"
                  :aria-expanded="openHand === h.handNumber"
                  :aria-controls="openHand === h.handNumber ? `hand-${h.handNumber}-detail` : undefined"
                  @click="toggleOpen(h)"
                >
                  <span class="w-10 shrink-0 font-mono text-xs text-gray-400">#{{ h.handNumber }}</span>
                  <span class="w-12 shrink-0 text-[0.65rem] font-bold uppercase tracking-wide text-gray-400">{{ h.position }}</span>
                  <MiniCards :cards="readDisplayCards(h.holeCards)" />
                  <!-- On a phone the title takes its own line under the cards and the result -->
                  <span class="order-last basis-full text-sm text-gray-100 sm:order-none sm:min-w-0 sm:flex-1 sm:basis-48">{{ handTitle(h) }}</span>
                  <span v-if="h.board" class="hidden md:inline"><MiniCards :cards="readDisplayCards(h.board)" /></span>
                  <span
                    v-if="h.coach?.length"
                    class="hidden sm:inline rounded px-1.5 py-0.5 text-[0.65rem] font-semibold"
                    :class="coachDiffers(h) ? 'bg-amber-500/15 text-amber-300' : 'bg-gray-800 text-gray-300'"
                  >{{ coachDiffers(h) ? `Coach differed ${coachDiffers(h)}×` : coachSummary(h) }}</span>
                  <span
                    class="ml-auto w-16 shrink-0 text-right font-mono text-sm font-semibold sm:ml-0"
                    :class="h.profit > 0 ? 'text-green-400' : h.profit < 0 ? 'text-red-400' : 'text-gray-400'"
                  >{{ signedMoney(h.profit) }}</span>
                  <UIcon :name="openHand === h.handNumber ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-4 shrink-0 text-gray-400" />
                </button>
              </div>

              <!-- Street by street -->
              <div v-if="openHand === h.handNumber" :id="`hand-${h.handNumber}-detail`" class="border-t border-gray-800 px-3 py-3">
                <template v-if="reviewOf(h)">
                  <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <section
                      v-for="st in reviewOf(h)!.streets"
                      :key="st.name"
                      class="rounded-lg border border-gray-800 bg-gray-950/60 p-2.5"
                      :aria-label="st.label"
                    >
                      <header class="mb-1.5 flex items-center justify-between gap-2">
                        <span class="text-xs font-bold uppercase tracking-wider text-cyan-300">{{ st.label }}</span>
                        <MiniCards v-if="st.newCards.length" :cards="st.newCards" />
                      </header>
                      <div class="mb-1.5 text-[0.7rem] text-gray-400">
                        <template v-if="st.name === 'preflop'">{{ st.playersIn }} players dealt in</template>
                        <template v-else>Pot <span class="font-mono text-yellow-300">{{ money(st.potBefore) }}</span> · {{ st.playersIn }} {{ st.playersIn === 1 ? 'player' : 'players' }}</template>
                      </div>
                      <ol class="space-y-0.5">
                        <li
                          v-for="(a, ai) in st.actions"
                          :key="ai"
                          class="text-xs"
                          :class="a.isHero ? 'font-semibold text-emerald-300' : a.kind === 'fold' ? 'text-gray-400' : 'text-gray-200'"
                        >
                          {{ a.isHero ? 'You' : a.player }} {{ a.text }}
                        </li>
                        <li v-if="!st.actions.length" class="text-xs text-gray-400">No betting on this street.</li>
                      </ol>
                      <!-- The coach on the hero's decisions on this street -->
                      <div
                        v-for="(n, ni) in notesFor(h, st.name)"
                        :key="`n${ni}`"
                        class="mt-1.5 rounded border px-2 py-1 text-[0.7rem]"
                        :class="n.grade === 'differs' ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          : n.grade === 'close' ? 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                            : 'border-gray-700 bg-gray-800/60 text-gray-300'"
                      >
                        <span class="font-semibold">Coach:</span> {{ n.played }}. {{ n.text }}
                      </div>
                    </section>
                  </div>

                  <!-- How it ended -->
                  <div class="mt-2 rounded-lg border border-gray-800 bg-gray-950/60 p-2.5">
                    <div class="mb-1.5 flex flex-wrap items-center gap-x-3 text-xs">
                      <span class="font-bold uppercase tracking-wider text-cyan-300">Result</span>
                      <span class="text-gray-400">Pot <span class="font-mono text-yellow-300">{{ money(reviewOf(h)!.totalPot) }}</span></span>
                      <span v-for="r in reviewOf(h)!.returned" :key="r.player" class="text-gray-400">{{ money(r.amount) }} uncalled, returned to {{ r.player }}</span>
                    </div>
                    <div class="flex flex-wrap gap-x-5 gap-y-1">
                      <div
                        v-for="p in reviewOf(h)!.players"
                        :key="p.name"
                        class="flex items-center gap-1.5 text-xs"
                        :class="p.folded ? 'text-gray-400' : 'text-gray-100'"
                      >
                        <MiniCards :cards="p.cards" :dim="p.folded" />
                        <span :class="{ 'font-semibold text-emerald-300': p.isHero && !p.folded }">{{ p.isHero ? 'You' : p.name }}</span>
                        <span class="text-gray-400">{{ p.position }}</span>
                        <span v-if="p.folded">folded</span>
                        <span v-else-if="p.hand">{{ p.hand }}</span>
                        <span v-if="p.won > 0" class="font-mono font-semibold text-green-400">+{{ money(p.won) }}</span>
                      </div>
                    </div>
                  </div>

                  <div class="mt-3 flex flex-wrap items-center gap-2">
                    <UButton color="primary" size="sm" icon="i-lucide-play" @click="replaySessionHand(h)">Replay on the table</UButton>
                    <span class="text-xs text-gray-400">Step through it action by action, all cards face up.</span>
                  </div>
                </template>
                <p v-else class="text-sm text-gray-400">This hand was saved without its seats, so it cannot be broken down.</p>
              </div>
            </li>
          </ul>
        </template>
      </div>

      <!-- Paste a history -->
      <div v-else id="panel-paste" role="tabpanel" aria-labelledby="tab-paste">
        <p class="text-gray-400 text-sm mb-3">Paste a PokerStars hand history, or this app's PokerStars-format export, to watch it play out.</p>
        <textarea
          v-model="inputText"
          aria-label="PokerStars hand history"
          class="w-full h-64 bg-gray-900 border border-gray-700 rounded-xl p-4 text-xs font-mono text-gray-300 placeholder-gray-500 focus:outline-none focus:border-green-500/50 resize-y"
          placeholder="Paste a PokerStars hand history here...

PokerStars Hand #1: Hold'em No Limit ($1/$2) - 2026-04-01 12:00:00 ET
Table 'Holdem Simulator' 6-max Seat #1 is the button
Seat 1: Player1 ($200 in chips)
..."
        />

        <div v-if="parseError" class="mt-3 bg-red-900/20 border border-red-800/30 rounded-lg px-4 py-3 text-sm text-red-400">
          {{ parseError }}
        </div>

        <div class="flex flex-wrap items-center gap-3 mt-4">
          <UButton color="primary" size="lg" @click="parseAndLoad">
            Load &amp; Replay
          </UButton>
          <UButton variant="outline" color="neutral" size="lg" @click="loadSample">
            Load Sample Hands
          </UButton>
          <span class="text-xs text-gray-400">Supports single or multiple hands. All cards shown face-up.</span>
        </div>
      </div>
    </div>

    <!-- Viewing phase -->
    <div v-if="phase === 'viewing' && hand" class="max-w-[100rem] mx-auto px-4 py-4 flex gap-4 items-start">
      <div class="flex-1 min-w-0">
      <!-- Top bar -->
      <div class="flex items-center justify-between mb-4">
        <div class="flex items-center gap-3">
          <UButton variant="ghost" color="neutral" size="sm" icon="i-lucide-arrow-left" @click="backToInput">Back</UButton>
          <span class="text-xs px-2 py-0.5 rounded bg-blue-900/40 text-blue-400 uppercase font-bold tracking-wider">Replay</span>
          <span class="text-sm text-gray-400">Hand #{{ hand.handId }}</span>
          <span class="text-xs px-2 py-0.5 rounded bg-gray-800 text-gray-300 uppercase">{{ currentStreet }}</span>
          <span class="text-xs text-gray-500">{{ stakeLabel(hand.stakes.sb, hand.stakes.bb) }}</span>
        </div>
        <!-- Hand selector -->
        <div v-if="parsedHands.length > 1" class="flex items-center gap-2">
          <UButton size="xs" variant="ghost" color="neutral" :disabled="selectedHandIndex === 0" @click="selectHand(selectedHandIndex - 1)">Prev</UButton>
          <span class="text-xs text-gray-500">{{ selectedHandIndex + 1 }} / {{ parsedHands.length }}</span>
          <UButton size="xs" variant="ghost" color="neutral" :disabled="selectedHandIndex >= parsedHands.length - 1" @click="selectHand(selectedHandIndex + 1)">Next</UButton>
        </div>
      </div>

      <!-- Table -->
      <PokerTable :player-count="hand.players.length">
        <template #community>
          <PlayingCard
            v-for="(card, i) in visibleBoard"
            :key="i"
            :card="card"
            :face-up="true"
            size="board"
          />
          <div
            v-for="i in (5 - visibleBoard.length)"
            :key="'empty-' + i"
            class="w-[clamp(3rem,7.6cqw,5rem)] aspect-[5/7] rounded-lg border border-dashed border-green-800/40"
          />
        </template>

        <template #pot>
          <div class="text-center text-yellow-400 font-bold text-sm font-mono tabular-nums min-w-[5rem]">
            Pot: {{ money(pot) }}
          </div>
        </template>

        <template #seat="{ seatIndex }">
          <PlayerSeat
            v-if="hand.players[seatIndex]"
            :name="hand.players[seatIndex].name"
            :chips="playerChips.get(hand.players[seatIndex].name) ?? hand.players[seatIndex].chips"
            :position="hand.players[seatIndex].position"
            :hole-cards="hand.players[seatIndex].holeCards"
            :show-cards="true"
            :is-hero="false"
            :is-active="activePlayer === hand.players[seatIndex].name"
            :folded="playerFolded.has(hand.players[seatIndex].name)"
            :eliminated="false"
            :stake-level="3"
            :peekable="false"
            :last-action="playerLastAction.get(hand.players[seatIndex].name) || null"
            :current-bet-amount="playerBetThisRound.get(hand.players[seatIndex].name) || 0"
          />
        </template>
      </PokerTable>

      <!-- Playback controls -->
      <div class="flex items-center justify-between mt-4 bg-gray-900/80 border border-gray-700/50 rounded-xl px-4 py-3">
        <div class="flex items-center gap-2">
          <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-skip-back" :disabled="stepIndex <= 0" @click="stepBack" />
          <UButton
            size="sm"
            :color="playing ? 'warning' : 'primary'"
            :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
            @click="togglePlay"
          >
            {{ playing ? 'Pause' : 'Play' }}
          </UButton>
          <UButton size="xs" variant="ghost" color="neutral" icon="i-lucide-skip-forward" :disabled="stepIndex >= actionQueue.length - 1" @click="stepForward" />
        </div>

        <div class="flex-1 mx-4">
          <div class="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
            <div class="h-full bg-green-500 rounded-full transition-all duration-200" :style="{ width: `${progressPct}%` }" />
          </div>
        </div>

        <div class="flex items-center gap-3">
          <span class="text-xs text-gray-500 tabular-nums">{{ stepIndex + 1 }} / {{ actionQueue.length }}</span>
          <div class="flex gap-1">
            <button
              v-for="s in [{ label: '0.5x', ms: 2000 }, { label: '1x', ms: 1000 }, { label: '2x', ms: 500 }, { label: '3x', ms: 333 }]"
              :key="s.ms"
              class="px-2 py-0.5 rounded text-[0.6rem] font-semibold transition-colors"
              :class="speed === s.ms ? 'bg-green-700/60 text-green-200' : 'text-gray-500 hover:text-gray-300'"
              @click="setSpeed(s.ms)"
            >
              {{ s.label }}
            </button>
          </div>
        </div>
      </div>

      <!-- Action log -->
      <div class="mt-4 bg-gray-900/60 border border-gray-800/60 rounded-xl p-4 max-h-48 overflow-y-auto">
        <div class="text-[0.6rem] text-gray-500 uppercase tracking-wider mb-2">Action Log</div>
        <div class="space-y-0.5">
          <div
            v-for="(step, i) in actionQueue"
            :key="i"
            class="text-xs font-mono px-2 py-0.5 rounded transition-colors"
            :class="{
              'bg-green-900/30 text-green-300': i === stepIndex,
              'text-gray-500': i < stepIndex && i !== stepIndex,
              'text-gray-700': i > stepIndex,
              'text-cyan-400 font-semibold': step.type === 'street',
              'text-yellow-400': step.type === 'award',
            }"
          >
            {{ step.description }}
          </div>
        </div>
      </div>

      <!-- Keyboard hint -->
      <div class="mt-3 text-center text-[0.55rem] text-gray-700">
        Space = play/pause &middot; Arrow keys = step &middot; Esc = back
      </div>
      </div>

      <!-- Stats panel (right side) -->
      <div v-if="visibleBoard.length >= 3 && playerAnalyses.length > 0" class="hidden xl:block w-80 shrink-0 sticky top-4">
        <div class="bg-gray-900/80 backdrop-blur-sm border border-gray-700/50 rounded-xl overflow-clip text-sm h-[min(calc(100vh-6rem),800px)] flex flex-col">
          <div class="px-4 py-2.5 border-b border-gray-700/50 shrink-0">
            <span class="text-xs font-semibold uppercase tracking-wider text-gray-400">Hand Analysis</span>
            <span class="text-[0.55rem] text-gray-600 ml-2">{{ currentStreet.toUpperCase() }}</span>
          </div>
          <div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            <div
              v-for="pa in playerAnalyses"
              :key="pa.name"
              class="rounded-lg p-2.5 border"
              :class="pa.isWinner
                ? 'bg-green-900/30 border-green-500/50 ring-1 ring-green-500/20'
                : pa.folded
                  ? 'bg-gray-800/20 border-gray-800/30 opacity-40'
                  : pa.isLeader
                    ? 'bg-green-900/20 border-green-700/30'
                    : 'bg-gray-800/40 border-gray-800/40'"
            >
              <div class="flex items-center justify-between mb-1">
                <div class="flex items-center gap-1.5">
                  <span class="text-xs font-semibold" :class="pa.isWinner ? 'text-green-300' : pa.isLeader ? 'text-green-400' : 'text-white'">{{ pa.name }}</span>
                  <span class="text-[0.55rem] text-gray-600">{{ pa.position }}</span>
                  <span v-if="pa.isWinner" class="px-1.5 py-0.5 rounded text-[0.55rem] font-bold uppercase tracking-wider bg-green-600/30 text-green-300 border border-green-500/30">Winner</span>
                </div>
                <span class="text-xs font-mono text-gray-400">{{ pa.cards }}</span>
              </div>

              <!-- Win amount -->
              <div v-if="pa.isWinner && pa.winAmount > 0" class="text-sm font-bold text-green-400 mb-0.5">
                Won {{ money(pa.winAmount) }}
              </div>

              <div class="text-xs font-semibold" :class="pa.folded ? 'text-gray-600' : pa.isWinner ? 'text-green-200' : 'text-white'">{{ pa.handDesc }}</div>

              <template v-if="!pa.folded">
                <!-- Equity bar -->
                <div class="flex items-center gap-2 mt-1.5">
                  <div class="flex-1 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :class="pa.equity >= 50 ? 'bg-green-500' : pa.equity >= 25 ? 'bg-yellow-500' : 'bg-red-500'"
                      :style="{ width: `${Math.max(2, pa.equity)}%` }"
                    />
                  </div>
                  <span class="text-xs font-mono tabular-nums w-10 text-right" :class="pa.equity >= 50 ? 'text-green-400' : pa.equity >= 25 ? 'text-yellow-400' : 'text-red-400'">{{ pa.equity }}%</span>
                </div>

                <!-- Draws -->
                <div v-if="pa.draws.length > 0" class="mt-1">
                  <div v-for="d in pa.draws" :key="d.type" class="text-[0.6rem] text-blue-400/70">
                    {{ d.type }} ({{ d.outs }} outs)
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
