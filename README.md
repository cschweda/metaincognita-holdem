![No Limit Hold'em Simulator](public/og-image.png)

# No Limit Hold'em Simulator

**[Live Demo](https://holdem.metaincognita.com/)**

> **This is a free, open-source, single-player educational tool** -- no real money, no gambling, no multiplayer. The simulator itself is serious: twenty logged audit rounds, real-time equity calculations, an observed-stats opponent HUD, and 27 bots with distinct playing styles. It just happens to also have funny commentary. Think of it as a poker training tool that doesn't take itself too seriously.

| | |
|---|---|
| ![Setup screen](public/screenshot01.jpg) | ![Your turn at the table: coach advice, numbers and the read on the opponent who bet](public/screenshot02.jpg) |
| *Setup: choose opponents, stakes and stack depth* | *Your turn: the coach's advice, the numbers behind it, and the read on the opponent who bet* |
| ![TV Broadcast mode](public/screenshot03.jpg) | ![Bot Analysis Report](public/screenshot04.jpg) |
| *TV Broadcast: Mon & Chorman call the action, all cards face-up* | *Bot Analysis: 3,000-hand simulation with observed vs target stats* |

A browser-based No-Limit Texas Hold'em cash-game simulator with 27 heuristic bot opponents (7 fictional teaching bots and 20 pro-inspired personas), real-time hand analysis, live text commentary, session stats, a career ladder, and hand replay. Built for learning poker strategy through practice and observation. There is no AI model and no server: every bot decision is hand-written TypeScript running in your tab.

### How It Works (short version)

- **Where it runs.** A static Nuxt 4 single-page app (`ssr: false`), built with `yarn generate` and served by Netlify. No backend, no accounts. The only outbound request the deployed site makes is a cookieless Plausible page-view ping.
- **Where state lives.** The live table is a set of Vue refs in `app/composables/useGameState.ts` (players, pot, street, the full five-card runout, the action log). `app/pages/index.vue` owns the page flow (setup → table → timeout/busted), dealing, showdown, tilt and hand recording; `app/composables/useGameEngine.ts` runs the betting rounds. Three Pinia stores sit beside it: `heroProfile` (an in-memory 10-hand window on how you play), `nemesis` (the persistent book on you) and `career` (the bankroll ladder). The game page is kept alive across routes and its bots pause while you are on another page.
- **One hand.** `dealNewHand` builds and Fisher-Yates-shuffles a deck with `Math.random`, deals two cards to each seat, burns and deals the whole board up front, and moves the button. `postBlindsAndStartBetting` posts the blinds, then `runBettingRound` walks the seats until nobody is left to act: a bot waits a random "thinking" delay and decides; the hero's turn stops the loop until you click or press a key. Every action goes through `applyEngineAction` in `app/utils/bettingEngine.ts`, which clamps raises to the legal minimum and to the stack. When a street starts, `startBettingRound` decides who has to act: nobody, if at most one player has chips left and owes nothing to an all-in. `advanceStreet` reveals the next street, or runs the board out when at most one player still has chips. At hand end the last player standing takes the pot; otherwise `calculateSidePots` and `awardPots` (`app/utils/sidePots.ts`) split it by each player's total investment over the five-card board, with every chip that went in (folded players' included) paid out. Bot tilt, your hero model and the hand record are updated, and you click **Deal Next Hand**. A bot that is out of chips is marked eliminated: from the next deal its seat gets no cards, no blind and no button, and position labels are laid out for the players still in.
- **One bot decision.** `index.vue` takes the seat's configured stats, applies tilt (`applyTilt`), looks up the persona's consistency by the seat's preset, and builds a read on you (the session window, blended with the Nemesis book and scaled by that bot's familiarity when Nemesis is on), which it passes only while you are still in the hand. It passes those plus the bot's own two cards, the street-visible board, pot, bet to call, stack, seat label, whether the bot acts last among the players who can still act, whether the bet it faces is yours, and table context to `decideBotAction()` in `app/utils/botDecision.ts`. That function re-slices the board to the current street, rolls for a misplay, applies hero adaptation and table flow to a copy of the profile, runs the preflop or postflop branch logic, and applies a stack-commitment rule to the result. It returns `fold`, `check`, `call` or `raise` with a raise-to amount. See [Preflop Decision Flow](#preflop-decision-flow) and [Postflop Decision Flow](#postflop-decision-flow).
- **What is saved.** Only `localStorage`: the current session and its hands (`holdem-session-stats`), the career (`holdem-career-v1`), the Nemesis book (`holdem-nemesis-v1`), three commentary slider values, four table preferences (coach mode, chip unit, auto-deal, collapsed panel cards), and the debug-log switch. See [Persistence](#persistence).
- **How it is checked.** `yarn test` runs 86 Vitest files (1,909 tests). Four of them are regression gates on bot strength: the [exploit probe](#exploit-probe-adversarial-validation) plays nine degenerate scripted strategies against a pro lineup and fails if any wins 10 bb/100 or more, the [composite probe](#composite-probe-round-8) measures single deviations from a solid baseline, the [style probe](#style-probe) fails if the bots' read of your style can be turned against them, and the [leak probe](#leak-probe-round-15) plays the shove lines at the tables the others never sat at: short-handed, unequal stacks, the depths in between. GitHub Actions runs `yarn test` on every pull request and on pushes to `main`.
- **Debug log.** Off by default. `holdemLog('on')` in the browser console makes that browser print each decision and each finished hand; the live per-decision lines show only your own hole cards, and bot cards appear in the block printed after the hand ends. See [Debug Hand Log](#debug-hand-log-browser-console).

### Sound
- **Chips, cards and a casino around you** -- cards being shuffled and dealt, chips going in, a knock on the felt for a check, a bell when it is your turn, and a tune for how your own hand turned out. Behind it is the murmur of a busy casino floor
- **Two switches in the top bar, on every page** -- one for the game, one for the crowd. Both start on and your choice is remembered. Browsers keep a page quiet until your first click or key press
- After you fold, the bots finish quickly, so you hear only the raises, the new board cards and the pot being pushed. The crowd plays on the table page and in Hand Replay; the other pages are quiet

### Bot AI
- **Card-aware decisions** -- bots evaluate their actual hole cards and the visible board, not random probabilities
- **Combo-weighted preflop ranges** -- hole cards map to a percentile in a ranked 169-hand list (pairs 6 combos, suited 4, offsuit 12), shifted by position and persona; a 25% VPIP bot plays the top 25% of dealt hands
- **Chen and Chen+ scores** -- shown in the stats panel and the bot-thinking pill; bots use them only as a fallback
- **Board texture analysis** -- dry/wet, ace-high, low, paired, monotone — changes c-bet rates, barrel frequency, and bet sizing
- **Kicker-aware hand strength** -- top pair scores 0.38 (deuce kicker) to 0.48 (ace kicker) on a 0–1 scale
- **SPR awareness** -- stack-to-pot ratio is measured against the pot before the bet being faced, so an overbet does not read as commitment. Facing a bet on the flop or turn with a top-pair-or-better hand and SPR under 2, the bot shoves; deep SPR lowers c-bet frequency
- **Overbet defense** -- on the flop, top-pair-class hands fold more the further a bet goes past pot size; two pair mixes in folds against bets over 1.5x pot; trips and better never fold to size alone
- **Check-raises** -- a bot that checked and is then bet into raises more often, scaled by board texture
- **Position-aware 3-betting** -- 3.5x the open out of position, 3.0x in position, adjusted by aggression and the persona's size multiplier
- **Street-aware barreling** -- turn card analysis (Q or higher helps the raiser, a third card of a suit slows the barrel), river scare-card discounts on bluffs
- **Preflop escalation** -- separate 3-bet, 4-bet and 5-bet logic with per-persona frequencies and size-aware defense
- **Short stacks** -- below 12bb facing any bet, pure shove-or-fold (top 25–35% from late position, 18–28% elsewhere, tighter when calling a shove); from 12bb to 25bb normal play with any raise costing 40% of the stack promoted to all-in
- **Blocker-adjusted draws** -- flush draws discounted 5%, open-enders 10%, gutshots 18%
- **Hero adaptation** -- bots adjust to your last 10 hands, and with Nemesis on, to a persistent book
- **Table Flow** -- bots adjust when a player is dominating or they are running cold or hot (20-hand rolling window)
- **Table reads** -- a calling-station table (check-heavy, most flops reach showdown) gets thinner river value bets and fewer river bluff-raises
- **River polarization** -- on the river, bots bet monsters and air; top-pair-class hands either check or make a small thin-value bet; weaker made hands check
- **Range-shape personalities** -- per-persona `styleBias` (Degreanu plays suited connectors wider, Phellmuth favors big cards), `limpFreq`, `betSizeMult` (small-ball vs big-bet), and `overbetFreq` (Twan's 1.2-1.5x pot river bets)
- **Board-relative hand strength** -- a pair that is entirely on the board is not the bot's pair; "two pair" using a board pair, board trips, and played-the-board rivers are scored as the marginal hands they are, not monsters; two pair, sets and straights are marked down on a four-flush board, and a one-card flush by how many higher cards of the suit are still out
- **Size-aware turn and river defense** -- continuation against a bet is anchored to the defense frequency the bet size implies, split across multiway defenders
- **Hero bet-sizing exploitation** -- after four strong and four weak showdowns, bots detect whether your big bets mean value or bluffs and adjust how often they continue against a bet you made
- **Minimum raise** -- the betting engine raises an undersized raise to the legal minimum (current bet plus the last full raise increment, at least one big blind) unless the player is all-in for less
- **Short all-in raises** -- an all-in below the minimum raise does not reopen the betting: players who have already acted must call the difference or fold, and may not raise. Short all-ins that together amount to a full raise over the last full bet do reopen it
- **Explicit draw detection** -- hand classification uses actual flush and straight draw detection, so bottom pair is a made hand, not a draw; a draw counts only when one of the bot's own cards takes part in it
- **Per-persona tilt** -- Phellmuth (2.5x) tilts after one lost pot; Pvey (0.3x) needs ten in a row
- **Consistency system** -- each decision has a 1–12% chance (by persona) of being an off-strategy misplay
- **27 bot personas** (7 fictional + 20 pro) with VPIP/PFR/aggression/bluff/tilt/consistency profiles plus range-shape, limp, and sizing personalities

### Real-Time Analysis
- **Expected Value (EV)** -- live +EV/-EV display when facing a bet, with pot odds integration
- **Monte Carlo equity engine** -- 1,000 simulated runouts against random opponent hands, never against the bots' actual cards
- **Equity against a bet** -- facing a postflop bet, the call is judged on equity discounted for the fact that a bettor does not hold a random hand
- **Pot odds** -- side-by-side percentage comparison (Your Equity vs Need), with pass/fail verdict; the price is capped at your stack
- **Real-time outs and draws** -- flush, OESD, gutshot, overcards, full house, trips draws with exact hit probability; only draws one of your own cards takes part in
- **6-max range charts** -- 169 hands ranked by EV, position-aware from UTG (14.9% of dealt hands) to BTN (41.8%)
- **Opponent reads** -- an "About this opponent" card follows the action to the player you are up against: a plain-English type ("calls a lot"), one instruction, a confidence level, nine observed stats (VPIP, PFR, aggression, 3-bet, fold to 3-bet, flop bet, fold to flop bet, showdown, wins at showdown), and what they have turned over at showdown
- **Coach** -- an action in capitals with a raise size ("RAISE TO $7"), a sentence describing the spot, how firm the advice is, and how the opponent changed it; one click plays it. Three modes: Before (advice first), After (you decide, then the coach reviews it), Off

### Live Text Commentary
- **3-way mode selector** -- Off / Hero POV (default) / TV Broadcast. Defaults to Hero POV every session. Switch freely during play. TV mode confirms before flipping cards face-up mid-hand.
- **Pause button** -- in the top bar, in every mode (key `P`): bots hold, the inactivity clock stops, and the bet controls lock until you resume. The TV panel's own pause button does the same thing
- **Hero POV** -- first-person analysis commentary, straight play-by-play from your perspective
- **TV Broadcast** -- Chorman Nad & Mon LeEachern style dual-voice (homage to Norman Chad & Lon McEachern). All bot cards shown face-up, like watching WSOP on TV. Confirmation alert before enabling.
- **Several hundred scripted lines** -- roughly 850 across 39 pools in `app/utils/commentaryQuips.ts`, plus lines built in `useCommentary.ts`. Chorman: ex-wife jokes, self-deprecating humor, poker puns, persona-specific references (Gaplan/Sweathogs, Phellmuth/tantrums, Twan/durrrr), and asides about commentating a simulation of bots. He names players in action quips: "Degreanu there. Another one bites the dust."
- **Mon LeEachern analytical phrases** -- board texture, player reads, pot dynamics, tilt detection, street transitions, showdown analysis
- **Inter-voice banter** -- Chorman reacts to Mon's analysis ("What Mon said. I understood about half of it."), Mon reacts to Chorman's jokes ("...Anyway. Back to the poker.") — just like the real WSOP broadcasts
- **Position-aware commentary** -- Mon includes table position on interesting plays: "Degreanu folds Ah Qd from the cutoff facing a raise. Disciplined." Chorman reacts to questionable position plays: "From under the gun with THAT?" Street-aware — no outs/draws mentioned after the river.
- **Three independent voice sliders** -- Mon Analysis (depth), Chorman Style (quips↔strategy), Chorman Frequency (every play → rare). Frequency slider gates ALL Chorman speech — turn it down to let Mon lead.
- **Chorman strategic mode** -- slide "Chorman Style" toward strategy and he drops real poker analysis: outs math, bet-sizing reads, board danger alerts, equity calls. At 50%+, Chorman prefers Mon-banter and strategic observations over quips. Slide toward quips for pure comedy. Default 30% serious.
- Text only: the commentators have no voices (the table's own [sounds](#sound) are separate)

### Career Mode
- **Persistent bankroll** -- start with $150 at Micro; every session's result banks into your career
- **Six-tier ladder** -- lineups toughen as you climb: fictional fish at Micro, leaky pros mid-stakes, the elite (Pvey, Ceese, Twan) at Nosebleed. From Medium up the bots also make the coach's play for a growing share of their decisions (8% to 30%), so each stake is harder than the last ([measured](#audit-log))
- **Real bankroll rules** -- move up with 5 buy-ins of the next stake (and 100 hands at your tier), forced down under 2 buy-ins, career over if you can't cover a Micro buy-in
- **Run history** -- busted and retired careers archive to a hall of fame (peak bankroll, peak tier, hands)
- **Locked tables** -- a career session is six-handed at 100bb with five opponents drawn from the tier's roster, Hero POV commentary and Nemesis on. Movement is evaluated only when a session ends; reloading mid-session refunds the buy-in
- All pacing numbers in `holdem.config.ts` → `career`

### Nemesis Bots
- **Bots keep a book on you** -- one persistent, decay-weighted model of your leaks (500-hand half-life; old reads fade as you improve)
- **Familiarity matters** -- each persona exploits you only as hard as its own history with you: a stranger plays you straight, a 300-hand regular plays the full exploit
- **Scouting report** -- every bot's profile modal shows what they know ("Folds to 3-bets 68% → 3-betting you wider") and their familiarity tier, up to Nemesis
- **Always learning, opt-in exploitation** -- career sessions always face the book; quick-play has a "Bots Remember You" toggle (default off). One-click reset.
- **Fair by default, study on demand** -- the "bot is thinking" pill shows a bot's hand strength and reasoning only after you fold; the setup screen's **Show Bot Thinking: Always** toggle reveals it mid-hand for study (and says so: your stats will flatter you)

### Tools & Export
- **Full hand evaluator** -- all 9 ranks, wheel/steel wheel detection, kicker tie-breaking
- **Fisher-Yates shuffle** with chi-squared verified uniformity across 10,000 deals
- **PokerStars hand history export** -- PokerStars cash-game format (header, blind posts, `bets` / `raises X to Y`, uncalled bets, showdown order, mucked hands, kicker qualifiers, side pots, summary). It has not been loaded into a commercial tracker (see [Known Issues](#known-issues))
- **Hand replay** -- two modes per hand: "Watch" (non-interactive step-through, all cards up, pause/study) and "Practice" (interactive, make different decisions, compare outcomes)
- **Hand detail modal** -- click any hand for its PokerStars-format history, copy to clipboard, replay, analyze
- **Interactive bot analysis** (`/analysis`) -- run a 3,000-hand browser-side simulation (heads-up + 6-player + 8-player, pro personas only) with metrics, bot stats, auto-selected interesting hands with insights (leaks, good plays, teaching moments), and downloadable PokerStars-format hand histories per table size
- **Hand review** (`/replay-hand`) -- opens on the hands of the current session: a plain-words title for each ("Lost $16 at showdown with As and Ks to Dom Twan"), filters, stars, and for any hand a street-by-street breakdown with the pot going into each street and the coach's note where it would have played differently. Any hand replays on the table, all cards face-up: play/pause, speed control (0.5x-3x), step forward/back, keyboard shortcuts, action log. A second tab takes a pasted PokerStars hand history, or this app's own export. See [Hand Review](#hand-review-replay-hand).
- **Local persistence** -- the current session and its hands are saved in your browser (localStorage); export them as JSON, CSV or PokerStars-format text anytime. Starting a new session replaces the saved one. No accounts, no cloud, no serverless.
- **Debug hand log** -- opt-in console log of every decision and every finished hand, switched on with `holdemLog('on')`; `holdemHands()` / `holdemCopy()` return recent hands whether or not it is on. Bot hole cards are printed only after the hand ends; see [Debug Hand Log](#debug-hand-log-browser-console).

## Known Issues

Everything the reviews and audits through Round 20 (December 2026) found is fixed and logged in the [Audit Log](#audit-log), with these exceptions logged there as open or accepted (Round 17, finding 1; Round 16, finding 4; Round 15, findings 8, 23 and 24): folding one pair to the bots' river bets still earns about 3 to 5 bb/100; the big blind folds most hands to a small raise with callers in front, which measures as mostly correct; and practising a hand again on `/replay` seats the table from the session's defaults, not the hand's own. `yarn audit` reports no advisories. The rest are caveats on the PokerStars export:

- **It has not been loaded into a commercial tracker.** The export follows the PokerStars cash-game format and round-trips through this app's own importer; import into PokerTracker, Hold'em Manager or similar is untested.
- **Some showdown wording is unconfirmed for lack of samples.** The showdown rules were derived from about 420 genuine PokerStars hold'em hand histories in open-source parser test suites and reproduce 785 of the 787 shown-hand descriptions there. Those samples do not settle the kicker qualifier on two same-named flushes or on four of a kind, or the wording of a straight flush and a royal flush; and the qualifier for the better of two three-of-a-kind hands is inferred.
- **A voluntary show of a losing hand is not modelled.** A beaten hand that need not be shown is always written `mucks hand`.
- **Simulator hands on `/analysis` have no hero**, so a mucked hand's cards appear nowhere in their histories.
- **Hands recorded before 2026-11-11 hold end-of-hand stacks**, so their exported seat stacks are approximations. Hands recorded since store the stack at the deal.

## Table of Contents

- [How It Works (short version)](#how-it-works-short-version) -- architecture, the hand loop, one bot decision, what is saved, how it is checked
- [Known Issues](#known-issues) -- what is still open after the 2026-11-11 review
- [Features](#features) -- poker table, hand analysis, ranges, HUD, betting, bot configurator, tilt, consistency, sessions, replay, stats, commentary, debug log
- [How the Bot Intelligence Works](#how-the-bot-intelligence-works) -- start here if you're wondering whether this is "AI"
  - [No AI, No Cloud, No Network](#no-ai-no-cloud-no-network) · [Where the Pro Stats Come From](#where-the-pro-stats-come-from) · [How a Stat Becomes a Decision](#how-a-stat-becomes-a-decision) · [Why Do It This Way?](#why-do-it-this-way)
- [How Bot Behavior Works](#how-bot-behavior-works) -- the full technical pipeline
  - [Poker Realism (audits)](#poker-realism-v0132--two-professional-audits) · [How This Compares to Pro Tools](#how-this-compares-to-pro-level-simulators) · [Persona Config Fields](#persona-config-fields)
  - [Chen Score](#chen-score--classic-preflop-hand-strength) · [Chen+](#chen--this-apps-position--and-style-adjusted-extension) · [Board Texture](#board-texture-analysis) · [Table Flow](#table-flow) · [Table Reads](#table-reads) · [Hero Adaptation](#hero-adaptation)
  - [Preflop Decision Flow](#preflop-decision-flow) · [Postflop Decision Flow](#postflop-decision-flow) · [Exploit Probe](#exploit-probe-adversarial-validation) · [Composite Probe](#composite-probe-round-8) · [Testing Approach](#testing-approach)
- [Tech Stack](#tech-stack)
- [Bot Simulation Script](#bot-simulation-script) -- headless bot-vs-bot simulation
  - [Analysis Report](#analysis-report) · [Usage](#usage) · [What It Tracks](#what-it-tracks) · [Interpreting Results](#interpreting-results) · [Multi-Run Analysis](#multi-run-analysis)
- [Getting Started](#getting-started)
- [Project Structure](#project-structure)
- [Configuration](#configuration)
- [Test Suites](#test-suites) -- 1,909 tests across 86 files
- [Poker Glossary](#poker-glossary)
- [Security](#security) -- red/blue audit log
  - [Architecture & Threat Model](#architecture--threat-model) · [Audit Log](#audit-log) · [Security Headers](#security-headers) · [Accepted Risks](#accepted-risks)
- [Roadmap](#roadmap)
- [Future Enhancements](#future-enhancements)
- [Influences](#influences) -- Poker Academy Pro, PokerStars, Full Tilt, 2+2, Sklansky, ESPN WSOP
- [What Makes This Different](#what-makes-this-different)
- [License](#license)

## Features

### Poker Table
- 2-8 player tables with proper seat layout and position badges (UTG, MP, CO, BTN, SB, BB)
- Casino-dark aesthetic: emerald felt, walnut rail, gold accents
- Cards with CSS 3D flip animations
- **The table moves** (`useTableMotion.ts`): cards are pitched from the button, bets slide out and are gathered into the pot, folded cards slide away face down, the board is dealt, and the pot is pushed to each winner. Nothing waits for it, and it is off for anyone whose system asks for reduced motion
- Click any unfolded opponent's cards to peek at their hand (learning tool; nothing gates it). Until a card is face up its rank and suit are not in the page at all
- Each seat is a nameplate with an avatar, the stack, and the position badge on its corner; your seat is marked YOU and your cards are dealt larger
- Chips a player has put in this street sit on the felt in front of them with the amount, and a gold dealer button marks the button seat
- Cards, chips and the button are sized against the table's own width (CSS container units), not the window's, so the table holds together when the side panels take their share of the row
- **The table page fits the window.** In a window at least 1280 px wide and 632 px tall the page does not scroll: the commentary, the table and the side panel are three columns of the window's height. The table is drawn as large as the space left above the bet controls allows (16:10, limited by width or by height, whichever runs out first). In the side panel the coach, the numbers and the opponent card keep their size and the hand log takes what is left, scrolling inside its own card. In a window under 864 px tall some secondary lines give way (the opponent's summary sentence and shown hands, the plain Chen score, the coach's session count). If the cards still do not fit, the side panel scrolls by itself; the page does not. In a smaller window the page stacks and scrolls as before
- **On a phone held upright the table stands up too.** Below 640 px wide it becomes a tall rounded rectangle: you at the bottom, opponents up both sides and across the top, and a clear band in the middle for the board. The top bar shrinks to icons. On a 390 × 844 phone the table, the turn message and the Fold, Call and Raise buttons are on screen together; on a shorter phone the buttons are a short scroll away
- **Session, Ranges and the full breakdown open as dialogs.** The top bar has Session (hands, results, bankroll, milestones, export, new session) and Ranges (opening and re-raising ranges for your position); the Numbers card has a "Full breakdown" link (equity, chance of each hand, pot odds, implied odds, expected value, stack-to-pot ratio, draws). While one is open the table keys do nothing and auto-deal waits. At a showdown the Numbers card gives its place to the Result card
- **$ / BB switch** in the top bar: every chip amount on the table (stacks, bets, pot, bet controls, coach sizes) is shown in dollars or in big blinds. The hand log, commentary and exports stay in dollars
- The app shell and table are dark; a color-mode toggle appears only on the bot gallery (`/bots`) and replay (`/replay`) pages
- A slim top bar on every route links back to the metaincognita.com hub

### Real-Time Hand Analysis
- **Hand strength**: Chen score + Chen+ (position/style-adjusted), preflop tier (Premium/Strong/Playable/Marginal/Trash), contextual hand descriptions ("Top Pair, Ace-kicker", "Nut Flush Draw")
- **Equity**: Monte Carlo simulation (1,000 iterations, about ±1.6% standard error at 50% equity) against random opponent hands, preflop and postflop alike (AA heads-up 85%, AKs 67%, AA 6-way 49%); on the river the board is complete, so only the opponents' hands are sampled
- **Hand improvement probabilities**: Per-rank % chance of making each hand by the river (e.g., "Flush: 19.2%", "Two Pair: 32.4%")
- **Equity against a bet**: a player who bets is not holding a random hand, so when you face a postflop bet the recommendation, the pot-odds verdict and EV use a discounted figure: `e × (1 − d × (1 − e))`, where `e` is the vs-random equity and `d` is 25% plus 35% × (bet ÷ pot before the bet), capped at 60%. A 60% hand becomes 46% against a pot-size bet and 51% against a third-pot bet; a near-nut hand barely moves. The result never falls below your chance of completing a flush or straight draw. This is a simple correction, not a range model. The vs-random equity is still shown
- **Draws and outs**: Flush draws, straight draws (OESD/gutshot), overcards, set draws with hit probability by next card and by river. Outs are counted as distinct cards — a card that completes both a flush and a straight is one out — and each draw lists the exact cards that complete it. A flush or straight draw counts only when one of your hole cards takes part (four of a suit on the board with none in your hand is everyone's draw, not yours). Trips count every card that fills them up, including the ones that pair your other hole card (K-5 on K-K-9 is 7 outs). A pocket pair above the board is labelled an overpair
- **Pot odds**: Side-by-side percentage comparison (your equity vs the equity the call needs), with ratio shown as secondary reference, pass/fail verdict. The price is capped at your stack: facing a bet bigger than you can call, the call is your all-in amount and the part of the bet you cannot cover is taken out of the pot
- **Expected Value (EV)**: `equity x (pot + call) - call`, with the same equity and capped call -- green for +EV (profitable call), red for -EV
- **SPR**: Stack-to-Pot Ratio with strategic guidance (low/medium/high SPR advice)
- **Rule of 2/4**: Quick mental math approximation alongside exact calculations — multiply outs by 4 on the flop (two cards to come) or by 2 on the turn (one card). A flush draw with 9 outs is ~36% on the flop, ~18% on the turn. Slightly overestimates with many outs.
- **Action recommendation**: FOLD / CHECK / CALL / RAISE with position-aware reasoning per street. Preflop it reads the action as well as the Chen score and position: with nothing to call it never says fold; facing a raise, premium hands re-raise, strong hands call, playable hands call in late position or from the big blind and otherwise fold, and a raise so large the call needs more than 45% equity is a call only with a premium hand. Postflop, facing a bet, the call is recommended only when your equity against a bet covers the price the pot is laying (strong draws get a little implied-odds slack), and the reasoning names both numbers. This is the action the [Coach](#coach) starts from.

### Coach

The first card of the side panel (`app/utils/coach.ts`, `app/components/CoachCard.vue`). The action comes from the recommendation above; the coach adds the table around it.

- **The advice is measured.** `yarn probe:coach` seats a hero who does exactly what the coach says at the bots' table (see [Coach Probe](#coach-probe)). It makes about +44 bb/100 there at 100 big blinds, and wins from heads-up to eight-handed (Round 15's table in the [Audit Log](#audit-log)); before December 2026 it lost about 12, and nothing in the test suite had ever played its advice. `tests/coach-probe.test.ts` fails if it stops winning.
- **Equity is not the whole answer.** Equity against random hands flatters a medium hand: second pair heads-up shows about 80%. So the equity-based answer is checked against what the hand actually is (`handStrength`: nothing, a pair below top pair, top pair or an overpair, two pair, three of a kind or better, counting only what the hole cards add) and against how much raising there has been:
  - raising a bet takes top pair or better (two pair or better on the river), or a draw with 12 or more outs
  - after you have been raised on a street, only two pair or better raises back (three of a kind or better the second time). Top pair calls one raise and folds to a second. Less than top pair folds unless it has a strong draw at the right price
  - calling with no pair needs a real draw (8 or more outs at the right price) or a small bet (4 or more outs, 20% or less to call)
  - a pair below top pair calls only a small bet: one that needs 25% or less on the flop, 22% on the turn, 20% on the river
  - a pair below top pair is bet on the flop and checked on the turn and river
  - before the flop, a pot raised twice (a 3-bet) is continued with tens or better and ace-king, raising again only with jacks or better and ace-king suited; a pot raised three times is continued with jacks or better and ace-king suited, raising only with aces and kings

- **A raise has a size.** Opening: 2.5 big blinds (3 from the blinds) plus one for each limper. Re-raising an open: 3 times the raise in position, 3.5 out of position, plus one raise per caller. Raising again after that: 2.3 times the last raise. Betting after the flop: about two-thirds of the pot for value, half the pot for a thin value bet, a little over half as a semi-bluff. Raising a bet after the flop: three times the bet. A raise that would put in most of the stack (60% after the flop, 50% for a 3-bet, 40% beyond) becomes all-in. Sizes are whole chips at $1/$2 and above and quarter-chips below, never under the legal minimum or over the stack
- **It describes the spot.** Before the flop the advice opens with what has happened: "One player limped in.", "Kabe Gaplan raised to $5 and one player called.", "Ann re-raised you to $20."
- **Who bet matters.** Facing a bet after the flop, the equity the call is judged on moves with the bettor's read: down 6 points for a player who rarely bets or plays few hands, down 5 for one who calls a lot, down 3 for a tight-aggressive one, up 4 for a loose-aggressive one, up 7 for one who raises constantly. An early read (under 15 hands) counts for half and a fair read (under 40) for 80%. The card says when this happened and what the figure became
- **Two plays change against a player who calls too much** (not facing a bet, and only when that player is your one opponent left in the hand): one pair that would have been checked is bet for value, 35% bigger than usual; a semi-bluff is checked instead, because a bluff needs a fold
- **How firm.** The bar under the advice re-judges the same spot six points of equity weaker and six stronger (one Chen point before the flop) and shows the split: 50% for the advice itself, 25% for each neighbour. One colour means the answer does not change. It is a sensitivity check, not a solver's mixed strategy
- **Play it.** On your turn a button under the advice plays it, raise size included. The bet controls also get a **Coach size** button that sets the raise to the coach's size
- **Before / After / Off** (saved in `holdem-coach-mode`). *Before* shows the advice as soon as you are dealt in. *After* shows nothing until you have acted, then lists each decision of the hand against what the coach advised at that moment: the same action is a match (a raise must also be within 0.6 to 1.6 times the coach's size), an action that carried 25% or more of the bar is close, anything else differs. *Off* hides advice and stops reviewing. The card keeps a session count of decisions that matched
- Every way of acting (buttons, hotkeys, a queued pre-action, the play-it button) is reviewed. A hand ended by the inactivity timeout is not
- **The same spot always reads the same.** The win chance is a simulation of 1,000 runouts; it is seeded from your cards, the board and the number of opponents, so the number and the advice do not change while you look at them. It is still a sample, good to a point or two
- The coach never sees an opponent's cards. Its read on a player is built only from recorded hands at this table

### Hand Ranges
- 6-max cash game opening ranges by position, as shares of the 1,326 dealt combos: UTG 14.9%, UTG+1 17.0%, MP 22.0%, CO 29.9%, BTN 41.8%, SB 35.9%, BB defend 39.7%, and 85% for the heads-up button. Five-handed the first seat opens like MP and four-handed like CO. The coach raises exactly these hands when it is first in. Each is the strongest hands down to a cut-off, and each range shows its hand-type and combo counts
- All 169 starting hands ranked by expected value
- Expandable lists categorized by pairs, suited, and offsuit hands
- In-range indicator showing whether your current hand falls within each range
- Facing-aggression ranges: 3-bet (8.3%), call-vs-3-bet (12.1%), 4-bet (3.8%), call-vs-4-bet (5.1%), 5-bet (1.4%, QQ+)
- Each range's one-line description is generated from its hand list (`describeRange`), so the text and the highlighted hands cannot disagree
- These charts are a study reference for the hero (`app/utils/ranges.ts`). Bots do not read the position charts; they use the same ranked 169-hand list with their own VPIP/PFR thresholds (see [Preflop Decision Flow](#preflop-decision-flow))

### Opponent Reads

The "About this opponent" card (`app/utils/observedStats.ts`, `app/utils/opponentRead.ts`, `app/components/OpponentCard.vue`). Everything on it is parsed from the hands recorded at your table, never from a persona's configured numbers.

- **Which opponent.** The card follows the action: the player who bet on this street, else the last player to raise in the hand, else the last caller, else your only remaining opponent, else whoever is acting. A folded player is never picked. Click a name to hold the card on that player; "follow the action" releases it
- **The read.** A type, one sentence about the player and one instruction:

| Type | Shown as | When (on the adjusted numbers below) |
|------|----------|--------------------------------------|
| Maniac | raises constantly | VPIP 36% or more and aggression 1.8 or more |
| Loose-aggressive | loose and aggressive | VPIP 28% or more and aggression 1.3 or more |
| Calling station | calls a lot | VPIP 28% or more and aggression under 0.9 |
| Nit | plays few hands | VPIP under 16% |
| Tight-aggressive | tight and aggressive | VPIP under 24% and aggression 1.2 or more |
| Passive | rarely raises | aggression under 0.7 |
| Balanced | solid so far | none of the above |

- **Small samples.** There is no read under 5 hands. From 5 hands the read is marked early, from 15 fair, from 40 solid. The numbers the type is decided on are pulled toward an ordinary player (26% VPIP, 18% PFR, as many bets as calls) with the weight of 8 hands, so five folded hands are not yet a nit. The stat tiles show the raw figures
- **Nine stats**, each with its sample in the tooltip: VPIP, PFR, aggression (bets and raises per call), 3-bet (re-raised when facing exactly one raise), fold to 3-bet (opened, was re-raised, folded), flop bet (the last preflop raiser bet a flop nobody had bet), fold to flop bet (first answer to that bet, until someone raises it), showdown (flops seen that reached one), wins at showdown (split pots count). A stat with no chances yet shows a dash
- **Tips.** Up to three specific lines, each needing at least 5 chances: folds to 65% or more of flop bets, or 30% or fewer; folds to 65% or more of re-raises; re-raises 12% or more of opens; bets 80% or more of flops after raising, or 35% or fewer; limps 40% or more; sees 45% or more of flops to showdown
- **Seen at showdown.** The last three hands the player turned over, with what they did on the river: bet it with no pair ("Bluffed the river with King-high"), called a bet with one pair or less, bet it with two pair or better, or simply showed. A hand no better than the five cards on the table counts as nothing: 3-2 on K-K-7-4-9 is a bluff, not a pair of kings. A shown bluff or light call is quoted as a tip
- The link at the foot of the card opens that bot's profile, with the Nemesis scouting report on what it knows about you

### Betting Controls
- Fold / Check / Call buttons with live amounts and tooltips
- Size presets choose a raise size; the raise button (or `R`) is what puts the chips in, and it always shows the amount. Before the flop the presets are 2.5x, 3x and 4x the big blind, or of the raise you face. After the flop they are 1/3, 1/2, 3/4 and the whole pot, plus all-in on every street. A pot-fraction raise is measured against the pot after you call: raise-to = chips you already have in + the amount to call + fraction × (pot + the amount to call). With nothing to call that is simply the fraction of the pot. The default size is half the pot
- Presets below min-raise are dimmed and disabled with tooltip explanation
- Minus and plus buttons step the size by one big blind, and a slider runs from min-raise to all-in
- **Coach size** (coach mode Before, when the coach advises a raise) sets the size to the coach's
- The line beside the presets shows what it costs to call and the pot odds
- The controls stay on screen for the whole hand, dimmed and inert until it is your turn, so the page does not jump when the action reaches you
- Exact-amount box (dollars), applied on Enter or when you leave the field
- Raise amounts are raise-to totals, clamped between the min-raise and all-in. All-in is your remaining stack plus the chips you already have in front of you this street (a big blind with 198 behind and 2 posted is all-in to 200)
- When a short all-in raises over you after you have acted, the Raise button and sizing controls are hidden: you may only call the difference or fold
- Prominent bankroll display with running P&L and +/- from starting stack
- **Pre-action queuing**: "Check / fold" and "Pre-check" / "Pre-call" buttons while bots are acting. A queued call is for the price shown when you queued it (the chip reads `CALL $X`): if a raise changes the price before your turn, the queue is dropped and you decide. A queued check is dropped as soon as there is something to call. A queued "Check / fold" folds to a bet and checks when checking is free. Cancel anytime before your turn.
- **Fold guard**: when checking is free, the first press of Fold (button or `F`) only asks, and a second press folds. A double click or a held key does not count as the second press. Facing a bet, Fold works at once
- **Hotkeys on your turn**: `F` fold, `C` check or call, `R` raise to the amount on the raise button (applied as a call when a short all-in has closed your raise). At any time at the table: `A` switches auto-deal, `P` pauses or resumes, and `D` deals the next hand once one is over. Keys pressed with Cmd, Ctrl or Alt held are left to the browser, and no table key works while a dialog (a bot profile, the session, the ranges, the full breakdown) is open over the table. They are bound only while the game page is the active route.

### Bot Configurator

The setup screen shows your full table roster with inline controls. Each bot can use a named persona, a quick-select preset, or fully custom stats.

**7 Fictional Personas** -- each with a distinct playstyle and exploitable leak (values from `holdem.config.ts`):

| Persona | VPIP | PFR | Aggression | Bluff | 3-Bet | Donk | Limp | Tilt | Consistency | Leak |
|---------|------|-----|------------|-------|-------|------|------|------|-------------|------|
| Tight Tony | 14% | 11% | 0.85 | 8% | 5% | 5% | 20% | 1.0x | 95% | Folds too much to 3-bets, won't bluff rivers |
| Loose Lucy | 38% | 22% | 1.10 | 14% | 10% | 18% | 45% | 1.0x | 92% | Plays too many hands, especially suited junk |
| Aggressive Alex | 26% | 22% | 1.40 | 20% | 16% | 12% | 0 | 1.2x | 93% | Over-bets draws, 3-bets too wide |
| Calling Carl | 30% | 12% | 0.60 | 8% | 4% | 22% | 65% | 0.8x | 90% | Calls too much postflop, rarely raises |
| Tricky Tina | 24% | 18% | 1.15 | 16% | 12% | 8% | 10% | 1.0x | 94% | Slow-plays big hands, check-raises too often |
| Solid Sam | 22% | 17% | 1.00 | 12% | 8% | 4% | 0 | 0.6x | 97% | Very few leaks -- the baseline the composite probe plays |
| Wild Wendy | 34% | 28% | 1.50 | 25% | 22% | 20% | 0 | 1.3x | 88% | Massive over-aggression, huge bluff frequency |

**20 Pro Player Bots** -- modeled after real-world poker legends with per-persona tilt and consistency (all have `donkBetFreq` 0):

| Pro | VPIP | PFR | Aggression | 3-Bet | Tilt | Consistency | Extras | Style |
|-----|------|-----|------------|-------|------|-------------|--------|-------|
| Hill Phellmuth | 18% | 11% | 0.95 | 2.8% | 2.5x | 96% | limp 55%, big-card bias | Tight and limpy, massive tilt after losses |
| Naniel Degreanu | 30% | 19% | 1.05 | 4.2% | 0.5x | 96% | limp 15%, sizes 0.85x, suited-connector and pair bias | Small-ball, suited connectors from any position |
| Ihil Pvey | 25% | 20% | 1.45 | 6.3% | 0.3x | 99% | sizes 1.05x | Rare mistakes, almost untiltable |
| Boyle Drunson | 27% | 20% | 1.40 | 4.9% | 0.4x | 96% | pair and suited-connector bias | Power poker, loves pairs and big pots |
| Tennifer Jilly | 30% | 15% | 0.90 | 3.5% | 1.3x | 91% | limp 35% | Unpredictable tight/loose mix |
| Lhil Paak | 26% | 20% | 1.20 | 5.6% | 0.6x | 93% | | Unorthodox, analytical |
| Entonio Asfandiari | 28% | 22% | 1.30 | 5.6% | 0.9x | 94% | | Charismatic aggressor, constant pressure |
| Kabe Gaplan | 25% | 18% | 1.00 | 4.2% | 0.8x | 95% | | Steady, solid fundamentals |
| Bean-Robert Jellande | 38% | 25% | 1.35 | 7.0% | 1.4x | 90% | limp 10% | Fearless gambler, big bluffs |
| Mike the Mouth | 28% | 22% | 1.25 | 5.6% | 2.2x | 91% | | Solid until tilt |
| Mhris Coneymaker | 29% | 18% | 1.05 | 4.2% | 1.1x | 92% | limp 20% | Online grinder, occasional overplays |
| Rhip Ceese | 24% | 19% | 1.25 | 4.9% | 0.3x | 98% | | Near-zero leaks, ice cold |
| Utu Sngar | 30% | 25% | 1.50 | 7.7% | 1.2x | 93% | sizes 1.1x | Fearless, erratic |
| Sanessa Velbst | 28% | 23% | 1.40 | 8.4% | 0.8x | 95% | suited-ace bias | Relentless 3-bettor |
| Serik Eidel | 21% | 17% | 1.05 | 4.2% | 0.3x | 98% | | Tight, patient, untiltable |
| Dom Twan | 32% | 26% | 1.50 | 8.4% | 0.5x | 95% | sizes 1.2x, overbets 18% | "durrrr" hyper-LAG, big bluffs |
| Aatrik Pantonius | 24% | 20% | 1.25 | 6.3% | 0.4x | 97% | | Calm, precise |
| Ncotty Sguyen | 30% | 20% | 1.15 | 4.9% | 1.2x | 91% | limp 15% | Loose-aggressive, tilts on bad beats |
| Cohnny Jhan | 22% | 18% | 1.10 | 4.2% | 0.5x | 97% | | Old-school TAG, patient |
| Krynn Benney | 25% | 21% | 1.30 | 6.3% | 0.6x | 95% | | Modern high-roller style |

**How pro stats are derived:** The 20 pro persona stats are hand-crafted archetypes, not pulled from a PokerTracker or HendonMob database. Each profile is built from publicly known playstyle characteristics -- interviews, televised hands, training content, and community consensus about how these players approach the game. VPIP/PFR values reflect the player's documented tight-or-loose tendencies. Aggression, bluff frequency, and tilt multipliers are tuned to match the player's public reputation (a famously tilt-prone player gets a high tilt multiplier; a "poker robot" gets near-zero). Consistency values reflect perceived technical precision. The goal is _recognizable playstyle archetypes_ for learning, not exact replication of real-world database stats. All pro persona names use swapped initials to avoid identity appropriation.

**Table composition:**
- **Pro count selector**: 0 / 1 / 2 / 3 / All pros per table (default: All)
- **Shuffle Players** button to redraw the roster (click repeatedly)
- **Inline swap dropdown** on each seat to pick any persona or preset
- **PRO badge** on pro bots
- The generated roster has no duplicate personas

**6 Quick-Select Presets** for instant archetype assignment (presets carry no tilt multiplier, limp, donk or sizing fields, so those fall back to the defaults):

| Preset | VPIP | PFR | Aggression | Style |
|--------|------|-----|------------|-------|
| Nit | 12% | 9% | 0.70 | Ultra-tight, folds everything marginal |
| Tight | 18% | 14% | 0.90 | Solid, conservative, few leaks |
| TAG | 22% | 18% | 1.20 | The winning style -- selective but aggressive |
| LAG | 30% | 24% | 1.40 | Wide range, lots of pressure |
| Loose-Passive | 35% | 14% | 0.50 | Calls everything, rarely raises |
| Maniac | 40% | 32% | 1.60 | Plays almost every hand, maximum aggression |

**Custom Sliders** -- the setup screen's "Advanced: Bot Configuration" panel has the first four per bot; during play, a bot seat's settings control opens a profile modal with all six and a reset-to-persona button:

| Stat | Range | What it controls |
|------|-------|------------------|
| VPIP | 10-50% | How many hands the bot plays (tight vs loose) |
| PFR | 5-40% | How often it raises preflop (passive vs aggressive) |
| Aggression | 0.3-2.0 | Multiplier on postflop bets and raises |
| Bluff Frequency | 3-30% | How often it bets with nothing |
| Creative Frequency | 1-15% | How often it slow-plays trips or better and opens suited hands just outside its range |
| 3-Bet Frequency | 3-25% | Per-opportunity re-raise rate facing an open |

**Dynamic features:**
- **Auto-naming**: Bot names update when stats drift from the preset ("Loose Lucy" becomes "Aggro Lucy" if you crank aggression). Consistency and tilt multiplier are looked up by the seat's persona preset, not its display name, so a renamed bot keeps its persona's values. A quick-select preset has neither and plays at the defaults (95% consistency, 1.0x tilt)
- **Plain-English summary**: Real-time description of what all sliders mean together

### Tilt System
- Only bots tilt, and only from pots they actually played (a call, raise or all-in, or reaching showdown). Folding preflop neither tilts nor calms
- **Triggers**: three lost pots in a row (divided by the persona's tilt multiplier, minimum one), or losing a pot larger than 30% of the table's starting stack while still in the hand
- **Phellmuth (2.5x)**: tilts after 1 lost pot. **Pvey (0.3x)**: needs 10 in a row
- **Effect at 1.0x**: mild tilt (severity 0.5) adds VPIP +4 points, PFR +2, aggression +0.15, bluff frequency +3 points; full tilt (severity 1.0, at five straight losses or a big-pot loss) doubles those. Everything is multiplied by the persona's tilt multiplier, with VPIP and PFR capped at 1.5x their base values. 3-bet, 4-bet and 5-bet frequencies rise slightly too
- Winning a pot resets the loss counter. Tilt lasts 3-6 hands from the moment it starts, then clears
- Visual indicator: "TILTED" (orange) or "FULL TILT" (red, pulsing) badge on the nameplate, driven by the effective severity (raw severity x multiplier, FULL TILT at 0.8 or more)

### Consistency System
- Each persona has a consistency rating (0.88-0.99)
- Before each decision the bot rolls against it. On a miss it makes an off-strategy play instead of running its normal logic:
  - not facing a bet: check 80% of the time, otherwise a small stab of 30-50% pot
  - facing a big bet (more than 10bb or 30% of its stack): fold 92%, call 8%
  - facing a normal bet: fold 45%, call 50%, small raise 5%
  - holding two pair or better postflop it never folds on a misplay (it calls, or occasionally raises a normal bet)
- **Near-perfect (0.98-0.99)**: Ihil Pvey, Rhip Ceese, Serik Eidel -- misplay 1-2% of decisions
- **Very disciplined (0.95-0.97)**: Solid Sam, Aatrik Pantonius, Cohnny Jhan, Boyle Drunson, Naniel Degreanu
- **Mostly solid (0.92-0.94)**: Utu Sngar, Lhil Paak, Entonio Asfandiari, Mhris Coneymaker
- **Inconsistent (0.88-0.91)**: Wild Wendy, Calling Carl, Bean-Robert Jellande, Mike the Mouth, Tennifer Jilly, Ncotty Sguyen

### Session Management

- **The setup screen fits a wide window.** From 1024 px it is two columns (your table on the left, the options on the right) and the Deal Me In button stays at the bottom of the window however long the page is.
- **5-minute hero timeout**: after five minutes without a hero action the current hand is finished without you: you fold, the pot goes to whoever is left (if more than one bot is still in, the rest of the board is dealt and they go to showdown), and the hand is recorded through the normal end-of-hand path, so the chips you had put in are that hand's loss and the bots' chips stay on the table. A pause screen offers "Resume Playing" (deals a fresh hand) or a return to setup. In career mode the timeout ends the session and banks your current stack.
- **Bust-out**: showdown results display first, then "Buy More Chips" (re-buy) or "Cash Out". In career mode there is no free re-buy: a felted hero gets only "Back to Career", which settles the session against the bankroll
- **Re-buy** (quick play only): starts a new session at the original starting stack with a fresh table. The new session replaces the saved one.
- **New Session** (Session tab) at a running table starts the new session from the stack in front of you, not from the original buy-in
- **Hand result panel**: the profit shown after a hand is the change in your stack over that hand
- **Busted bots buy back in** for a starting stack at the next deal (`session.botRebuyEnabled`). Without it one bot ended up with every chip and the table was heads-up inside eighty hands. In **career mode** they do not: a busted seat leaves the rotation (no cards, no blind, no button, no refilled stack), the position labels are laid out for the number of players still in (two left is heads-up, D/SB and BB), and when every bot is busted the table shows "You busted the whole table." and the only way on is **Leave table**
- **A split pot is a split.** When two hands tie, the result card says SPLIT POT and names both players, whichever of them the odd chip went to.
- **A bet nobody matched goes back to the bettor** when betting is over (`uncalledBet` in `app/utils/sidePots.ts`): a shove of $854 into a $346 stack is a $692 pot, and the winner is shown winning $692, not $1,200
- **Auto-deal** (key `A`, saved in `holdem-auto-deal`) is **off unless you turn it on**. Off, the finished hand stays on the table until you deal the next one (`D`), with **every hand face up, folded ones included**, so the whole table can be studied. Hands that folded (yours too) are see-through and tagged, so the solid cards are the ones that went to the end. On, the next hand is dealt 3 seconds after one ends (`session.autoDealDelayMs`); it waits while the game is paused or a dialog is open over the table. The switch is in the top bar and, larger, beside the Deal Next Hand button.
- **Auto-save**: the session is written to localStorage when it starts, after every hand, and on tab close
- **Speed after fold**: bot thinking delays drop from 0.8-2.0s to 0.15-0.35s once you have folded
- **Stats navigation preserves game state**: the game page is kept alive, so you can open Stats mid-hand and come back to the same table. Bots pause while you are away.

### Action Status Indicators
- **Bot thinking**: Centered pill between table and bet controls with bouncing dots. The insight lines (Chen score, made hand, draws) appear only after you fold — or all the time with the setup screen's **Show Bot Thinking: Always** study toggle, which knowingly reveals hidden cards
- **Your Turn**: Amber pill with call amount or "check or bet" hint
- **Pre-action queue**: Shows queued action with cancel button

### Stat Tooltips
- Hover any dotted-underlined label for an explanation
- Covers: Equity, Chen Score, Chen+, Position, Pot Odds, EV, SPR, Draws & Outs, Recommendation

### Persistence

The app is fully local — no accounts, no cloud, no serverless functions. Everything it keeps is in `localStorage`:

| Key | Written by | Contents |
|-----|-----------|----------|
| `holdem-session-stats` | `useSessionStats.ts` | The current session: stakes, stack, counters, and every hand record (cards, board, action log, time, blinds, button, and for each player the hole cards, the stack at the deal and, for bots, the preset and any changed strategy numbers). One session only: starting a new game or re-buying overwrites it |
| `holdem-career-v1` | `stores/career.ts` | Bankroll, tier, session history, archived runs, and any session in progress |
| `holdem-nemesis-v1` | `stores/nemesis.ts` | The decay-weighted book on the hero and per-persona familiarity counts |
| `holdem-norman-silence`, `holdem-lon-analysis`, `holdem-norman-serious` | `useCommentary.ts` | The three TV-mode voice sliders |
| `holdemHandLog` | `utils/devHandLog.ts` | Set to `on` when the console hand log has been switched on; absent otherwise |
| `holdem-coach-mode` | `composables/useTableCoach.ts` | `before`, `after` or `off` |
| `holdem-chip-unit`, `holdem-auto-deal` | `pages/index.vue` | Table switches: dollars or big blinds, and auto-deal |
| `holdem-starred-hands` | `pages/replay-hand.vue` | Hands starred on the review page, as `session:hand` strings (anything else in the key is dropped on read) |
| `casino-game-sound`, `casino-floor-sound` | `utils/casinoAudio.ts` | The two sound switches: `1` on, `0` off |
| `holdem-panel-v1` | `components/PanelCard.vue` | Which side-panel cards are collapsed |

- Nothing mid-hand is saved: a reload returns you to the setup screen, and a career session in progress is refunded
- Career and Nemesis payloads are shape-validated on load and fall back to a fresh state if unusable; a session payload that fails its shape check is discarded
- If the session outgrows the storage quota the game keeps running and logs one console warning; stats then stop surviving a reload
- Export anytime: JSON, CSV, or PokerStars-format hand history text
- The stats page (`/stats`) and the replay page (`/replay`) read the same `holdem-session-stats` key
- Future idea: browser-side SQLite (e.g. sql.js/OPFS) for cross-session hand-history queries — still with zero server code

### Debug Hand Log (browser console)

`app/utils/devHandLog.ts` is an opt-in debugging aid. It ships in every build but prints nothing, not even a banner, until `holdemLog('on')` has been run in that browser's console. The switch is stored in `localStorage` (`holdemHandLog` = `on`); `holdemLog('off')` removes it.

- **Per decision** (when on): `useGameEngine.applyAction` prints one line for every action by every player as it happens: hand number, street, position, name, hole cards (**the hero's only; a bot's line shows `--`**), visible board, stack in bb, pot, SPR, amount to call with pot odds, and the action with the share of stack and pot it commits. Lines are flagged `>>>` for an all-in, a bet that leaves under 6bb behind, a commitment of half the stack or more, or a tilted actor.
- **Per hand** (when on): at hand end `index.vue` prints one flat text block: stakes, pot, winner, board, every seat's position, cards, stack before and after, amount invested, result and tilt (raw and effective), then the full action log.
- **Bot hole cards are printed only after the hand.** The per-decision lines run while the hand is live and never carry a bot's cards, so an open console cannot be used to play the hand in front of you. The per-hand block, which lists every seat's cards, prints once the hand is decided; to see what a bot held when it acted, read its decision line against that block.
- **Helpers on `window`**: `holdemHands(n)` returns the last `n` hand blocks as text (default 10; up to 200 are kept in memory for the page's lifetime) and `holdemCopy(n)` copies them to the clipboard (or prints them if the clipboard is blocked). Finished hands are kept in memory whether or not the log is on, so both work after the fact.
- With the log on, a banner reading `HOLDEM HAND LOG ON` is printed once when the game page mounts.

### Hand Review (`/replay-hand`)

The page opens on **This session**: every hand you have played since the session began, newest first. Nothing is uploaded; it reads the same `localStorage` record the Stats page does.

- **One line per hand**: number, your seat, your cards, what happened in plain words, the board, how many of your decisions matched the coach, and your result. "Folded on the turn, $14 in." "Won $3 without a showdown." "Split the pot with a straight."
- **Filters**, each with its count: All, Played (chips put in by choice, so a folded blind is not one), Won, Lost, Showdowns, Big pots (20 big blinds or more), Coach differed, Starred.
- **Stars** mark hands to come back to (`holdem-starred-hands`).
- **Open a hand** for the street-by-street breakdown: Preflop, Flop, Turn, River, each with the cards dealt, the pot going into the street, how many players were left, and every action in order with yours highlighted. Where the coach would have played a decision differently, its note sits under that street. Below: every player's cards, the hand they made, who folded, who was paid, and any uncalled bet returned.
- **Replay on the table** steps through the hand action by action with all cards face up. Prev and Next walk the hands the list is showing, so a filter is also a playlist.
- **Review hand** beside the Deal Next Hand button at the table opens the hand just played, with "3 of 5 decisions with the coach" under it.
- **Paste a hand history** (second tab) takes a PokerStars cash-game history or this app's export, one hand or many. `?hand=` in the URL does the same.

The breakdown is built from the same PokerStars text the export writes, read back by the parser the replay uses (`utils/handReview.ts`), so the amounts on this page, in an exported file and in the replay are one set of numbers. The coach's verdicts are saved with each hand from this version on; older hands show the breakdown without them.

### Hand Replay (`/replay`)
- Open a hand on the stats page and click **"Practice"** to replay it interactively (**"Watch"** sends the same hand to the `/replay-hand` step-through viewer instead)
- Same hole cards, same board, same players and positions, and each player's recorded stack at the deal (hands recorded before stacks were stored start everyone at 100bb)
- Hero gets full bet controls at each decision point to try different lines
- Bots run the same decision function again, so their actions can differ from the original. Each opponent is seated from what the hand record kept: the preset the seat was built from, and its own strategy numbers if its sliders had been moved. It plays that full strategy (sizing, style bias, limp and donk frequencies) with the preset's consistency roll. Hands recorded before presets were stored fall back to matching the bot's name. There is no tilt and no hero adaptation in replay
- **Comparison panel** at showdown: Original result vs Replay result with profit difference
- **"Replay Again"** button to try the same hand multiple times

### Live Text Commentary

**Note: this is text commentary, not speech.** Lines appear in a scrolling panel to the left of the table -- there is no voice synthesis, and nobody speaks. Think of it as reading a live transcript of a poker broadcast, not listening to one.

If you've ever watched the World Series of Poker on ESPN, you know the magic of Lon McEachern and Norman Chad calling the action. Lon delivers the smooth play-by-play -- who raised, who folded, what hit the board. Norman provides the color commentary -- the jokes, the self-deprecating humor, the ex-wife references, the absurd analogies. Together they turned poker broadcasts into appointment television. This feature is a text-based love letter to that experience -- you read the banter as the hand plays out, line by line, in real time.

The commentary panel sits to the left of the table and provides a constant stream of real-time text reactions to every action in every hand. Two modes run simultaneously in the background, so switching between them is instant -- you never miss a line.

#### Hero POV (default)

The Hero POV mode reads like the internal monologue of a player sitting at the table. It only knows what you know: your hole cards, the community board, bet sizes, and opponent actions. It never reveals opponent cards or hidden information.

- First-person voice: *"We pick up A♠ K♦. Strong hand."*, *"We fold. On to the next one."*
- Reacts to every action at the table: blind posts, folds, calls, raises, checks, all-ins
- Evaluates your hand against the board: *"We flopped Two Pair!"*, *"Missed the flop completely."*, *"Big draw -- 9 outs."*
- Notes opponent tendencies from their persona profile: *"Tight player raising -- respect it."*
- Opponent cards stay face-down on the table (normal play mode)
- Useful for immersion -- it feels like having a poker coach whispering in your ear

#### TV Broadcast (Chorman Nad & Mon LeEachern)

Switch to TV Broadcast mode and the entire experience transforms. All bot hole cards flip face-up on the table, just like watching the WSOP on television where the camera shows every player's cards while you watch from the couch. Hero still has full agency -- you make all your own decisions -- but now you're playing inside a televised poker broadcast, complete with the commentary team.

**Mon LeEachern** (blue label) calls the action straight: who bet what, who has which hand, what hit the board. Professional, clear, informative. The steady voice that grounds the broadcast.

**Chorman Nad** (amber label) is the color commentary. The goofy puns. The self-deprecating humor. The ex-wife jokes. The absurd analogies. The running commentary that has nothing to do with poker and everything to do with making you laugh while someone shoves all-in with seven-deuce.

Sample lines:
- *"Pure bluff! Betting on hope and a prayer. Mostly hope."*
- *"ALL-IN with THAT?! I've made better decisions at 3 AM at a Waffle House."*
- *"That hand should come with an apology note."*
- *"Smooth call with the best hand. That's how I play... and also how I lose."*
- *"I've seen the future, and someone's going to like it."*
- *"That's poker. The cruelest game ever invented by someone who hated happiness."*
- *"Winner winner, chicken dinner. I never understood that expression. Why chicken? Why not steak?"*

**Persona-specific commentary:** Chorman has custom quips for each of the 20 pro-inspired bots, referencing their real-world counterparts' reputations and quirks:

| Bot | Chorman's Take |
|-----|---------------|
| Hill Phellmuth | Tilt, tantrums, the Poker Brat -- *"If this doesn't go his way, expect fireworks. And by fireworks I mean a tantrum."* |
| Kabe Gaplan | Welcome Back, Kotter -- Sweathogs, Barbarino, Horseshack -- *"Up your nose with a rubber hose -- that's what he's saying to their chip stacks."* |
| Dom Twan | The "durrrr" challenge, online legend lore -- *"He bets like he's allergic to folding."* |
| Boyle Drunson | Super/System, the Godfather of Poker -- *"He wrote the book on it. Literally."* |
| Ihil Pvey | Machine-like precision -- *"I've never seen him blink. Literally never."* |
| Bean-Robert Jellande | Fearless gambler -- *"He'd bluff his own grandmother. And probably has."* |
| Mike the Mouth | Solid until tilt -- *"If he loses this one, clear the blast radius."* |
| Rhip Ceese | Legend, near-zero leaks -- *"Playing against him is like playing against a wall. A very expensive wall."* |
| Utu Sngar | Genius reads -- *"Fearless and brilliant. A terrifying combination at a poker table."* |
| Serik Eidel | The Quiet Assassin -- *"You won't hear him coming. You'll just hear your chips leaving."* |
| Entonio Asfandiari | The Magician -- *"He makes your chips disappear. Get it? Magician?"* |
| Kabe Gaplan | *"Horseshack would be raising here too. 'Ooh ooh ooh, Mr. Kotter!'"* |

...and custom lines for Tennifer Jilly, Sanessa Velbst, Aatrik Pantonius, Ncotty Sguyen, Mhris Coneymaker, Cohnny Jhan, Krynn Benney, Naniel Degreanu, and Lhil Paak.

**Why this exists:** I built this because I genuinely enjoy Norman and Lon's commentary. The WSOP broadcasts are as much about the commentary booth as they are about the cards. Norman Chad's humor -- the terrible puns, the running gags, the complete inability to take anything seriously while analyzing serious poker -- is a huge part of what makes watching poker fun. This feature tries to capture a fraction of that energy. It's not meant to replace the real thing (nothing could), but if you've ever smiled at "My ex-wife..." or groaned at one of Norman's puns, this mode is for you.

**Voice controls (TV Broadcast mode):**

In TV Broadcast mode, three sliders appear below the mode selector:

| Slider | What it controls | Default | Range |
|--------|------------------|---------|-------|
| **Mon Analysis** | Depth of Mon's card/hand/draw analysis, from bare action calls to hand strength, draw callouts and board texture. | 60% | 0--100% |
| **Chorman Style** | Quips at one end, strategy at the other: how often Chorman's line is a real observation (outs, sizing, board danger) instead of a joke. | 30% toward strategy | 0--100% |
| **Chorman Frequency** | "Every play" to "Rare": the chance Chorman stays silent on a routine action. | 40% silence | 0--90% |

Chorman **always** reacts to: bluffs, all-in shoves with junk, big laydowns (folding premium hands or made hands), slow-plays, showdown results, coolers/bad beats, and foreshadowing. The frequency slider only affects routine actions where his commentary is entertaining but optional.

The sliders let you dial in your preferred experience: crank Chorman to max for comedy, dial him down for focus, turn Mon's analysis up to learn, or strip it to bare action calls for a clean broadcast feel.

**Hand-specific commentary:** Chorman's lines aren't just random -- they react to what's actually happening:
- **Pocket pairs**: Specific quips for aces ("The hand that launched a thousand bad beat stories"), kings ("The first best hand at losing to an ace on the flop"), queens, jacks
- **Board texture**: Monotone flops ("If you don't have a flush draw, it's time to panic"), paired boards, all-broadway, all-low, ace-high
- **River drama**: "The final card. Where dreams come true and nightmares are born. Often simultaneously."
- **Big pots**: "I've had apartments smaller than that pot."
- **Heads-up**: "One on one. Mano a mano. Bot a... boto?"
- **Draw chasing**: "Outs are like friends -- the more you have, the better. I have neither."

**Self-aware moments:** Chorman occasionally acknowledges he's commentating a simulation (a 10% roll when the hero's cards are announced):
- *"These bot names... they seem familiar. I can't quite place the faces though. Probably for legal reasons."*
- *"Playing poker against bots. In a simulation. On a computer. This is the future my guidance counselor warned me about."*
- *"I wonder if the bots know they're bots. Existential poker questions, brought to you by Chorman Nad."*

**Slider reactions:** When you move Chorman's frequency slider by 10 points or more mid-game, he reacts in real time:
- Turned up: *"Oh, you want MORE of me? That's the nicest thing anyone's done since my second wife said 'I do.'"*
- Turned down: *"Oh, I'm being turned down. This feels very familiar. Like every date I've ever been on."*

**Setup screen:** The setup screen offers Off / Hero POV / TV Broadcast before dealing (default: Hero POV, every session). When off, the commentary column is completely hidden and no lines are generated. This is purely optional -- it doesn't affect the simulation in any way.

**Technical details:**
- Both streams generate simultaneously on every game event -- switching modes displays the other stream's full history instantly
- Roughly 850 scripted lines across 39 pools in `commentaryQuips.ts` (action, result, atmosphere, hand-specific, persona, self-aware, slider reactions)
- `UniquePool` tracks used indices per pool and does not repeat a line until the pool is exhausted
- Pro bots have persona-specific quips (a 40% roll on eligible pro actions)
- Foreshadowing peeks at the pre-dealt turn/river cards (~35-40% of applicable situations) — only after you have folded, so the booth can never tip you off about cards still to come
- Auto-scrolls to new lines; pauses auto-scroll if user scrolls up manually
- The three slider values are persisted in localStorage; the on/off choice and mode are not (they come from the setup screen each session)
- Three-column desktop layout at `xl` breakpoint (1280px+): Commentary | Table | Stats

### Stats Page (`/stats`)
The stats page reads the one session stored under `holdem-session-stats` — the session you are playing or the last one you played. Multi-session history came from the Supabase backend removed in v0.18.0 and has not been rebuilt locally: the page's figures cover that one session (the headline reads "Session Profit"), and the **Sessions** tab lists that one session (or nothing).

- **Overview**: hands, profit, won/lost/folded counts, avg pot, win rate, showdown rate, won-at-showdown %, biggest win and loss, profit trend sparkline (last 50 hands, in the order played), performance by position, recent hands (the newest 20, newest first; click to expand details with Watch/Practice/Analyze/Export)
- **Per-hand profit** is your net for the hand: your stack after it minus your stack at the deal. A fold costs what you had put in, a split pot is the partial result, and the hands sum to the session's `totalProfit`
- **VPIP** counts a hand when you call or raise preflop. A walk in the big blind or a checked option does not count; completing the small blind does
- **Hands**: newest hand first. Click any row to open a detail modal -- PokerStars-format hand history with color-coded streets, copy-to-clipboard, and per-hand export
- **Hand Analysis Modal**: Click "Analyze" on any hand for a detailed street-by-street instructional breakdown:
  - Player profiles with playstyle, stats, tilt, and leak descriptions
  - Per-action explanations referencing Chen/Chen+, board texture, hand strength, draws, and the specific bot's persona
  - Showdown summary and personalized key takeaway
- **Export**: all stored hands as JSON, CSV, or PokerStars-format .txt, plus single-hand export. Downloads deal only the hero in, as PokerStars does; the **Watch** link passes `/replay-hand` a copy with every player's hole cards so the viewer can show them
- **Delete**: a single hand or all stored data, with confirmation dialogs. A hand deleted here stays deleted when you return to a table that is still running
- **Winner shown at showdown** for every outcome (win, loss, fold) with cards and amount

### Authentic Deal Sequence
- Fisher-Yates shuffled 52-card deck (statistically uniform, no duplicates)
- Burn cards before flop, turn, and river
- Preflop -> Flop (3) -> Turn (1) -> River (1) -> Showdown. The whole board is dealt when the hand starts and revealed street by street; bot decisions are given only the cards visible on the current street
- Hero sees hole cards face-up; opponents face-down until showdown (or click-to-peek)
- Early wins (everyone folds) don't show undealt streets

## How the Bot Intelligence Works

> **Short version: there is no AI here.** No large language model, no neural network, no machine-learning model, no cloud service, and no API call of any kind. Every bot decision is made by ordinary TypeScript (`app/utils/botDecision.ts`, about 1,900 lines including its simulators) running locally in your browser. The running app makes **zero network requests** to decide anything — once loaded, the game plays the same offline. The "intelligence" is hand-written poker logic plus a random-number generator, and that's the whole story.

This section explains, in plain terms, **where the pro numbers come from**, **how the app turns those numbers into decisions**, and **why it's all deterministic local math** rather than an AI. For the exhaustive, layer-by-layer pipeline (Chen+, board texture, SPR, MDF, hero adaptation, street-by-street barreling), see [How Bot Behavior Works](#how-bot-behavior-works) directly below.

### No AI, No Cloud, No Network

The entire decision engine is the function `decideBotAction()` in `app/utils/botDecision.ts`. When it is a bot's turn, the game hands that function the bot's stat profile, its two cards, the board as dealt so far, the pot, the bet it is facing, its stack, its position, and a little history — and the function returns one of `fold` / `check` / `call` / `raise` (plus a raise-to amount). That's it. To be unambiguous about what is *not* involved:

- **No language model, no neural network.** Nothing is "prompted." There is no model file, no inference step, no training data. Contrast this with PokerSnowie (a neural net trained on billions of hands) or a GTO solver like PioSOLVER (which iterates to a Nash equilibrium) — see the [comparison table](#how-this-compares-to-pro-level-simulators). This app is firmly in the *hand-crafted heuristic* camp.
- **No game server, no API, no gameplay telemetry.** A bot never sends your hand anywhere and never fetches a move. As of v0.18 the game is local-only, and as of v0.19 even the icons are bundled into the build. The one outbound call the deployed site makes is a cookieless [Plausible](https://plausible.io) page-view ping (which page was opened, nothing about your cards, bets or results). Disconnect from the internet and the game plays exactly the same.
- **The only randomness is a random-number generator.** The live game uses `Math.random()`; tests, simulators and probes inject a seeded generator (`mulberry32`) so runs repeat exactly. It is *not* used to pick moves blindly. It is used to hit *frequencies* — each branch computes a rate from the persona's stats and the situation and rolls against it, so two identical spots don't always play out identically.
- **It's fast and private because it's just math.** Each decision is comparisons, multiplications and one hand evaluation. No account, and no hand, bet or result data leaves your device.

### Where the Pro Stats Come From

Every poker player has a statistical fingerprint — the same numbers a tracking HUD (PokerTracker, Hold'em Manager) shows on screen: **VPIP** (how often they voluntarily enter a pot), **PFR** (how often they raise preflop), **AF** (aggression factor), **3-bet%**, **WTSD** (went to showdown), and so on. Each of the 27 personas *is* exactly that — a row of those numbers in `holdem.config.ts`. The full list of fields and what each one controls is in [Persona Config Fields](#persona-config-fields); here we care about how the numbers were chosen.

They are **authored, not scraped and not learned.** Each persona's numbers are informed estimates that combine (a) the player's real-world reputation and era with (b) the published statistical *bands* for that archetype in live full-ring poker. A few examples of the intent:

- **Hill Phellmuth** (Phil Hellmuth) — tight and limpy with a big-card bias and a famously short fuse: `VPIP 18 / PFR 11`, high `limpFreq`, `tiltMultiplier 2.5`.
- **Dom Twan** (Tom Dwan) — hyper-aggressive LAG with oversized bets: `VPIP 32 / PFR 26`, `betSizeMult 1.2`, `overbetFreq 0.18`.
- **Ihil Pvey** (Phil Ivey) — relentless and nearly unreadable: high aggression, `consistency 0.99`, `tiltMultiplier 0.3`.

(The names are deliberately scrambled — this is parody and homage, not a claim to reproduce any real person's actual hand histories.)

Crucially, the numbers are then **validated by simulation, not by a live feed.** The headless simulator (`scripts/simulate.ts`) and the in-engine helpers `simulateBotStats()` / `simulateEscalationStats()` deal thousands of hands and report each bot's *observed* VPIP / PFR / AF / per-opportunity 3-bet% right next to its *configured* targets. The configs were tuned until observed ≈ configured **and** the table-wide stats (preflop fold-outs, flops seen, showdowns, 3-bet pots, all-in %) landed inside the target ranges. In other words, the "realism" is a closed loop you can re-run yourself: change a number, simulate, watch the behavior move. (See [Bot Simulation Script](#bot-simulation-script).)

Two supporting sets of numbers come from the same place:

- **Fictional teaching bots** (Tight Tony, Loose Lucy, …) are deliberately exaggerated archetypes with on-purpose leaks, so you can learn to exploit a "type" before facing a subtler pro.
- **Archetype presets** (Nit / Tight / TAG / LAG / Loose-Passive / Maniac) are textbook templates you can drop onto any seat in the bot configurator.

### How a Stat Becomes a Decision

The idea that ties it all together: a percentage stat is turned into an action by combining a **measurement of the bot's actual hand** with either a **threshold** or a **dice roll** derived from that stat. Two patterns do almost all of the work.

**Pattern 1 — stat as a threshold (preflop hand selection).** The bot converts its two cards into one of the 169 starting-hand classes and looks them up in a fixed, EV-ranked list to get a **percentile**: AA ≈ top 0.5%, QJo ≈ top 16%, 72o = the very bottom. Because the list is *combo-weighted*, "`percentile < VPIP`" literally means "this hand is in the best VPIP% of all hands I could be dealt." So:

- A bot with **VPIP 25%** plays the **top ~25% of hands — not a random 25%.**
- **Position** shifts the percentile (Button −15 points, Cutoff −8, Big Blind −3, UTG +5, UTG+1 +3; the rest 0; the heads-up button, which is also the small blind, −8), because the same cards are worth more when you act last. The full shift applies when opening or facing a single open; facing a 3-bet or more, half of it applies. Measured first in at a six-handed table, Solid Sam opens about 17% of hands under the gun, 22% from middle position, 30% from the cutoff and 37% on the button.
- **Style Bias** shifts it per hand category, so two bots with the *same* VPIP still play *different* hands (Degreanu's suited connectors, Phellmuth's big cards). A small random jitter (at most ±2.5 points) is added last.
- When nobody has raised, a non-blind bot raises the top `min(PFR × 1.6, VPIP)` and may limp the rest of its VPIP range at its `limpFreq`.

**Pattern 2 — stat as a dice roll (frequencies: bluffs, 3-bets, barrels).** For actions that should happen *some percentage of the time*, the engine computes a target rate from the persona's stat (and the situation), then rolls `Math.random()` against it. A 3-bet, for instance, is split into **value 3-bets** (gated by raw card quality vs a threshold from `threeBetFreq`) and **bluff 3-bets** (gated by `Math.random() <` a rate from `threeBetFreq`). Postflop bet/raise rates start from `aggression` and `bluffFreq`, then get multiplied by board texture, position, and SPR before the roll. Over thousands of hands these rolls realize the configured frequencies — which is exactly what the simulator checks.

**A worked example.** It is folded to two different bots in middle position, each dealt **Q♣ J♦ (QJo)**, which ranks around the **top 16%** of starting hands:

- **Tight Tony** (VPIP 14%, PFR 11%): 16% is *outside* his opening range (`min(11% × 1.6, 14%)` = 14%) and outside his VPIP, so he cannot limp it either → **fold.**
- **Loose Lucy** (VPIP 38%, PFR 22%): 16% is well *inside* her opening range (35%) → **open-raise** to about 2.5 big blinds (`2.5 + (aggression − 1) × 0.5`, times her `betSizeMult`).

Same two cards, opposite decisions — and the only thing that changed was one number in a config file. Now say Lucy gets called and the flop comes dry and King-high. As the preflop raiser she has a **range advantage**, so with top pair her c-bet rate starts at 0.85 (strong hand, dry board) and is multiplied by texture, opponent-count, SPR and position factors; the roll clears it and she bets roughly half the pot (dry boards use the smallest base size). Hold the same spot but give her air on a wet, draw-heavy board and the base rate drops to `0.15 + bluffFreq × 0.5` = 0.22 before the wet-board and multiway discounts — she mostly checks.

**Postflop, in one breath.** After the flop the bot scores its *actual* hand on a 0–1 strength scale — made-hand rank, kicker quality, board-relative discounts (a "two pair" that's really one pair plus a pair on the board is marked down), and draw equity with blocker discounts — then buckets it: **monster ≥ 0.55, strong ≥ 0.35, weak-made 0.10–0.35, draw, or nothing < 0.10.** From there the same two patterns apply, filtered through board texture, position (whether the bot acts last among the players who can still act), SPR, who raised preflop, how many players are in, and a few opponent reads. Defensive rules sit on top: **size-aware defense** (on the turn and river, how often a made hand continues is tied to the defense frequency the bet size implies), **overbet defense** (on the flop, a top-pair-class hand continues less often the further a bet goes past pot size; two pair starts mixing in folds past 1.5x pot; trips and better never fold to size alone), and **river polarization** (monsters and air bet; top-pair-class hands check or bet small for thin value; weaker made hands check). The full street-by-street version is in [How Bot Behavior Works](#how-bot-behavior-works).

### Why Do It This Way?

Because the goal is a game that is **fun, instant, and runs anywhere** — not a training solver. Heuristics give recognizable, distinct *personalities* (a solver plays one "perfect" style; these bots each play like *someone*), instant decisions with no install or account, and behavior you can read, tune in the configurator, and re-simulate yourself. The honest trade-off — less bet-sizing granularity and no per-opponent range solving versus a paid tool — is laid out in [How This Compares to Pro-Level Simulators](#how-this-compares-to-pro-level-simulators).

## How Bot Behavior Works

Every decision a bot makes passes through a layered pipeline in `app/utils/botDecision.ts`. The bot doesn't pick randomly -- it evaluates its actual hole cards against the board, adjusts for position and playstyle, considers who's been winning, remembers what the hero tends to do, and then decides based on the combination of all those factors. Each layer is described below.

### Poker Realism (v0.13.2 — two professional audits)

_Historical record._ This subsection logs the realism audit rounds from v0.13 through v0.17 as they were written at the time. Several mechanisms listed here were reworked later (limping returned for some personas, 3-bet frequencies became per-persona config, turn and river defense became size-aware, the test count grew), so treat the numbers below as history. Current behavior is described in [Preflop Decision Flow](#preflop-decision-flow) and [Postflop Decision Flow](#postflop-decision-flow).

The bot decision engine was reviewed from a professional poker perspective across several audit rounds.

**Round 1 — core mechanics (9 fixes):**
- **3-bet sizing**: Position-aware — 3.5x OOP, 3.0x IP (was flat 3.0x)
- **Check-raises**: Bots check strong/monster hands with intent to raise when bet into
- **C-bet frequency**: Scaled by board texture (85% dry, 55% wet) and opponent count (HU/3-way/4+)
- **Kicker differentiation**: Top pair ace kicker (0.48) plays very differently from top pair deuce kicker (0.38)
- **Short-stack push/fold**: Position-aware — BTN/CO shove top 25-35%, EP stays tight at 18-28%
- **Blocker-adjusted draws**: Draw equity discounted per draw type (flush 5%, OESD 10%, gutshot 18%)
- **Overcard equity**: Two overcards (AK on low board) score 0.22-0.25, suited get a bonus
- **Turn/river barreling**: Turn card analysis (high cards = barrel, flush-completing = slow down). River considers scare cards.
- **Donk bets**: Fictional bots lead into the raiser; pro bots use texture-based leading

**Round 3 — solver-adjacent (5 improvements):**
- **River polarization**: Bots only bet monsters (value) and air (bluffs) on the river. Medium hands check. Fundamental GTO concept.
- **Pre-computed opening ranges**: Uses the ranked 169-hand EV list with position shifts instead of Chen+ approximation.
- **Minimum Defense Frequency (MDF)**: Bots compute MDF when facing a bet and defend enough of their range to prevent exploitable over-folding.
- **Hero bet-sizing exploitation**: Bots detect if hero bets big with value and small with bluffs (or vice versa) after 8+ showdown hands, then adjust calling frequency accordingly.
- **Commentator name swap**: Mon LeEachern & Chorman Nad (same initial-swap pattern as the pro player bots)

**Round 2 — advanced dynamics (7 fixes):**
- **SPR awareness**: Shallow SPR (<4) = commit with strong hands, auto-shove monsters. Deep SPR (>12) = cautious, positional play. Affects c-bet, commitment, and raise decisions.
- **Paired board c-betting**: Trips+ bet 1.2x more on paired boards (protect). Overcards/air check 50% more (opponent has trips when continuing).
- **Check-raise texture**: Dry boards 1.4x boost (safe to trap), wet 0.6x (too many draws), paired 1.3x (trap with sets).
- **River fold equity**: Passive opponents' river bets treated as real (0.3x bluff multiplier). Probe bluffs on river vs passive reduced to 0.5x.
- **Strong-hand threshold**: Lowered from 0.40 to 0.35 — all top pairs are "strong" regardless of kicker.
- **Multiway inverse discount**: Monsters discount 20% less in multiway (still profitable). Bluffs discount 15% more (no fold equity).

**Round 4 — statistical audit (6 fixes):** _(historical — several mechanisms below were further reworked by the v0.18 statistical realism overhaul; see CHANGELOG 0.18.x for current behavior)_

A gambling-statistics review across 14,000+ simulated hands (3K×6-max mixed, 3K×6-max pros, 5K×8-max pros, 3K×6-max fictional) identified five systematic deviations from expected NLH distributions. All were fixed and re-validated:

- **Raise-or-fold preflop opens**: Bots now open-raise with their full VPIP range instead of only PFR. Limping is eliminated — matches modern NLH strategy where open-limping is a significant leak.
- **Reduced cold-calling**: Facing a single raise, cold-call ranges narrowed significantly. OOP cold-calls dropped from 75% to 60% of VPIP; IP from 85% to 85% (unchanged). The freed-up hands go to 3-bets, matching the modern 3-bet-or-fold tendency.
- **Increased 3-bet frequency**: Base 3-bet calculation raised from `pfr × 0.35 × aggression` to `pfr × 0.45 × aggression`. Per-bot 3-bet% now ranges from 3-7% (was 0% due to tracking bug — see below).
- **SB 3-bet-or-fold strategy**: Small blind now raises 70% of its defense range (was ~PFR%). Worst postflop position should rarely flat-call. BB raises 45% of defense (has pot-odds discount for flatting).
- **Tilt VPIP cap**: Tilt can only widen a bot's VPIP by 50% of base value (e.g., 20% → max 30%), preventing tilt-prone bots like Hill Phellmuth from becoming unrecognizable. Previously, Phellmuth's tilt inflated his observed VPIP from 20% to 30%+.
- **Per-bot 3-bet% tracking**: Fixed a reporting bug where `threeBetCount` was initialized but never incremented. Now correctly identifies the 2nd+ preflop raise as a 3-bet and attributes it to the player. Also fixed postflop AF to count bets (not just raises) per the standard formula.

**Before/after (3K-hand 6-max averages):**

| Metric | Before | After | Real NLH |
|--------|--------|-------|----------|
| Preflop fold-outs | 28-32% | 44-47% | 40-55% |
| Flops seen | 62-72% | 53-55% | 45-60% |
| Showdowns | 46-53% | 40% | 35-45% |
| 3-bet pots | 22-25% | 26% | 20-30% |
| All-in hands | 20-28% | 18-19% | 10-20% |
| Phellmuth VPIP (cfg 20%) | 30-31% | 24-26% | ≤25% |
| Per-bot 3-bet% | 0.0% (bug) | 3-7% | 3-10% |

**Round 5 — position-aware postflop aggression (7 improvements):**

The postflop decision engine previously made position-blind decisions — a bot on the button played the same as a bot under the gun after the flop. This is a major strategic error: acting last (in position) is the single biggest postflop advantage in poker.

- **IP aggression multiplier (1.25x)**: All postflop betting/raising rates increased 25% when in position. C-bets, turn barrels, river bets, and bluffs all fire more often IP.
- **OOP caution multiplier (0.85x)**: Betting rates reduced 15% when out of position. OOP play is inherently disadvantaged — correct strategy is to check more and let IP player act.
- **IP probe bets**: When checked to in position, bots now bet aggressively with the full range (85% with monsters, 55% with strong hands, 40% with draws, 25% with weak made, bluff-freq with air). Board texture modifies all rates.
- **OOP donk bet reduction**: Pro bots lead into the raiser less often from OOP (15% + aggression × 0.15, down from 25% + aggression × 0.25). Donk-betting OOP is a well-known leak.
- **IP strong-hand raises (22% × aggression)**: Bots raise strong hands ~twice as often in position (was 12% × aggression flat). Extracts more value with the information advantage.
- **IP semi-bluff raises (75% boost)**: Draw semi-bluff raise rate increased from `bluff × aggression × 0.40` to `× 0.75` in position. IP semi-bluffs have both fold equity and draw equity.
- **IP floating**: Bots call with nothing on the flop more often in position (35% of VPIP vs half-pot bets IP, 15% OOP) to steal on later streets.

**Verified at the time** across 36,000+ simulated hands (10 simulation runs with 6 and 8 player tables, pro and fictional bots), with the 810 unit tests the suite then had. Aggression Factor ranges from 1.5 (passive) to 3.2 (hyper-aggressive), matching real player archetypes. All aggregate stats (preflop fold-outs, flops seen, showdowns, 3-bet pots, all-in hands) fall within expected NLH distributions.

### How This Compares to Pro-Level Simulators

This simulator was designed to be **fun and fast** first, realistic second. It runs in a browser and every bot decision is immediate, not the seconds-to-minutes that solver-based tools require. The comparison below is the author's own assessment, not a measurement:

| Dimension | This App | PokerSnowie (~$85/yr) | PioSOLVER (~$250) |
|-----------|----------|----------------------|-------------------|
| **Preflop ranges** | 169-hand ranked list with position shifts | Neural-net trained on billions of hands | Exact Nash equilibrium per spot |
| **Postflop decisions** | Heuristic: hand strength buckets + texture + position + SPR | Neural-net: continuous equity estimation | Exact: iterates to equilibrium (30s-5min per spot) |
| **River play** | Polarized (monsters + bluffs bet, some thin value, medium checks) | GTO-balanced value/bluff ratios | Perfectly balanced by definition |
| **MDF defense** | Heuristic: turn/river continuation scaled to bet size | Built into neural net | Exact calculation |
| **Opponent adaptation** | Hero tendencies, fold-to-c-bet and sizing tell (session + Nemesis book), one table-wide read | Exploit mode adjusts to specific leaks | N/A (solvers compute vs. ranges, not opponents) |
| **Speed** | Instant | ~100ms per decision | 30 seconds to 5 minutes per decision |
| **Fun factor** | High (commentary, personas, tilt, live HUD) | Medium (training focused) | Low (analysis tool, no gameplay) |
| **Runs in browser** | Yes | No (desktop app) | No (desktop, heavy CPU/RAM) |
| **Price** | Free | ~$85/year | ~$250 one-time |

**Where this app is stronger:**
- Personality and entertainment (27 distinct bot personas with tilt, commentary, card-peek)
- Instant gameplay with no setup (browser, no install, no configuration)
- Real-time hand analysis panel with EV, equity, draws, pot odds, action recommendations
- Hand replay, PokerStars export, session stats, all built in
- WSOP-style text commentary with several hundred scripted lines

**Where pro tools are stronger:**
- Bet sizing variety (pro tools choose among 33%/50%/75%/100%/150% pot by situation; this app uses a texture-based base of roughly 35-65% pot plus an aggression term and jitter, with occasional 1.2-1.5x river overbets)
- Per-opponent range narrowing (bots here model only the hero's tendencies and one table-wide read; they never narrow a specific opponent's range from its actions)
- GTO balance (solvers guarantee unexploitable play; this app uses frequency-based heuristics)

**The honest verdict:** This app is well short of PokerSnowie or a GTO solver in realism, and no number here measures by how much. The gap is primarily in bet sizing granularity and per-opponent range tracking. For learning poker fundamentals, practicing against distinct personalities, and having fun, it's excellent. For training to beat $5/$10+ online games, use a solver.

**Remaining gaps** (would require solver-level integration or neural-net training to fix):
- No per-opponent range narrowing based on their preflop/flop/turn actions
- No explicit GTO balance checking (frequency-based heuristics instead)
- Bet sizing starts from three texture-based bases (35%/50%/65% pot) rather than the situation-specific sizing solvers compute

**Important context for serious players:**
- **Cash game only** -- no tournament mode, no ICM (Independent Chip Model), no bubble dynamics. All strategy is optimized for deep-stack cash game play.
- **No rake** -- real cash games take 2.5-10% of each pot as rake (capped). This means marginal +EV calls shown in the simulator would be -EV in a raked game. Keep this in mind when studying borderline decisions.
- **No time bank** -- bots decide instantly. Real-time pressure and decision fatigue are not simulated.

### Persona Config Fields

Each of the 27 bot personas is defined by a set of numerical stats in `holdem.config.ts`. These stats drive how the bot plays:

| Field | Range | What it controls | Example impact |
|-------|-------|------------------|----------------|
| **VPIP** | 0.14--0.38 | Fraction of hands the bot voluntarily enters. This is the primary "loose vs tight" knob. | Tight Tony (14%) sees ~1 in 7 hands. Loose Lucy (38%) sees ~1 in 3. |
| **PFR** | 0.11--0.28 | Preflop raising knob. First in, a bot raises the top `min(PFR × 1.6, VPIP)` of hands; the VPIP--PFR gap also sets how wide it flat-calls a raise. | Calling Carl: VPIP 30%, PFR 12% -- he calls a lot but rarely raises. Dom Twan: VPIP 32%, PFR 26% -- almost every hand he plays, he raises. |
| **Aggression** | 0.60--1.50 | Scales postflop bet, raise and bluff rates, adds to bet sizes, and nudges open and 3-bet sizes. Low values also make a bot call down more (a passive boost of `max(0.8, 1.6 − aggression × 0.6)`). | Carl at 0.60 checks and calls. Dom Twan at 1.50 bets and raises far more often. |
| **Bluff Frequency** | 0.08--0.25 | Base rate for betting or raising with nothing: c-bet bluffs, barrel bluffs, probes, bluff-raises and river bluffs each multiply it by their own factor. | Tight Tony (8%) rarely bluffs. Wild Wendy (25%) bluffs about three times as often in the same spots. |
| **Creative Frequency** | 0.03--0.12 | Rate of two off-book plays. Postflop, checked to on the flop or turn with trips or better (strength 0.70+) on a board that is not wet, the bot checks with probability `creativeFreq × 1.5`. Preflop, first in from a non-blind seat, a suited hand up to 10 points outside the opening range (and not limped) is raised with probability `creativeFreq × 2.0`. Tilt raises it. Also used by bot descriptions and auto-naming. | Utu Sngar (12%) slow-plays a flopped set on a dry board 18% of the time and opens a just-outside suited hand 24% of the time; a 3% persona, 4.5% and 6%. |
| **3-Bet Frequency** | 0.028--0.22 | Per-opportunity rate of re-raising an open: value 3-bets (premium hands) plus bluff 3-bets (fold equity). Pros run live-realistic 3--9%; fictional teaching bots stay hot. Squeeze spots and full-ring tables discount it automatically. | Hill Phellmuth (2.8%) almost never 3-bets — his real-life leak. Wild Wendy (22%) 3-bets constantly. |
| **4-Bet Frequency** | 0.014--0.10 | Facing a 3-bet: 60% of it is the value 4-bet range (by raw card quality), 40% feeds the bluff 4-bet roll. Also the floor of the range that continues against a jam (minimum 4%). | Wild Wendy (10%) 4-bets liberally. Most pros are 1.4--4.2%. |
| **5-Bet Frequency** | 0.005--0.02 | Facing a 4-bet: the top share of hands (by raw percentile) that shoves. | Dom Twan and Wild Wendy at 2%; AA alone is 0.45% of hands and AA+KK 0.9%. |
| **Donk Bet Frequency** | 0.00--0.22 | Out of position and not the preflop raiser: the base rate for leading into the raiser on the flop and turn. **All pro bots have 0**, which means "use the fallback", not "never": a pro still leads strong hands at `(0.15 + aggression × 0.15)` times a texture factor, and takes a 0.45x discount on river bluff leads. | Calling Carl (22%) leads constantly -- a classic recreational habit. Loose Lucy (18%) and Wild Wendy (20%) also lead often. |
| **Tilt Multiplier** | 0.3--2.5 | How fast the bot tilts after losing pots it actually played (folding preflop neither tilts nor calms) and how hard tilt changes its stats. | Hill Phellmuth (2.5x) tilts after a single lost pot. Ihil Pvey (0.3x) needs 10 consecutive lost pots and barely changes. |
| **Consistency** | 0.88--0.99 | The chance each decision runs the normal logic. On a miss the bot makes an off-strategy play (see [Consistency System](#consistency-system)). | Ihil Pvey (99%) almost never misplays. Wild Wendy (88%) misplays about 12% of decisions. |
| **Limp Frequency** | 0--0.65 | Chance to limp (instead of fold) a hand inside VPIP but outside the opening range when no one has raised. 17 of the 27 personas have none set (0). | Hill Phellmuth (55%) limps his "white magic" range. Calling Carl (65%) limps most of what he plays. |
| **Style Bias** | per-category | Range *shape*: percentile shifts per hand category (suited connectors, big cards, pairs, suited aces) — so two bots with the same VPIP play different hands. | Naniel Degreanu plays suited connectors wider; Hill Phellmuth favors big cards; Boyle Drunson loves pairs; Sanessa Velbst plays suited aces wider. |
| **Bet Size Multiplier** | 0.85--1.20 | Sizing personality applied to opens, 3-bets and postflop bets (not to raises over a bet, 4-bets or overbets). Default 1.0. | Naniel Degreanu (0.85x) plays small-ball. Dom Twan (1.2x) bets big everywhere. |
| **Overbet Frequency** | 0.03--0.18 | Chance that a river value bet or bluff becomes a 1.2--1.5x pot overbet. Default 3%; multiplied by 1.5 for personas with aggression 1.3 or higher. | Dom Twan (18%, so 27% in effect). Every other persona uses the 3% default. |
| **Leak** | text | A natural-language description of the bot's primary weakness, shown in the hand analysis modal and bot gallery. | "Folds too much to 3-bets; won't bluff rivers" (Tight Tony) |

### Chen Score — Classic Preflop Hand Strength

The [Chen formula](https://en.wikipedia.org/wiki/Texas_hold_%27em_starting_hands#Chen_formula) is a well-known system for ranking preflop starting hands on a 0--20 scale. It was created by Bill Chen and published in _The Mathematics of Poker_. The scoring rules:

| Component | Rule | Examples |
|-----------|------|---------|
| **Highest card** | A=10, K=8, Q=7, J=6, others=rank/2 | K-high hand starts at 8 |
| **Pair bonus** | Score = max(highest_card × 2, 5) | 22=5, 77=7, AA=20 |
| **Suited bonus** | +2 | AKs scores 2 more than AKo |
| **Gap penalty** | 1-gap: -1, 2-gap: -2, 3-gap: -4, 4+gap: -5 | T8s (-1 gap), T7s (-2 gap) |
| **Straight potential** | +1 if connected/1-gap and both cards < Q | 87s gets +1, KQs does not |
| **Final** | Round up, minimum 0 | |

**Where Chen works well:**
- Quick mental math at the table -- you can compute it in your head in seconds
- Correctly identifies the strongest hands (AA=20, KK=16, QQ=14)
- Properly rewards suitedness and connectedness
- Good for absolute hand ranking when you need a single number

**Where Chen breaks down:**
- **No position awareness.** Chen gives ATo the same score whether you're UTG (first to act, 5 players behind) or on the Button (last to act, maximum information). In practice, ATo is a clear fold UTG but a standard open on the Button.
- **No playstyle context.** A tight-aggressive player extracts different value from AQo than a loose-passive player does. Chen doesn't account for how a player's style affects which hands are profitable.
- **Overvalues some hands, undervalues others.** Small suited connectors like 76s score low (6) but are among the most profitable hands from late position for loose players. Meanwhile, hands like K9o score decently but are trap hands that dominate poorly.
- **No multiway awareness.** Suited hands go up in value at full tables (flush potential against more opponents) while big offsuit hands go down, but Chen treats both the same regardless of table size.
- **Preflop only.** Chen scoring stops after the deal. It says nothing about postflop playability, implied odds, or how well a hand navigates multiple streets.

### Chen+ — This App's Position- and Style-Adjusted Extension

Chen+ starts with the classic Chen score and applies context-aware adjustments based on where you're sitting and how you play. It is shown to the hero as a study aid; bots use it only as a fallback (see below).

**Position adjustments:**

| Position | Adjustment | Why |
|----------|------------|-----|
| **Button / Dealer** | +2 | You act last on every postflop street. This information advantage makes marginal hands profitable -- you see what everyone does before deciding. The Button is the most profitable seat in poker. |
| **Cutoff** | +1 | Second-best position. Nearly as good as the Button, with only one player behind. |
| **Big Blind** | +1 | You've already invested 1 BB. Getting a discount to see the flop means weaker hands become worth defending. |
| **MP / MP+1** | 0 | Middle position -- no adjustment. Standard play. |
| **UTG / UTG+1** | -1 | Worst positions. You act first with 4--5 players behind who could wake up with a monster. Need a stronger hand to enter. |
| **Small Blind** | 0 | Discount is offset by worst postflop position (first to act every street). |

**Playstyle adjustments** (applied only when a style profile is passed in; the hero's stats panel passes none, so the hero sees position adjustments only):

| Condition | Adjustment | Why |
|-----------|------------|-----|
| **Suited connectors + loose player** (VPIP > 27%) | +1 | Loose players see more flops, so they realize the implied odds of speculative hands more often. 76s is worth more to someone who plays 30% of hands than to a nit playing 15%. |
| **Suited gapper + creative player** (creative freq > 8%) | +1 | Creative players profit from unusual holdings because opponents can't put them on a hand. When you limp-reraise with T8s, nobody sees it coming. |
| **Big cards + tight-aggressive** (VPIP < 22%, aggression > 1.2) | +1 | TAGs get more value from big-card hands because they play them aggressively and get action from worse hands. When a tight player bets, loose opponents still call with dominated hands. |

**Where Chen+ is used:**

Chen+ is a display and teaching score. It appears in the stats panel next to the classic Chen score, sets the preflop tier label (Premium/Strong/Playable/Marginal/Trash), and is quoted in the bot-thinking pill. The hero's preflop action recommendation is driven by the classic Chen score plus position.

**Bots do not choose preflop hands with Chen+.** They look their hole cards up in the ranked 169-hand list and use the combo-weighted percentile described in [Preflop Decision Flow](#preflop-decision-flow). Chen+ survives in `botDecision.ts` only as a fallback for a hand the list lookup cannot find, where the score is mapped to a percentile with this table:

| Chen+ Score | Fallback percentile |
|-------------|---------------------|
| 20+ | 0.5% |
| 16+ | 0.9% |
| 14+ | 1.4% |
| 12+ | 2.1% |
| 10+ | 4.4% |
| 8+ | 10.7% |
| 7+ | 17.8% |
| 6+ | 25.5% |
| 5+ | 43.3% |
| 4+ | 51.7% |
| 3+ | 67.1% |
| 2+ | 78.9% |
| 1+ | 88.2% |
| 0 | 100% |

**Concrete example -- A♠ T♦ at a 6-max table** (classic Chen 6: ace = 10, three-gap −4):

| Seat | Chen | Chen+ | Bot's percentile (12.1% + position shift) | What a bot does first in |
|------|------|-------|-------------------------------------------|--------------------------|
| UTG | 6 | 5 (−1) | 17.1% | A fold for Tight Tony (opens top 14%). An open for every other persona: the next-tightest opening range is Hill Phellmuth's 17.6%, and his big-card bias moves this hand to 13.1% |
| MP | 6 | 6 (±0) | 12.1% | Opens for everyone |
| CO | 6 | 7 (+1) | 4.1% | Opens for everyone |
| BTN | 6 | 8 (+2) | 0% (12.1% − 15 points, floored at zero) | Opens for everyone |

Both the classic Chen score and the Chen+ score are shown in the stats panel during play so you can see the difference position makes.

### Board Texture Analysis

After the flop, every decision considers the **board texture** -- the pattern of community cards and what kinds of hands they favor. `analyzeBoardTexture()` categorizes the visible board along several dimensions:

| Property | Detection | Where it changes bot play |
|----------|-----------|---------------------------|
| **Ace-high** | Highest card is an ace | Preflop raiser c-bets and barrels more (×1.15 / ×1.10). River bluffs on a dry ace-high board ×1.5. Probes and leads fire more. |
| **Broadway-heavy** | 2+ cards Jack or higher | Raiser's range advantage +0.15. |
| **Low board** | All cards 9 or lower | Raiser c-bets less (×0.90); the caller's range advantage rises. |
| **Dry** | Rainbow, unpaired, connectedness under 0.4 | C-bets ×1.15 and sized smallest (35% pot base); check-raises ×1.4; in-position probes ×1.2. |
| **Wet** | Two or more cards of one suit and connectedness 0.4 or higher | C-bets ×0.80 but sized largest (65% pot base); check-raises ×0.6; a bricked wet river boosts bluffs ×1.3. |
| **Monotone** | 3+ cards of one suit | Turn barrels ×0.70. |
| **Two-tone** | Exactly 2 cards of the most common suit | Feeds the wet test; a turn card that puts three of a suit on board cuts the barrel ×0.60. |
| **Paired** | Board has a pair | C-bets: monsters ×1.2, top-pair class ×0.9, everything else ×0.5. River bluffs ×0.7. Check-raises ×1.3. Non-nut straights and flushes are marked down. |
| **Connectedness** | Share of distinct rank pairs within three ranks of each other | Above 0.5: caller's range advantage +0.10, and the raiser's −0.15 if the board is also low. |

**Range advantage** is a multiplier computed from the texture and whether the bot was the last preflop raiser: the raiser gains on ace-high (+0.20) and broadway-heavy (+0.15) boards and loses on low connected boards (−0.15); the caller gains on low, connected and monotone boards (+0.10 each) and loses on dry ace-high boards (−0.20). It multiplies c-bet, barrel, probe, lead and river-bluff rates.

### Table Flow

The table flow system tracks a 20-hand rolling window of hand winners and adjusts a copy of the bot's profile before each decision. It stays off until 10 hands are in the window.

| Situation | Detection | Bot adjustment | Real-world analogy |
|-----------|-----------|---------------|-------------------|
| **Someone is dominating** | The most frequent winner (any seat, the hero included) has won more than 28% of the window | With `d = (win rate − 0.28) × 3`: bluff frequency × `(1 − 0.4d)`, aggression × `(1 + 0.3d)` (capped at 2.5). At a 45% win rate that is about −20% bluffs, +15% aggression. | "That guy is crushing -- don't bluff, but bet hard when I have it." |
| **Bot is running cold** | This bot has won under 10% of the window, with at least 15 hands in it | VPIP up to ×1.075 and PFR up to ×1.05 (at zero wins). | "I haven't won a hand in forever. I need to get involved." |
| **Bot is running hot** | This bot has won more than 25% of the window | With `h = (win rate − 0.25) × 3`: VPIP × `(1 − 0.10h)`, bluff frequency × `(1 − 0.25h)`. | "I'm up big. No need to gamble." |

The adjustments are small next to the persona's own numbers. They apply to every decision the bot makes while the condition holds, not only to pots against the hot player.

### Table Reads

Bots read the *table*, not you — that is Nemesis's job. A rolling 30-hand window counts public signals only: bets and raises, checks, flops seen, showdowns reached. One read comes out of it, with thresholds set outside a normal pro table's range (passivity 0.41–0.56 and showdown-per-flop 0.42–0.71 over 30-hand windows; a calling station drives 0.64+ and 1.00), and it stays off until the window holds `minHands` (10) hands and `minFlops` (5) flops:

| Table | Read | What the bots do |
|---|---|---|
| Calling stations (check-heavy, everything goes to showdown) | `passive && showdownHeavy` | River thin value ×1.4, river bluff-raises ×0.3 |

Every number lives in `config.strategy.tableReads`. With no read the multipliers are 1.0 and decisions are byte-identical. The exploit probe feeds the same tracker, so the read is measured end to end in CI. When the read shipped (September 2026) one `station` seat lost −1,142 bb/100 at 100bb against −1,080 before the read and −565 at 25bb, and four station seats lost −669 per seat with the read firing in most windows. On the current code the single-seat figures are −1,080 and −520 (see [Exploit Probe](#exploit-probe-adversarial-validation)).

A second "weak-tight" read (`passive && showdownLight`, probe bets ×1.25) was designed, built and then removed the same day: multi-seat probe runs showed it never fires at any realistic table — fold-heavy seats make the table showdown-heavy, and the remaining pros' own bets keep passivity below threshold — and an adaptation nothing can trigger is complexity without difficulty.

### Hero Adaptation

Bots keep two reads on the hero, both built from betting behavior only (never from mucked cards):

- **Session window** (`stores/heroProfile.ts`, in memory): your last 10 hands. It is used once the window is full and is cleared when a new game starts.
- **Nemesis book** (`stores/nemesis.ts`, persistent): the same signals as decay-weighted totals with a 500-hand half-life, silent until it holds 30 effective hands. It records in every mode. It is *used* only when Nemesis is on (always in career sessions; the "Bots Remember You" toggle in quick play, default off).

With Nemesis on, the two are blended by sample size (the book's weight is its hands ÷ 10, capped at 20, against the session's hand count) and the result is scaled by that persona's **familiarity** with you: `ln(1 + h/30) / ln(1 + 300/30)` where `h` is the decayed count of hands that persona has sat with you, reaching 1.0 at 300. A stranger (0) plays you straight; the profile modal labels the tiers Stranger, Noticing you (0.1), Regular (0.4) and Nemesis (0.8).

| Hero tendency | Detection | Bot adjustment |
|--------------|-----------|----------------|
| **Folds to 3-bets a lot** | Fold-to-3-bet above 60% | 3-bet frequency × `1 + (rate − 0.60) × 1.5` (up to 1.6x, capped at 35%); 4-bet frequency gets half that boost (capped at 20%). |
| **Very loose** | VPIP above 40% | Bluff frequency × `1 − (VPIP − 0.40)`. |
| **Passive** | Raises ÷ calls below 0.5 | Bluff frequency × up to 1.25 (capped at 40%). |
| **Folds to c-bets a lot, or hardly ever** | At least 6 c-bets faced (`strategy.heroRead.minCbetsFaced`) | On the flop, a preflop-raiser bot's c-bet rate with nothing is multiplied by `1 + (fold-to-c-bet − 0.5) × 1.0 × familiarity` (familiarity is 1 when Nemesis is off), clamped to 0.6--1.5. A hero who folds 80% is c-bet with air 1.3x as often; one who folds 20%, 0.7x. C-bets with made hands and draws do not change. |
| **Bet-sizing tell** | At least 4 strong (two pair or better) and 4 weak hands shown down after you bet postflop, with average bet size differing by 0.15 pot or more | Facing a bet **you** made that is sized like your value bets, the bot's continue rates are multiplied by 0.70; sized like your bluffs, by 1.40. Needs familiarity of 0.4 or more when Nemesis is on. |

**Your style (`utils/heroStyle.ts`, December 2026).** A third read, kept at the table for the session: how many hands you play, how often you 3-bet, how often you bet after the flop, and what you turn over when a hand you bet goes to showdown. Each is compared with a normal band (`strategy.heroStyle` in `holdem.config.ts`); inside the band there is no read and the bots play exactly as before.

| What the table has seen | Normal band (full table) | What a bot does about it |
|---|---|---|
| **Hands played** (VPIP) | 16% to 25%; full read at 10% and 38% | Facing **your** open, every continuing range is scaled by up to ±25%: fewer hands against a tight hero, more against a loose one. |
| **3-bets** | 3.5% to 10%; full read at 1.5% and 18% | Facing **your** 3-bet or 4-bet: ranges scaled by up to −15% (you rarely 3-bet) or +10% (you 3-bet constantly). The 3-bet rate carries 60% of this read and hands played 40%. |
| **Bets after the flop** | 15% to 42% of your postflop actions | Facing **your** bet: continue rates scaled by up to ±10%, inside each rule's own floor and ceiling. Trips and better are not affected. |
| **Late-position raises** (folded to you on the cutoff or button, four or more players) | up to 60% of chances; full read at 85%, from 10 chances | Facing **your open** from one of those seats: the wider of this read and hands played is used, so stealing every button is defended against however few hands you play elsewhere. Between 40% and 60% a tight read fades out in proportion, so there is no step. Loose side only, and only the answer to the open: your 3-bets and postflop bets from the button are read as before. |
| **Shown hands after betting** | 25% to 62% weak (less than two pair), from 12 shown hands | Outweighs bet frequency in the same read (60/40). |

- **Two windows must agree.** Each rate is kept over a long horizon (half-life 120 hands) and a short one (30 hands). A read counts only where both are outside the band on the same side, at the weaker of the two. Play tight for three hundred hands and then open up, and the tight read is gone inside forty hands; the loose one arrives only after you have played that way for a while. The showdown read, which is too rare for a short window, is dropped whenever your recent betting or hands played point the other way.
- **Short stacks read you too.** A bot under 12 big blinds only shoves or folds; its shoving range over your raise is scaled by the same read.
- **Short-handed tables shift the bands**: 12% wider for each seat short of eight, so 30% of hands is loose at a full table and normal six-handed.
- **It applies only to a bet or raise you made.** A bot's own bets, and its answers to other bots, are untouched.
- **With Nemesis on it is scaled by familiarity**, like the other reads: a stranger plays you straight.
- **You can see it.** Once the table has a read, a "Your image" badge appears in the top bar (Tight, Loose, Honest bets, Light bets and so on), with what the bots do about it on hover.
- **Measured**, with and without the read, for fourteen hero styles and the whole exploit battery: see [Style Probe](#style-probe).

Three things to know:

- **The read applies only to pots you are in.** The live table passes the read to a bot only while you have not folded; once you fold, the bots left in the hand play each other with their unadjusted profiles. While you are in, the first three rows adjust the bot's whole profile, so they also colour what it does against the other players in that pot.
- **The sizing tell applies only to your bets.** The table tells the bot whether the bet it faces was made by you (`facingHeroBet`); another bot's bet is never read through your tell.
- **The c-bet read mostly needs Nemesis.** The session window holds 10 hands, and six c-bets faced inside it is rare; the count that usually clears the threshold is the session's plus the Nemesis book's. The scouting report prints a fold-to-c-bet line once the book holds that sample and the rate is above 65% or below 35%.

### Preflop Decision Flow

`decideBotAction()` runs these steps in order. Step 6 is `decidePreflopCore()`.

1. **Street slice**: the board is cut to what the street allows, so a caller holding the full runout cannot leak future cards.

2. **Consistency check**: roll against the persona's consistency (0.88--0.99). On a miss, return an off-strategy play (see [Consistency System](#consistency-system)) and stop.

3. **Hero adaptation**: if the caller passed a hero read with 10+ hands (the live table does so only while the hero is still in the hand), adjust a copy of the profile (see [Hero Adaptation](#hero-adaptation)).

4. **Table Flow**: adjust the profile for table dynamics (hot/cold/dominated). Tilt has already been applied by the caller.

5. **Short-stack check**: below 12 BB and facing any bet (including the blind), the bot only shoves or folds. The shove range is the top 35% from late position (BTN/CO) and 28% elsewhere under 10 BB, and 25% / 18% from 10 to 12 BB. That range is used in full when the price is one big blind or less, at 70% of its width to re-shove over a raise, and at 45% when the bet already commits 40% of the stack (calling a shove). From 12 BB to 25 BB the normal logic below runs, and any raise that would cost 40% or more of the stack is promoted to all-in.

6. **Hand percentile**: look up the hole cards in the ranked 169-hand list and convert to a **combo-weighted percentile** (pairs = 6 combos, suited = 4, offsuit = 12 of 1,326 — so "percentile < VPIP" plays VPIP% of dealt hands). Two versions are kept: the **raw** percentile, and a **shifted** one with the position shift (BTN −15 points, CO −8, BB −3, SB/MP 0, UTG+1 +3, UTG +5; heads-up button −8; multiplied by `posShiftVsReraise`, 0.5, when facing a 3-bet or more), the persona's `styleBias` for the hand's category, and a jitter of up to ±2.5 points.

7. **Decision**, by situation:
   - **Nothing to call** (the big blind's option): raise if the shifted percentile is inside VPIP, by `(2.2 in late position | 2.5) + (aggression − 1) × 0.4` big blinds, times `betSizeMult`, on top of the blind already posted; otherwise check.
   - **Price is one big blind or less, pot not re-raised, not in a blind** (first in, or over limpers): raise the top `min(PFR × 1.6, VPIP)` to `current bet × (2.5 + (aggression − 1) × 0.5) × betSizeMult`. The open range runs wider than headline PFR because 3-bet spots are rarer. A hand inside VPIP but outside that range limps at the persona's `limpFreq`. Failing that, a suited hand whose shifted percentile is within 10 points of the range is raised anyway with probability `creativeFreq × 2.0` (the creative open). Otherwise fold.
   - **Price is one big blind or less, in a blind** (small blind completing, or the big blind facing a min-raise): play the top `VPIP` from the small blind, `min(VPIP × 1.25, 70%)` from the big blind, or `min(VPIP × 2.5, 85%)` when only two players are left in the hand. The top 70% of that range (SB) or 45% (BB) raises; the rest calls.
   - **Facing a jam-like raise** (the call is 45% or more of the stack, or a first raise costing 15 BB or more): continue with a raw-percentile range of `max(fourBetFreq, 4%)` × a size factor, `(20 / jam size in BB)^1.1` capped at 1. Against a re-raise jam that factor is floored at `0.85 × sqrt(40 / jam size)`. Against a jam under 25 BB the range is at least 4% (25 BB) rising to 10% (12 BB or less). Whatever the size, the range is never narrower than 0.95% of hands (`jamPremiumFloor`), which is AA and KK. The top 40% of the range re-jams when the bot has chips behind; the rest calls. For a typical pro that is about the top 6% against a 20 BB shove, the top 2% (JJ+/AKs) against a 100 BB re-raise jam, and KK+ against a 100 BB open-jam (the size factor alone would leave under 0.7%, aces only; the floor adds kings).
   - **Facing an open** (a first raise, not jam-like): let `T` = `threeBetFreq`, and `S` = a size penalty of 1 for opens up to 3 BB and `(3 / open size)^0.85` above. Value 3-bet when the **raw** percentile is under `T × 0.55 × sqrt(S)`; bluff 3-bet a hand inside VPIP on a roll of `T × 0.45 / max(VPIP, 0.15) × S^1.5`; both shrink with callers already in (×0.6 per caller for bluffs, the square root of that for value) and at tables with more than five players in the hand, and both need a stack over three times the bet. The 3-bet size is `current bet × (3.0 in position | 3.5 out of position, + (aggression − 1) × 0.3) × betSizeMult`. Otherwise flat-call when the shifted percentile is under the cold-call range: `VPIP × (0.40 + 0.55 × (VPIP − PFR)/VPIP + 1.5 × max(0, VPIP − 0.30))` in position, 65% of that out of position, or `min(VPIP × 1.5, 65%)` when only two players are left, all × `S`. The big blind's cold-call range is doubled against opens of 3 BB or less, fading linearly to no boost at 6 BB (not applied two-handed; capped at 90%). Otherwise fold.
   - **Facing a 3-bet**: value 4-bet when the raw percentile is under `fourBetFreq × 0.6 × sqrt(P)`; bluff 4-bet a hand inside VPIP on a roll of `fourBetFreq × 0.4 / max(VPIP, 0.15) × P^1.5`; 4-bets are 2.5x the 3-bet. Flat-call when the shifted percentile is under `VPIP × 0.45 × P`. `P` is 1 up to a reference size (9 BB, or 3.5x what the bot already put in, whichever is larger) and `(reference / 3-bet size)^0.85` above it.
   - **Facing a 4-bet**: shove when the raw percentile is under `fiveBetFreq`; call when it is under `fiveBetFreq + VPIP × 0.20 × P` (reference 25 BB or 2.5x the bot's own bet); otherwise fold.
   - **Facing a 5-bet or more**: call with the top 1% by raw percentile, otherwise fold.

   One known seam: the size penalty `P` and the jam rule are separate formulas, so the continue rate steps down where a re-raise becomes jam-like. The `reraise-cliff-bluff` composite-probe cell targets that seam and measures it as strongly unprofitable to attack (see [Composite Probe](#composite-probe-round-8)).

### Postflop Decision Flow

`decidePostflopCore()` scores the hand, reads the board, and branches on whether there is a bet to call.

**Hand strength (0--1).** One pair 0.30, two pair 0.55, trips 0.70, straight 0.80, flush 0.85, full house 0.92, quads 0.97, straight flush 1.00, then adjusted: top pair 0.38--0.48 by kicker, second or third pair 0.28--0.35, overpairs up to 0.53 (aces); one or two overcards 0.15 / 0.22--0.25 (flop and turn only); "two pair" or trips made mostly by the board are marked down to one-pair or kicker values; a river hand that just plays the board is capped at 0.12; a straight or flush on a paired board is multiplied by 0.82 (0.62 on a double-paired or trips board). Before the river, a flush draw lifts strength to at least 0.31, an open-ender 0.25, a gutshot 0.15; a draw counts only when one of the bot's hole cards takes part in it, so four of a suit on the board with none in hand is not a flush draw.

Three board-reading rules sit on top of that:

- **A pair that is entirely on the board is not the bot's pair.** With neither hole card paired on a paired board, the hand is scored by its top card: ace 0.22, king 0.16, queen 0.13, jack 0.11, ten 0.10, anything lower 0.08. Before the river the overcard values above still apply if they are higher. So ace-high down to ten-high is a weak made hand (a bluff-catcher) and nine-high or worse is nothing.
- **Four to a flush on the board**: two pair, trips, a set or a straight is multiplied by 0.55, which takes a set from 0.70 to 0.385 (strong, no longer a monster). A flush made on that board is scored by how many higher cards of the suit are not on the board: none ×1.0 (the nut flush), one ×0.90, two or three ×0.75, four or more ×0.60.
- **Four to a straight on the board** (and no four-flush): two pair and trips are multiplied by 0.70.

**Buckets.** Monster: 0.55 or more. Strong: 0.35 or more. Draw: a flush or straight draw without a strong hand (flop and turn only). Weak made: 0.10 to 0.35 with no draw. Nothing: under 0.10 with no draw. On the river an unpaired hand or a busted draw is nothing.

**Shared modifiers.** Position: betting rates are multiplied by **1.25 in position** and **0.85 otherwise**, except the probe and lead branches, which are split by position instead. In position means the bot acts last among the players who can still act (`actsLastPostflop` in `bettingEngine.ts`): a button with a live player behind it is out of position, and a big blind closing the action is in position. The live table, `/replay`, both simulators and both probes pass that fact; a caller that does not gets the old seat-label rule (button and cutoff count as in position). SPR is the bot's stack, including what it has already bet this street, divided by the pot **before** the bet it is facing, so an overbet does not make the bot look committed. Under 4 is shallow, over 12 is deep. Bet sizes are pot fractions times `betSizeMult`, never less than one big blind.

**When not facing a bet** (the first matching branch decides):

0. **Creative slow-play** (flop or turn). Trips or better (strength 0.70 or more) on a board that is not wet checks with probability `creativeFreq × 1.5`, before any of the betting branches below is considered. Never on the river or on a wet board.

1. **C-bet** (last preflop raiser, on the flop). Base rate: strong or better 0.85 on a dry board, 0.55 wet, 0.65 otherwise; draw `0.50 + aggression × 0.10`; weak made 0.40 dry, 0.25 otherwise; nothing `0.15 + bluffFreq × 0.5`. Multiplied by texture (dry ×1.15, ace-high ×1.15, wet ×0.80, low ×0.90, range advantage), opponents (×0.65 against two, ×0.40 against three or more; monsters get +0.20 back, air loses a further 0.15), the paired-board factor, SPR (×1.15 shallow, ×0.85 deep) and position. Size: 35% pot (dry), 65% (wet) or 50% base, plus `aggression × 0.12`, plus up to 0.12 random.

2. **Turn barrel** (bet or raised the flop). Monster 0.90, strong 0.70, draw `0.45 + aggression × 0.10`, nothing `bluffFreq × 0.5 × aggression`, weak made 0.25. Multiplied by texture (dry ×1.10, ace-high ×1.10, monotone ×0.70, range advantage), the turn card (Q or higher ×1.15, 7 or lower ×0.85, third card of a suit ×0.60), ×0.70 multiway, and position. Size: `50% + aggression × 15%` of pot plus up to 15% random.

3. **River, after betting the turn.** Monster: bet 85% of the time. Nothing: bluff at `1.9 × (bluffFreq × aggression)^0.4 × river factor × position`, ×0.5 with three or more players in the hand, capped at 90%; a persona whose `bluffFreq × aggression` is under 0.07 (Tight Tony, Calling Carl) bluffs a quarter as often. Everything else does not barrel. The river factor is dry ace-high ×1.5, wet ×1.3, paired ×0.7, range advantage, and scare cards (a third card of a suit ×0.55, a river within two ranks of an earlier board card ×0.75, unless the bot holds a monster). Size: `55% + aggression × 15%` of pot plus up to 15% random, or a 1.2--1.5x pot overbet at the persona's overbet rate.

4. **River, without having bet the turn.** Monster: always bets. Nothing: bluffs at `0.8 × (bluffFreq × aggression)^0.4 × river factor × position`, with the same multiway, cap and persona rules, and ×0.55 more when it would be an out-of-position lead by a non-raiser with no `donkBetFreq` of its own.

   In both river cases a hand scoring 0.42--0.55 (top pair with a decent kicker, overpairs) that did not bet may then make a **thin value bet** of 30--42% pot at a rate of `0.35 × aggression`, ×0.5 multiway, ×1.15 in position or ×0.9 out, capped at 60% (×1.4 at a station table). Everything else checks.

5. **In-position probe** (flop or turn, none of the above): monster 0.85, strong `0.55 + aggression × 0.15`, draw `0.40 + aggression × 0.15`, weak made `0.25 + aggression × 0.10`, nothing `bluffFreq × aggression × 0.40`; times the caller's range advantage, dry ×1.20, ace-high ×1.15, wet ×0.85. Size: 35% / 45% / 55% base by texture.

6. **Out-of-position lead** (flop or turn, none of the above). Strong or better: `donkBetFreq + aggression × 0.15`, or for a persona with no donk frequency `(0.15 + aggression × 0.15) ×` caller's range advantage. Draw: `donkBetFreq × 0.7`, or `(bluffFreq + aggression × 0.08) ×` range advantage. Nothing: `donkBetFreq × 0.4`, or `bluffFreq × aggression × 0.18` (ace-high ×1.5, dry ×1.4, low ×1.2). Weak made hands lead at 80% of the air rate, only on ace-high boards or for personas with a donk frequency above 10%. Otherwise check.

**When facing a bet** (in this order):

- **Shallow commit**: with SPR under 2 and a strong-or-better hand on the flop or turn, shove. Not on the river. Because SPR uses the pot before the bet, this fires when the pot really is at least half the stack, not because the bet being faced is large.
- **Monster**:
  - *Two pair against a big overbet*: a monster scoring under 0.70 (two pair) facing a bet of more than 1.5x the pot it was made into continues with probability `min(1, D × 2.5 + 0.15)` and otherwise folds. Heads-up that is 98% against a 2x-pot bet, 78% against 3x pot and 38% against 10x pot. Trips, sets and better (0.70 or more) never fold to size alone.
  - With SPR under 4 and a stack no bigger than 1.5x the pot (the pot including the bet), shove. Otherwise raise to 2.2--3.0x the bet at `(0.20 + aggression × 0.30 + check-raise boost) × position`. The check-raise boost is 0.25 × texture (dry ×1.4, wet ×0.6, paired ×1.3) when the bot checked earlier on this street. A monster that does not raise here can still raise through the strong-hand rules below, and otherwise calls.
- **Strong** (top-pair class, not a monster):
  - *Flop, bet over pot size*: continue with probability `D × (2.0 + 0.5 × class position) × passive boost × sizing-tell factor`, at least 10% and at most 100%. Heads-up, before the last two factors, that is 100% at a pot-size bet, 67--83% at 2x pot, 40--50% at 4x pot and 18--23% at 10x pot. When the bet is for all the chips (the bettor's or the bot's) the bracket is `4.0 + 1.5 × class position`: 100% up to 3x pot, 80--100% at 4x pot and 36--50% at 10x pot. In between, the two are blended by the share of the bot's stack the call takes.
  - *Flop or turn, very large bets*: an older rule adds a fold with probability `size pressure × (1 − 0.65 × strength shield)` (×0.8 on the flop). Size pressure is `(ratio − 0.7) / 1.3`, where the ratio is the amount to call over the pot including the bet, so it starts at a bet of about 2.3x the pot and cannot exceed 0.23; the shield runs from 0 at strength 0.30 to 1 at 0.55.
  - *Turn*: continue with probability `D × (1.20 + 0.45 × class position) × passive boost × sizing-tell factor`, clamped to 30%--97%. Class position runs from 0 at strength 0.35 to 1 at 0.55.
  - *River*: the same formula, clamped to 25%--97%.
  - *Flop with three or more players in the hand*: continue with probability `(0.72 + 0.28 × class position) × passive boost`.
  - A hand that continues check-raises at `check-raise boost × aggression`, else raises at `aggression × 0.22` in position or `× 0.12` out of position (both need a stack over 2.5x the bet), else calls.
- **Draw** (flop and turn): semi-bluff raise at `bluffFreq × aggression × 0.75` in position, `× 0.40` out. Otherwise call a bet under 0.4x pot; call when the hand falls inside the flop/turn defense range; call at `VPIP × 0.5 × street factor`; else fold.
- **Weak made**:
  - *Turn*: continue with probability `D × 1.00 × passive boost × sizing-tell factor`, clamped to 8%--85%.
  - *River*: `D × (1.10 + 0.8 × (class position − 0.5)) × …`, clamped to 5%--85%. Class position runs from 0 at strength 0.10 (ace-high) to 1 at 0.35, so the better pairs call most.
  - *Flop*: call a bet under 0.4x pot at `VPIP × 0.7 × street factor`; call 80% of the time when inside the defense range; call at `VPIP × 0.2 × street factor`; else fold.
- **Nothing**: bluff-raise at `bluffFreq × aggression × 0.25` in position or `× 0.12` out (×0.3 on the river at a station table). On the flop, float (call to take the pot away later) at `VPIP × 0.35` against a bet under half pot in position, `VPIP × 0.15` against a bigger one, and `VPIP × 0.15` out of position only against bets under 0.3x pot. Before the river, a hand inside the defense range calls 25% of the time. Otherwise fold.

Terms used above:

- **Bet size relative to the pot**: the two overbet rules (flop strong hands, two pair) measure the bet against the pot it was made into. Every other size threshold in these rules ("under 0.4x pot", "under half pot") is the amount to call divided by the current pot, which already includes the bet being faced.
- **`D`, the size-aware defense frequency**: `(pot before the bet) ÷ (pot including the bet)`, divided by the number of other players still in the hand. Heads-up that is 75% against a third-pot bet, 50% against a pot-sized bet, 40% against a 1.5x-pot bet and 9% against a 10x-pot bet. The constants are in `config.strategy.turn`, `config.strategy.river` and `config.strategy.overbet`.
- **Flop/turn defense range**: an older, shallower measure still used by the draw, flop weak-made and air rules: the hand is "inside" when `1 − min(strength / 0.70, 1)` is at most `(1 − pot odds) ÷ other players`.
- **Passive boost**: `max(0.8, 1.6 − aggression × 0.6)`. Calling Carl (0.60) continues 1.24x as often; anyone at 1.33 aggression or above 0.8x.
- **Street factor**: 1.0 on the flop, 0.75 on the turn, times the passive boost and the sizing-tell factor.
- **Sizing-tell factor**: 0.70 or 1.40 when the hero has a detected bet-sizing tell (see [Hero Adaptation](#hero-adaptation)), otherwise 1.

**Bet sizing respects the stack.** Any postflop bet or raise whose leftover stack would be dust — under a quarter of the pot the bet creates *and* at most 6 BB — is promoted to an all-in, mirroring the preflop commitment rule. A leftover the bot can still fold or shove with on a later street is left alone, and any size larger than the stack is clamped to it.

**Without cards.** If a caller supplies no hole cards or board (some unit tests do), a simpler frequency-only fallback runs instead. The live game, both simulators and both probes always supply cards.

### Exploit Probe (adversarial validation)

`scripts/exploit-probe.ts` plays a scripted hero with one degenerate strategy per run against a fixed lineup of seven pro personas (an eight-handed `$1/$2` table) and reports hero EV in bb/100. Every stack resets to the chosen depth (100bb by default) before each hand, so each hand is an independent sample at that depth. In the probe, bots play with tilt, consistency misplays and table reads, but without the hero-adaptation and table-flow layers. If the bots are sound, every degenerate strategy loses:

```bash
yarn probe all 10000              # all nine strategies, 100bb, unseeded (default is 6,000 hands)
yarn probe all 10000 20260712 25  # seeded, short stacks
yarn probe station 10000 20260712 100 4   # four scripted seats (bb/100 per seat)
```

| Probe strategy | What it tests | 100bb | 25bb |
|---|---|---|---|
| open-jam (any two) | jam-call discipline | **−381.4** (−408.1 to −337.9) | **−70.2** (−87.7 to −58.4) |
| 3bet-jam (any two over opens) | fold-to-3-bet exploitability | **−283.8** (−321.7 to −243.9) | **−32.6** (−43.7 to −22.2) |
| overbet-spam (1.5x pot every street) | fold discipline | **−1,031.8** (−1,063.8 to −994.5) | **−218.7** (−232.8 to −197.1) |
| minraise-spam | over-folding to min bets | **−1,246.4** (−1,288.0 to −1,219.5) | **−210.3** (−233.3 to −197.1) |
| station (call everything) | thin value betting | **−1,073.4** (−1,101.5 to −1,034.5) | **−509.7** (−529.4 to −496.9) |
| nit-value (jam only QQ+/AK) | paying off too light | **−9.9** (−12.9 to −7.5) | **−7.3** (−9.7 to −6.3) |
| steal-fold (open CO/BTN any two, fold to 3-bets, one c-bet) | blind defense, c-bet folding | **−19.7** (−20.7 to −18.6) | **−19.3** (−20.1 to −18.5) |
| donk-33 (call opens, bet ⅓ pot whenever checked to) | small-bet fold discipline | **−149.2** (−151.5 to −146.6) | **−128.9** (−130.7 to −126.2) |
| fit-or-fold (call opens, continue only with any pair, including a board pair) | fold-heavy postflop line | **−461.6** (−499.6 to −439.9) | **−116.0** (−128.0 to −100.3) |

Numbers: bb/100, `$1/$2`, stacks reset to the column's depth every hand, re-measured in Round 16 (bot code as of commit `320c683`; the figures here before that dated from Round 9). The bold figure is the mean over 8 seeds (20260712, 999, 7, 4242, 55555, 111, 222, 333) × 30,000 hands; the bracket is the lowest and highest single seed. No seed of any strategy comes near the +10 bb/100 gate. The figures recorded in Round 8 (same seeds and sample) were taken before the Round 9 engine and bot fixes, and several have since moved toward zero: `overbet-spam` was −1,288 at 100bb and −265 at 25bb, `donk-33` −132 and −147, `open-jam` −80 at 25bb. The composite cells below are considerably noisier (see that table's own note).

**Multi-seat mode.** A sixth argument seats that many copies of the strategy (the pro lineup fills the rest, so the table stays eight-handed) and reports bb/100 *per seat*. One hero cannot make an eight-handed table abnormal; four can, so this is how the table read is measured end to end. Single-seed readings on the Round 9 code at 100bb (seed 20260712, 10,000 hands; the CI gate runs the same two cells at 5,000 hands): `station` ×4 **−687 bb/100 per seat** (the station read fires in most windows and the bots value-bet it thinner), `fit-or-fold` ×4 **−409**. Before the Round 9 fixes the same cells read −669 and −563. The same sweep is what retired the weak-tight read: `fit-or-fold` seats fold or go to showdown, so the table reads showdown-*heavy* at five-plus seats, and even six check-fold seats leave passivity at 13% of windows because the remaining pros' bets dominate the count.

The suite runs in CI as a regression gate (`tests/exploit-probe.test.ts`): seeded, 5,000 hands per strategy (20,000 for `nit-value`, which plays so few pots that 5,000 hands has a per-run standard deviation about as wide as the bound), every strategy must stay below +10 bb/100 at 100bb, 25bb and, since Round 8, 20bb — added because the 12–25bb short-stack commit-rule band (see [Preflop Decision Flow](#preflop-decision-flow)) fell inside neither of the original two depths. An earlier version of this table waved off nit-value at +64 bb/100 as "mildly +EV, as in real life" — the gate proved that wrong; the reraise-jam defense floor ignored jam size (bots called 100bb 3-bet jams with top ~3.4% hands — TT/AQ — paying off premium-only jammers) and the old refill-when-felted harness let stacks balloon past 1,000bb, so a handful of monster coolers dominated the metric. The floor now decays with jam size (full defense against re-raise jams of 40bb or less, about the top 2% — JJ+/AKs for a typical pro — against a 100bb one, narrower beyond that) and the harness resets stacks every hand. `nit-value` stayed a deliberate near-zero knife-edge at short stacks for several rounds after that fix (worst reading +9.5 bb/100 at 24bb, just before Round 8's short-stack fix below) — it is now solidly negative at every depth including the new 20bb column, confirming that fix holds.

### Coach Probe

The exploit and composite probes measure the bots. `scripts/coach-probe.ts` measures the **coach**: its hero does exactly what the coach advises, at the same table of bots, with stacks reset to 100 bb each hand. The bots read the hero's style as they do at the live table (see [Style Probe](#style-probe)).

```bash
yarn probe:coach 40000                  # the table below: 40,000 hands x 8 seeds, with the solid baseline hero beside it
yarn probe:coach                        # the default: 30,000 hands x 8 seeds
yarn probe:coach 15000 20260712,999,7,4242
yarn probe:coach 30000 7 tags           # where the money goes, by kind of decision
yarn probe:coach 8000 1,2,3,4 - 8       # every stack reset to 8 big blinds each hand
ORDINARY=1 yarn probe:coach 8000 1,2,3,4 - 8   # the same without the short-stack and all-in rules
TABLE=6 yarn probe:coach 10000 1,2,3,4          # six-handed (2 to 8); also on probe:style
HERO_BB=8 yarn probe:coach 8000 1,2,3,4 - 100   # an 8 big blind hero among 100 big blind stacks
```

| | bb/100 (8 seeds x 40,000 hands) |
|---|---|
| Coach before December 2026 | −11.7 ± 2.9 |
| Coach now | +25.8 (+31.3 over 8 x 30,000 since Round 14, which stopped it limping the button; +43.6 ± 6.0 over 8 x 10,000 since Round 15, against bots that are harder to beat: the baseline on those seeds is +4.2) |
| Solid baseline hero (Solid Sam's own logic) | +15.2 |

The `tags` breakdown is how the leaks were found: hands in which the coach called a bet with no pair, called with a pair below top pair, or continued in a 3-bet pot were the largest losses. The probe hero has no reads on its opponents (the coach is given none), so this is the coach's default advice.

**Three seeds are not a measurement.** The figures first published here were three seeds x 30,000 hands: −5.8 before, +29.8 after, +3.9 for the baseline. One seed of 30,000 hands has a standard error of 3 to 4 bb/100, and the baseline's three seeds happened to read low. Eight seeds x 40,000 hands give the table above. The fix was larger than first reported and the coach's lead over a solid player much smaller: about 10 bb/100, not 26.

`tests/coach-probe.test.ts` is the gate: the coach must average more than +10 bb/100 over 4 seeds x 15,000 hands, and across 6,000 hands it must never raise a pair or less after being raised, nor call a second raise without two pair or a strong draw.

**Why a solid player wins here at all.** The bots' own solid profile makes about +14 in the hero's seat. With the personas' deliberate mistakes switched off (`consistency`) it makes about +4, and with tilt switched off about +6: most of a disciplined player's edge is the flaws the personas are built with, which is the design. What is left for the coach, about 10 bb/100, comes from showdowns: it reaches fewer of them and loses smaller pots when it does.

### Style Probe

`scripts/style-probe.ts` asks two things of the bots' read of the hero's style ([Hero Adaptation](#hero-adaptation)): does it cost the styles it is aimed at, and can it be turned against the bots? Each hero plays the same seeds twice, once with the bots blind to their style and once with the read on. Both runs deal the same cards hand for hand (`pairedDecks`), so the difference is the adaptation.

```bash
yarn probe:style                        # 20,000 hands x 8 seeds, every hero
yarn probe:style 60000 16 nit,LAG       # hands, seeds, name prefixes (=name for an exact match)
SKIP=16 yarn probe:style 60000 32 nit   # 32 fresh seeds, independent of the first 16
```

| Hero | Read off | Read on | Change | Read as |
|---|---|---|---|---|
| Solid (Solid Sam's profile) | +10.2 | +10.1 | −0.1 ± 1.4 | nothing in particular |
| Nit (plays 12% of hands) | +10.6 | +6.5 | −4.2 ± 1.0 (−1.9 ± 1.0 on fresh seeds) | tight on 86% of hands |
| Tight-aggressive (Hill Phellmuth) | +11.4 | +9.6 | −1.7 ± 1.1 (−0.1 ± 1.0) | tight on 27% |
| Loose-aggressive (Dom Twan) | −4.5 | −3.9 | +0.6 ± 1.8 | loose on 82% |
| Loose-aggressive, 3-bets 17% (Wild Wendy) | −12.7 | −9.7 | +3.0 ± 2.0 (0.0 ± 1.3) | loose on 87% |
| Loose-passive (Calling Carl) | −1.5 | −3.3 | −1.8 ± 2.0 | loose on 51% |
| Maniac (plays 43% of hands) | −42.4 | −43.8 | −1.4 ± 2.3 | loose on 100% |
| Coach | +28.0 | +26.7 | −1.3 ± 1.3 | rarely 3-bets, 37% |
| **Built to abuse the read** | | | | |
| Nit 150 hands, maniac 50, repeating | −4.2 | −0.6 | +3.5 ± 1.5 (+1.1 ± 1.0) | almost never read |
| Nit 60, loose-aggressive 30 | +3.0 | +3.0 | +0.1 ± 1.2 | tight on 15% |
| Maniac 100, nit 100 | −18.3 | −18.4 | 0.0 ± 1.9 | loose on 56% |
| Nit 300, maniac 300 | −18.4 | −15.7 | +2.6 ± 2.0 (−2.6 ± 1.6) | loose on 46% |
| Tight before the flop, bets any two after | +4.9 | +1.5 | −3.4 ± 2.4 | tight; bets light on 34% |
| Loose before the flop, bets only two pair or better | −7.9 | −5.5 | +2.3 ± 2.6 | loose; bets honest on 20% |
| **Exploit battery, read on** | | | | |
| overbet-spam / minraise-spam | −978 / −1031 | −1099 / −1132 | −121 / −101 | loose everywhere |
| donk-33 / fit-or-fold | −81 / −446 | −101 / −469 | −20 / −24 | loose |
| open-jam / 3bet-jam | −346 / −279 | −354 / −283 | −8 / −4 | loose |
| nit-value / station | −8.9 / −1067 | −9.1 / −1067 | −0.2 / 0.0 | tight / no bets to read |
| steal-fold | −19.5 | −20.5 | −1.0 ± 0.2 | tight overall, stealing on 100% of chances |

bb/100; 16 seeds x 60,000 hands (960,000 hands a cell) for the playing styles, 16 x 20,000 for the coach and the battery, 16 x 40,000 for the two image heroes. Figures in brackets are 32 further seeds x 60,000 hands.

What the table says:

- **The read takes money from the tight styles it is aimed at**, about 2 to 4 bb/100 from a nit, and leaves a solid hero alone. It is a modest effect, as it should be: every adjustment is capped (see the weights in [Hero Adaptation](#hero-adaptation)).
- **It punishes the hero who bets and raises everything**, heavily: once the bots read the betting as light they call it down.
- **Changing gears to abuse it does not pay.** A hero who earns a tight read and then plays loose gains 1 to 3 bb/100 from the stale read and is still far behind simply playing solid (every gear-shifter loses or breaks even; the solid hero makes +10). The read needs a short and a long window to agree, so it is gone within a few dozen hands of a change.
- **The blind-stealer was paid, and is not any more.** The hero who only raises the cutoff and button and gives up (`steal-fold`) plays few hands overall, so the first version read it tight and gave it 1.6 bb/100 in extra folds. The read now also counts how often the hero raises when folded to in those two seats (22% to 49% for every normal style, 100% for this one); above 60% the hero's late-position raises are defended against more, and the read costs it 1.0 bb/100.
- **Do not read a single cell too closely.** With paired decks the two runs still diverge once a decision differs, and one "read off" sample is shared by every comparison against it: a cell that reads +3 on sixteen seeds read 0.0 on the next thirty-two. The bracketed figures are there for that reason.

`tests/style-probe.test.ts` is the gate: pooled over the seven playing styles the read must cost the hero money; no gear-shifter may beat the solid hero; and the whole exploit battery is run again with the read on at 100, 25 and 20 bb, under the same bound as the read-off gate.

### Career Probe

`scripts/career-probe.ts` seats a hero at each career stake, against that stake's roster and its share of studied play:

```bash
yarn probe:career                    # every tier, solid hero, 8 seeds x 2,500 hands
yarn probe:career coach 2500 16 6    # hero (solid or coach), hands, seeds, one tier
STUDIED=0 yarn probe:career          # the same without studied play
yarn probe:career-odds DIR solid     # odds of reaching Nosebleed or going broke, from hands saved with HANDS_OUT=DIR
```

Results are in the [Audit Log](#audit-log), Round 19. The coach is slow to simulate: run one tier per process. `tests/studied-play.test.ts` gates the top tier.

### Leak Probe (Round 15)

Every probe above sits at one table: eight players, equal stacks. `scripts/leak-probe.ts` is the same harness at the tables a real session reaches: two to eight players, the bots shorter than the hero or the hero shorter than the bots, and the depths between the gated ones. Each cell is a line, a table size and two stacks; the hero is the solid baseline plus the line, and the figure is the line minus the baseline on the same seeds.

```bash
yarn probe:leaks                       # 8 seeds x 10,000 hands, every cell
yarn probe:leaks 10000 2001,2002,2003  # hands, seeds
yarn probe:leaks 10000 - jam           # only the cells whose name contains "jam"
```

| Line | Tables | Before | Now |
|---|---|---|---|
| Shove every hand, hero covers the bots (15 to 50bb) | 6 and 8 players | +50 to +179 | −276 to −1,040 |
| Shove every hand, equal stacks | heads-up to 6 players, 13 to 100bb | +27 to +98 | −16 to −525 |
| Shove over any raise | 6 and 8 players, 30 and 40bb | −53 to +42 (+23 at 8 players, 30bb, on the reviewer's seeds) | −322 to −532 |
| Shove late, push/fold | 2 to 4 players, 8 and 11bb | +1 to +34 | −2.1 ± 1.9 to −24.2 |
| 5bb hero among 100bb stacks, shove every hand | 8 and 6 players | +12 and +41 | −36 and −30 |
| Bet one big blind where sound play checks | 8 players | +19.4 ± 7.1 | +1.8 ± 5.8 |
| The same, six-handed | 6 players | +5.0 ± 3.5 | −1.0 ± 7.1 |
| Shove a river checked to the last player | 8 players | +30.6 ± 3.0 | −1.5 ± 4.3 |
| Shove any river (hero 300bb, bots 30 and 50bb) | 8 players | +27.2 and +24.8 | +8.3 ± 3.0 and −3.0 ± 3.5 |
| Limp every hand sound play raises | 8 players | +11.9 ± 11.2 | +9.0 ± 4.1 (32 seeds) |
| Bet one big blind on the river only | 8 players | not measured | +9.0 ± 4.2 (32 seeds) |
| Shove any flop sound play checks (hero 300bb, bots 30bb) | 8 players | +6.5 ± 1.5 (Round 16 code) | **−4.7 ± 1.9** (32 fresh seeds, Round 20) |
| Bet three quarters of the pot on any river sound play checks | 8 and 6 players, 40bb | +6.5 ± 0.9 (Round 17 code) | **+2.5 ± 1.0** (both tables, 96 seeds each, Round 18) |
| Fold one pair or less to a river bet of about 40% of the pot or more | 2, 3, 6 and 8 players, 100bb | +11.5, +10.7, +9.3, +9.9 (Round 16 code) | **+5.2 ± 0.9, +4.8 ± 1.0, +4.7 ± 1.6, +3.1 ± 1.6** (96 seeds, Round 17), reduced |
| Call those bets with any pair sound play folds | 2, 3, 6 and 8 players, 100bb | −3.9 to −4.6 (Round 16 code) | −1.3 ± 1.7, −0.4 ± 1.2, +0.5 ± 3.1, −8.7 ± 3.1 (24 seeds, Round 17) |

bb/100 over the baseline. "Before" is 4 seeds x 6,000 hands on the code as Round 14 left it. "Now" was re-measured in Round 16 on the final code: 8 seeds x 10,000 for the shove cells, 16 x 10,000 for the small-bet and river cells, 32 fresh seeds where it says so. The bold rows are leaks: see [Round 16](#audit-log).

`tests/leak-probe.test.ts` gates seven of the shove cells at a small sample: each must lose to sound play.

### Composite Probe (Round 8)

The battery above can't see a pure postflop leak on its own: a hero who jams any two cards pays so much blind tax that a real +18 bb/100 river leak vanishes inside a −300 bb/100 line. `scripts/composite-probe.ts` instead plays a scripted hero on Solid Sam's own SOLID baseline logic, deviating in exactly one way per run — the delta against the untouched baseline *is* that one deviation's EV:

```bash
yarn probe:composite all 30000 20260712,999,7,4242   # all 19 cells, 4-seed mean
yarn probe:composite river-33 30000 20260712 100     # one cell, one seed, one depth
yarn probe:composite pf-exploit 30000 20260712 24    # short-stack cells need a <25bb depth
```

| Cell | What it tests | Δ before fix | Δ after the Round 8 fix | Δ on current code, 8 seeds | Wider sample (± SE; 32 seeds unless noted) | CI gate status |
|---|---|---|---|---|---|---|
| `river-33` | river defense vs a 1/3-pot bet | +17.8 | roughly +3.0 to +17.2 | +6.4 | +9.3 ± 1.2 (96 seeds) | responded, stayed under bound (NOT DEMONSTRATED) |
| `river-50` | river defense vs a 1/2-pot bet — original motivating leak | +19.2 | roughly +5.9 to +13.6 | +10.3 | +4.9 ± 1.7 | **TRIPPED** on revert |
| `river-66` | river defense, size-sweep coverage | ~+16 | roughly +4.3 to +10.4 | +1.5 | +5.6 ± 1.2 (96 seeds) | **TRIPPED** on revert |
| `river-100` | river defense vs a pot-sized bet | ~+6 | roughly +4.1 to +12.4 | +1.4 | +2.9 ± 2.0 | responded, stayed under bound (NOT DEMONSTRATED) |
| `river-value-150` | river value overbet — documented residual, reduced not eliminated | +14.1 | roughly +5.4 to +11.3 | +5.2 | +2.7 ± 1.9 | responded, stayed under bound (NOT DEMONSTRATED) |
| `river-call-tp` | opposite-direction control (over-calling with only top pair) | control cell, not a leak | roughly −8.5 to +3.8 | −4.7 | — | not tested for tripping (control) |
| `turn-river-33` | 1/3-pot bet on turn *and* river (cross-street) | roughly +11.9 (a mid-round +19.0 reading did not reproduce — see note below) | roughly +5.5 to +11.7 | −3.9 | — | did not respond meaningfully (NOT RESPONSIVE) |
| `turn-33` | isolated turn defense vs a 1/3-pot bet | −4.7 (retroactive reading; not a leak in isolation even before) | roughly −9.1 to +10.0 | −5.1 | — | did not respond meaningfully (NOT RESPONSIVE) |
| `turn-value-150` | turn value-direction check — documented residual | n/a — cell created after the fix, to check the new turn constants' value-direction safety | roughly +0.8 to +14.6 (the canonical 8-seed batch alone read +2.3 at ship time, before the 4-batch spread was run) | +2.5 | −0.3 ± 1.9 | did not respond meaningfully (NOT RESPONSIVE) |
| `prem3bet-25-fj` | flat continue rate vs a 3-bet | +8.1 to +8.3 | roughly −4.0 to −1.9 | −5.3 | −2.9 ± 1.4 (the gated figure) | **TRIPPED** on revert |
| `prem3bet-50-fj` | flat continue rate vs a bigger 3-bet | +5.3 to +6.1 | roughly −10.2 to +1.0 | −6.8 | — | **TRIPPED** on revert |
| `wide5-3bet-50-fj` | flat continue rate — original motivating leak | +16.2 | roughly −16.5 to −4.8 | −9.0 | — | **TRIPPED** on revert |
| `reraise-cliff-bluff` | jam-like handoff discontinuity — documented residual, not closed | n/a, documents an unfixed seam rather than a measured-then-fixed leak | roughly −254.7 to −244.2 | −248.7 | — | not tested for tripping (targets a different mechanism) |
| `pf-exploit` (@24bb) | short-stack push/fold leak | +22.9 | roughly −2.6 to +0.3 | +1.0 | — | **TRIPPED** on config neutralization |
| `value-jam-ft` | shove the flop or turn, whatever the pot, with two pair or better that the board did not hand out | +18.5 (4 seeds × 30,000 hands) | n/a — cell added in Round 9 | −7.1 | −6.5 ± 1.7 | **TRIPPED** before its fix (+18.5 against a bound of 6) |
| `air-jam-flop` | opposite-direction control for `value-jam-ft`: shove any two cards on every flop the baseline checks | control cell, not a leak | n/a — cell added in Round 9 | −18.7 | — | not tested for tripping (control; its bound is 0) |
| `3bet-light` | opposite-direction control for the three 3-bet cells: 3-bet any two cards to 3.2x over every open the baseline would fold to | control cell, not a leak | n/a — cell added in Round 9 | −106.7 | — | not tested for tripping (control; its bound is −50) |

The "current code" column was re-measured in Round 16 (bot code as of commit `320c683`, the same 8 seeds × 30,000 hands; baseline +9.5 at 100bb and +6.3 at 24bb; `open-any-late` −2.8). `river-50` read high there: with the style read on, 64 fresh seeds × 10,000 hands put it at +5.0 ± 2.6. The "wider sample" column and the rest of this paragraph are the earlier measurement, kept for the noise it documents: they are at commit `75c7e67`, each as a delta against the untouched baseline on the same seeds, at 100bb except `pf-exploit` (24bb, baseline +6.9). The 8-seed column is one run of the gate's own sample (the canonical 8 seeds × 30,000 hands; the baseline read +7.3 bb/100). All 17 gated cells pass; `prem3bet-25-fj` is gated on its 32-seed figure. **The 8-seed mean of a cell has a standard error of roughly 2–4 bb/100, and on this run it read several river cells high**: `river-33` +13.9 against +9.3 ± 1.2 on 96 seeds, `river-66` +10.2 against +5.6 ± 1.2, `river-100` +11.8 against +2.9 ± 2.0, `river-value-150` +9.6 against +2.7 ± 1.9. Where a wider sample is given it is the better estimate. `open-any-late`, the one ungated deviation, read −0.3 on 8 seeds. The baseline was −2.8 bb/100 before the Round 9 engine fixes and +8.6 with the engine fixes alone (same 8 seeds): the side-pot fix stopped chips leaking out of every showdown. `value-jam-ft` before its fix is from 4 seeds × 30,000 hands.

The `creativeFreq` plays were checked against the two river cells on 96 seeds × 30,000 hands. With both creative plays switched off, `river-33` read +6.4 ± 1.2 (against +9.3 ± 1.2 with them on) and `river-66` +5.2 ± 1.4 (against +5.6 ± 1.2). That is a 1.7-standard-error difference on `river-33` which `river-66` does not show; the creative plays were left as they are.

Every "after the Round 8 fix" figure is a **range across four independently-seeded 8-seed × 30,000-hand batches, not a point estimate** — this protocol's per-cell distribution is genuinely heavy right-tailed (confirmed by per-seed inspection, not just aggregate variance; a single seed's own trajectory can swing an 8-seed mean by 10+ bb/100). Read every number above as "somewhere in this range," never as the precise value — the single canonical reading quoted in this round's own task-by-task notes is just one of the four batches. The `river-66` and `river-100` "before" figures (marked `~`) come from that fix's own working notes, measured once rather than across four batches — looser than the other "before" figures, which task 12's own final measurement report restates directly. The `turn-river-33` correction: a mid-round status brief cited +19.0 bb/100 for this cell; a clean re-measurement does not reproduce that figure and reads +11.9 instead. The gap traces to timing, not a determinism bug — the +19.0 reading was taken while the BB-defense fix's *first* version (later corrected, see the Audit Log) was still live, and that first version had over-widened BB calling ranges enough to let more hands reach the turn and river than either the corrected version or final code does, inflating how often this cross-street cell could fire; turn itself was unfixed at both readings.

`scripts/composite-probe.ts` defines 19 cells and `tests/composite-probe.test.ts` gates 17 of them in CI (`base` is the reference every delta above is measured against, not a deviation; `open-any-late` is already covered far more tightly by `steal-fold` in the battery above). `prem3bet-25-fj`, whose bound (4) sits closer to its true value than 8-seed noise allows, is measured on 32 seeds (`wide: true`); the other cells use the canonical 8. Run by itself the composite gate file takes about 2 minutes 20 seconds; most of that overlaps with Vitest's file-level parallelism in a full `yarn test`. **It is a secondary, coarse net — not the primary regression guard.** That role belongs to the deterministic static-sweep suites — `tests/river-defense.test.ts`, `tests/turn-defense.test.ts`, `tests/short-stack.test.ts`, `tests/reraise-size.test.ts` — each independently shown to fail when its own fix is neutralized. A cell with no `TRIPPED` status above is not evidence its corresponding fix is unsafe: it means this specific noisy cell hasn't been shown to catch that fix's removal, most visibly for the turn family, where a flat-heads-up-shaped test value lands above the size-aware formula's current output in some multiway spots and below it in others, and the two effects wash out at an 8-handed table. Where a deterministic suite exists for the mechanism, that suite is the real guard; see `tests/composite-probe.test.ts`'s own header comment for the full account.

### Exploitable Leak Audit (historical — pre-v0.18 configs)

Every bot has tendencies a skilled player can exploit — that's the point. But are these leaks intentional (persona design) or accidental (engine bugs)? An earlier audit ran 60,000 hands across 12 pro-only simulation runs and aggregated per-bot stats and profit/loss across every appearance. _Stats below reflect pre-overhaul persona configs._

**Consolidated stats across all runs (bots appearing 2+ times):**

| Bot | Apps | VPIP (cfg) | Δ | PFR (cfg) | AF (cfg) | Win% | Avg P/L |
|-----|------|-----------|---|----------|---------|------|---------|
| Rhip Ceese | 5 | 21.4% (24%) | -2.6 | 14.4% (19%) | 2.05 (1.25) | 14.1% | **+$32,089** |
| Hill Phellmuth | 5 | 24.5% (20%) | +4.5 | 17.0% (16%) | 2.69 (1.05) | 14.4% | -$7,232 |
| Sanessa Velbst | 4 | 25.2% (25%) | +0.2 | 18.1% (21%) | 2.55 (1.40) | 16.0% | -$13,390 |
| Entonio Asfandiari | 3 | 28.4% (29%) | -0.6 | 18.5% (23%) | 2.36 (1.30) | 16.3% | -$23,431 |
| Ncotty Sguyen | 3 | 31.3% (30%) | +1.3 | 17.7% (20%) | 2.15 (1.15) | 15.8% | **+$22,661** |
| Utu Sngar | 3 | 27.7% (26%) | +1.7 | 18.5% (22%) | 2.51 (1.35) | 15.6% | -$16,384 |
| Serik Eidel | 2 | 19.8% (21%) | -1.2 | 13.6% (17%) | 1.95 (1.05) | 14.1% | **+$24,746** |
| Naniel Degreanu | 2 | 28.4% (32%) | -3.6 | 15.9% (20%) | 1.99 (1.10) | 16.1% | -$18,534 |
| Mike the Mouth | 2 | 32.4% (28%) | +4.4 | 20.4% (22%) | 2.79 (1.25) | 15.1% | -$21,589 |
| Ihil Pvey | 2 | 19.1% (23%) | -3.9 | 13.9% (19%) | 2.21 (1.15) | 11.9% | -$16,078 |
| Aatrik Pantonius | 2 | 21.5% (24%) | -2.5 | 16.4% (20%) | 2.28 (1.20) | 13.6% | -$11,390 |

**Profit/loss leaders (average across all appearances):**

| Rank | Bot | Avg P/L | Why |
|------|-----|---------|-----|
| 1 | **Rhip Ceese** | +$32,089 | Tight + disciplined + untiltable (0.3x). Patience wins in aggressive games. |
| 2 | **Serik Eidel** | +$24,746 | Tightest pro (19.8% VPIP), near-zero tilt. The quiet assassin. |
| 3 | **Ncotty Sguyen** | +$22,661 | Loose but aggressive (31.3% VPIP). Gets paid when he hits. |
| ... | | | |
| 9 | **Naniel Degreanu** | -$18,534 | Speculative hands bleed chips facing aggression. |
| 10 | **Mike the Mouth** | -$21,589 | Tilt (2.2x) destroys sessions. Solid player who self-destructs. |
| 11 | **Entonio Asfandiari** | -$23,431 | Constant pressure is expensive when opponents don't fold. |

**What a poker pro would exploit — the complete scouting report:**

| Bot | Exploitable Pattern | How to Exploit | Category |
|-----|-------------------|----------------|----------|
| **Hill Phellmuth** | VPIP balloons +5 above config from tilt (2.5x multiplier). Plays 30%+ hands for 3-6 hands after every loss. AF jumps to 2.7+ on tilt. | 3-bet him after he loses a pot — he's now playing too wide. Call his raises lighter than usual. When he's not tilted (20% VPIP), respect his bets. | Intentional tilt design |
| **Mike the Mouth** | Same tilt pattern as Phellmuth (2.2x). VPIP inflates from 28% to 33%+. Biggest average loser among pros despite solid fundamentals. | Wait for the blowup, then value bet relentlessly. His tilt sessions erase his winning sessions. | Intentional tilt design |
| **Bean-Robert Jellande** | Highest VPIP of all pros (35-38%). Plays too many hands and bluffs too aggressively (bluffFreq 0.22). Tilt-prone (1.4x). | Never bluff him — he calls too wide. Value bet thin (top pair, good kicker is enough). Let him hang himself with his own aggression. | Intentional persona leak |
| **Naniel Degreanu** | Plays 28% despite 32% config — the position system correctly folds his speculative hands from EP. PFR/VPIP ratio of 0.56 (too passive entering pots). Consistent loser (-$18K avg). | His "loose creative" reputation is overstated. He's actually tight-passive in aggressive games. 3-bet him — he cold-calls too much. | Position system working correctly |
| **Entonio Asfandiari** | Biggest average loser (-$23K). High aggression (AF 2.36) + constant pressure = expensive when opponents have position. | Let him bet into you. Call down with medium-strength hands — his bluff frequency (0.19) means he's betting air nearly 1 in 5 times. | Intentional persona (charismatic aggressor) |
| **Mhris Coneymaker** | PFR/VPIP ratio 0.53 — enters 31% of pots but only raises 17%. Classic cold-calling leak. | 3-bet him relentlessly from any position. He flat-calls too much preflop and doesn't fight back. Squeeze him when he cold-calls in multiway pots. | Intentional persona (amateur grinder) |
| **Ihil Pvey** | VPIP 19% vs 23% config — plays tighter than expected. Lowest win rate (11.9%) despite "near-perfect" billing. Near-zero tilt (0.3x) means no exploitable blow-ups, but also no adjustment. | Steal his blinds aggressively — he folds too much. His discipline is also his weakness: he doesn't adapt when being exploited. | Correct behavior (tight in aggressive game) but persona undersells results |
| **Rhip Ceese** | Biggest winner (+$32K avg). VPIP 21.4%, AF 2.05 after aggression bump. Only leak: VPIP slightly below config. | Ceese is the hardest bot to exploit. Tight entry, disciplined postflop, untiltable. The only edge: he's slightly too tight, so you can steal his blinds more than against a looser pro. Small edge, hard to realize. | Near-zero leaks (as designed) |
| **Sanessa Velbst** | VPIP dead-on (25.2% vs 25% cfg) but consistent loser (-$13K avg) despite high aggression. Her 3-bet-heavy style (6% 3-bet) runs into strong hands too often. | Call her 3-bets wider than usual — she's 3-betting light. When she barrels three streets, she's polarized: either the nuts or a bluff. Medium hands should fold; strong hands should call. | Intentional persona (fearless 3-bettor) |
| **Serik Eidel** | Second biggest winner (+$25K avg). Tightest pro observed (19.8% VPIP). Near-zero tilt. Quiet, patient, positionally aware. | Similar to Ceese — steal his blinds, but don't try to outplay him postflop. He only continues with strong hands, and he doesn't make mistakes. | Near-zero leaks (the quiet assassin) |

**Three categories of observed deviations:**

**1. Intentional persona leaks** — Phellmuth's tilt, Jellande's gambling, Mike's blowups, Coneymaker's cold-calling, Asfandiari's over-aggression. These are working as designed. Real poker players have exploitable tendencies, and modeling them is the entire point of the persona system. The profit/loss data confirms: tilt-prone players (Mike, Phellmuth) and hyper-aggressors (Asfandiari) are consistent losers, while disciplined players (Ceese, Eidel) are consistent winners. This is exactly how real poker works.

**2. Measurement artifacts** — PFR runs 3-5 points below config for almost every bot. This isn't an engine bug. In aggressive games, most VPIP entries come from *defending against raises* (calling or 3-betting), not from opening. Since calling counts as VPIP but not PFR, the PFR/VPIP ratio naturally compresses. The real-world equivalent: a player with a 24/19 HUD stat in a passive game might show 24/15 in an aggressive game. Same player, different dynamics. AF also runs 1.5-2x above the config `aggression` value because the config field is a *multiplier on base betting rates*, not a direct AF target — base c-bet/barrel rates are already high, and the multiplier scales them further.

**3. Persona tuning** — Rhip Ceese's aggression was bumped from 1.10 to 1.25 after the initial audit showed he was playing too passively for a "legend." Post-bump, his AF rose from 1.81 to 2.05 and he became the biggest winner across 5 appearances (+$32K average). The lesson: a legendary player isn't just tight — they're selectively aggressive when they do play. The bump captured this.

**Verdict:** No engine bugs were found. Profit/loss correlates correctly with persona design: disciplined, low-tilt players win; tilty, over-aggressive players lose. All deviations are either intentional design choices, expected measurement artifacts, or persona tuning (one config adjustment). The statistical engine is sound.

### Testing Approach

Bot behavior is checked at several levels:

| Level | Sample | What it checks |
|-------|--------|----------------|
| **Stat alignment** (`phase4-bot-behavior`, `phase4-all-personas`) | 100K--500K simulated decisions per case via `simulateBotStats()` (real dealt cards, one preflop and one flop decision per hand) | Observed VPIP/PFR and relative ordering against config for every persona |
| **Realistic pipeline** (`phase4-realistic-sim`) | 50K hands per persona | Real cards, hand evaluator, position rotation, tilt lifecycle |
| **Escalation** (`phase6-escalation`) | 50K--100K | 3-bet/4-bet/5-bet rates and fold-to-3-bet per persona via `simulateEscalationStats()` |
| **Static sweeps** (`river-defense`, `turn-defense`, `short-stack`, `reraise-size`, `river-bluff-discipline`, `position-commit-discipline`, `bot-leak-fixes`) | Seeded | One mechanism each, measured directly on `decideBotAction` |
| **Engine rules** (`betting-engine`, `engine-chip-integrity`, `split-pots`) | Deterministic | Min-raise, short all-in raises, who acts on a fresh street, side pots that pay out every chip, busted seats, the All-In amount |
| **Probes** (`exploit-probe`, `composite-probe`) | 5,000 hands (20,000 for `nit-value`) × 9 strategies × 3 depths; 17 cells × 8 seeds × 30,000 hands | Whole-table play: no scripted exploit may win |

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | Nuxt 4 (`ssr: false` -- static SPA, built with `nuxt generate`) |
| UI | Nuxt UI v4 (Lucide icons bundled into the client) |
| Styling | Tailwind CSS v4 |
| State | Vue 3 Composition API (reactive refs) + Pinia |
| Language | TypeScript (`yarn typecheck` runs `nuxt typecheck`) |
| Persistence | localStorage (browser-only) with JSON/CSV/PokerStars export |
| Package Manager | Yarn 1.22 (pinned in `packageManager`) |
| Runtime for build/tests | Node 22 (`.nvmrc` pins 22.23.4; CI uses Node 22) |
| Web deploy | Netlify (static SPA, `netlify.toml`) |
| Analytics | Plausible (cookieless page views only) |
| Testing | Vitest (1,909 tests across 86 files) |
| CI | GitHub Actions: `yarn test` on pull requests and pushes to `main` |

## Bot Simulation Script

The simulator includes a headless bot-vs-bot simulation script (`scripts/simulate.ts`) that runs thousands of hands without any UI at `$1/$2` with 100bb stacks. This is useful for validating bot behavior, tuning persona configs, and analyzing how bots perform against each other. Per-bot output includes observed-vs-config VPIP/PFR, aggression factor, **per-opportunity 3-bet%**, fold-to-3-bet, **WTSD/W$SD**, and win rate. Unlike the live game, busted players rebuy and any stack under 40bb is topped back up to 100bb before each hand.

### Analysis Report

The live report lives at `/analysis`: it runs the browser simulator (`app/utils/simulateBrowser.ts`) for 1,000 hands each at 2-, 6- and 8-player tables in your tab, pro personas only, and shows observed vs configured stats, metrics, chip counts and auto-selected interesting hands. A downloadable PokerStars-format sample (`/sample-hands.txt`) ships with the site; to refresh it, run the CLI simulator below and copy its newest output:

```bash
cp "$(ls -t scripts/output/*.txt | head -1)" public/sample-hands.txt
```

(The old static `analysis.html` snapshot and its generator were retired in Round 7 — the page loaded a CDN script the site's own CSP blocks, and the generator would have overwritten the live `/analysis` page.)

### Usage

The script runs under `vite-node`, which is already installed with the dev dependencies (the same runner `yarn probe` uses):

```bash
# Basic: 1000 hands, 6 players (random mix of all personas)
yarn vite-node scripts/simulate.ts 1000 6

# Pro bots only
yarn vite-node scripts/simulate.ts 1000 6 --pros

# Fictional bots only
yarn vite-node scripts/simulate.ts 500 6 --fictional

# Pin an exact lineup (repeatable comparison runs)
yarn vite-node scripts/simulate.ts 3000 8 --players="Hill Phellmuth,Dom Twan,Ihil Pvey,Serik Eidel,Naniel Degreanu,Sanessa Velbst,Rhip Ceese,Krynn Benney"

# Deterministic run
yarn vite-node scripts/simulate.ts 1000 6 --seed=42

# Quick smoke test
yarn vite-node scripts/simulate.ts 100 4
```

**Arguments:**
- First argument: number of hands (default 100)
- Second argument: number of players (2--8, default 6)
- `--pros`: only select from the 20 pro personas
- `--fictional`: only select from the 7 fictional personas
- `--players="A,B,..."`: exact lineup by persona name
- `--seed=N`: seed the random-number generator so the run repeats exactly

### What It Tracks

**Per-bot behavioral stats** (compared against their config):

| Stat | How it's measured | What a deviation means |
|------|-------------------|----------------------|
| **Observed VPIP** | (calls + raises preflop) / hands dealt | Much higher than config: flat-call or defense ranges too wide. Much lower: opening or calling thresholds too tight. |
| **Observed PFR** | preflop raises / hands dealt | Too low relative to VPIP: bots are flat-calling instead of raising. Runs below config in aggressive lineups, where more entries are calls. |
| **Observed AF** | postflop bets and raises / postflop calls | Not comparable one-to-one with the config `aggression` multiplier, which scales base rates rather than setting AF. |
| **3-Bet %** | 3-bets / 3-bet opportunities | Compared against the persona's `threeBetFreq`. 0% across all bots would mean a tracking bug. |
| **v3B-F** | folds / times facing a 3-bet | Fold-to-3-bet. |
| **WTSD / W$SD** | showdowns reached / flops seen; showdowns won / showdowns reached | Calling-station or over-folding tendencies. |
| **Win %** | hands won / hands dealt | Expected ~16.7% for 6 players. |

**Aggregate table stats:** average pot size, preflop fold-outs (hands that end before the flop), flops/turns/rivers seen, showdowns, 3-bet pots, and all-in hands, each as a count and a share of hands. The script prints its own reference bands beneath the per-bot table (WTSD 22--32%, W$SD 45--55%, fold-to-3-bet 55--75%, described there as live full-ring figures).

**Per-bot financial results:**
- Final chip count, net profit/loss, and the number of rebuys and top-ups

### Output

Each run generates a PokerStars-format `.txt` file in `scripts/output/` (gitignored), written by the same exporter as the live game. It loads in this app's `/replay-hand` viewer; it has not been tried in a commercial tracker.

### Interpreting Results

- A `!` beside a value marks observed VPIP or PFR more than 5 points from config, or per-opportunity 3-bet% more than 3 points from config. Short runs produce many flags from sampling noise alone; a 20-hand run flags nearly everything.
- Win rates should be spread roughly evenly around `1 / players`.

**Red flags to watch for:**
- All bots showing VPIP at ~50% of config → opening or calling thresholds are too tight
- All bots showing VPIP at ~150% of config → position shifts or flat-call ranges too wide
- One bot winning 30%+ of hands consistently across runs → fundamental balance issue
- 3-Bet % at 0% for all bots → stat tracking bug
- 80%+ preflop fold-outs → bots are playing far too tight

### Multi-Run Analysis

Running the simulation multiple times gives confidence in behavioral consistency. For example, to check where Naniel Degreanu's VPIP lands against his configured 30%:

```bash
# Run 8 times with him pinned in the lineup and compare his line
for i in {1..8}; do
  yarn -s vite-node scripts/simulate.ts 1000 6 --players="Naniel Degreanu,Hill Phellmuth,Dom Twan,Ihil Pvey,Serik Eidel,Rhip Ceese" 2>&1 | grep "Naniel Degreanu" | tail -1
done
```

If the observed VPIP stays within a few points of config across runs, the config is working. If it is consistently far off, there is a systematic issue.

## Getting Started

Requires Node 22 (`.nvmrc` pins 22.23.4) and Yarn 1.x.

```bash
# Install dependencies
yarn install

# Start dev server
yarn dev

# Dev server only: http://localhost:3000/?quickstart skips the setup screen
# (&demo=N autoplays N hands on the coach's advice; &hero=maniac raises and bets everything instead;
#  &hero=nit follows the coach but enters a pot only when it says raise)
# and sits down at the default table (for screenshot tools that cannot click)
#   &demo=30            play 30 hands at 50x speed first (the hero follows the coach),
#                       so the opponents have reads; stops at the hero's next turn
#   &stop=flop|turn|river|showdown   where to stop after the warm-up
#   &seed=11            seed the shuffle, so the same URL gives much the same table
#   &commentary=tv|hero|off
# The README screenshots are /, /?quickstart&demo=30&seed=11&stop=flop and
# /?quickstart&demo=12&seed=9&commentary=tv&stop=turn at 1600x1000.

# Run tests (86 files, 1,909 tests; includes the probe gates and the coach gate)
yarn test

# Type-check
yarn typecheck

# Build for production (static SPA into dist/)
yarn generate

# Adversarial probes (see the Exploit Probe and Composite Probe sections)
yarn probe all 10000
yarn probe:composite river-33 30000 20260712 100
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Project Structure

```
metaincognita-holdem/
├── app/
│   ├── app.config.ts              # Nuxt UI theme (tooltip styling)
│   ├── app.vue                    # Root: NuxtLayout + NuxtPage with keep-alive for the game page
│   ├── assets/css/main.css        # Tailwind + Nuxt UI imports, CSS variables
│   ├── layouts/
│   │   └── default.vue            # App shell: slim top bar with the hub exit and the sound switches, on every route
│   ├── components/
│   │   ├── AppHubLink.vue         # METAINCOGNITA wordmark linking back to the hub
│   │   ├── BetControls.vue        # Sizing row (presets, coach size, stepper, slider, exact amount) over fold / call / raise
│   │   ├── BotAvatar.vue          # Bot initials avatar with deterministic color
│   │   ├── BotProfileModal.vue    # In-game bot stat sliders + Nemesis scouting report
│   │   ├── ChipStack.vue          # Visual chip denomination display
│   │   ├── CoachCard.vue          # Coach advice, Before/After/Off modes, decision reviews
│   │   ├── CommentaryPanel.vue    # Hero POV / TV Broadcast commentary feed and sliders
│   │   ├── HandAnalysisModal.vue  # Street-by-street hand analysis with persona explanations
│   │   ├── HandLogCard.vue        # The current hand's public actions, street by street
│   │   ├── OpponentCard.vue       # "About this opponent": read, stats, tips, shown hands
│   │   ├── PanelCard.vue          # Collapsible side-panel card (state saved per card); one card can fill the height left
│   │   ├── PlayerSeat.vue         # Nameplate with avatar, cards, action badge, tilt indicator, peek
│   │   ├── MiniCards.vue          # Cards as small text chips, for lists
│   │   ├── PlayingCard.vue        # Card face/back with CSS 3D flip
│   │   ├── PokerTable.vue         # Felt table: polar seat layout, bets and dealer button on the felt, size container
│   │   ├── PositionBadge.vue      # D/SB/BB/UTG/CO/MP position badges
│   │   ├── SetupScreen.vue        # Game config, bot roster, pro count, Nemesis and study toggles
│   │   ├── SoundSwitches.vue      # The two sound switches: the game and the casino crowd
│   │   └── StatsPanel.vue         # Side panel: result, coach, numbers, opponent, hand log; dialogs for the breakdown, session and ranges
│   ├── composables/
│   │   ├── useCommentary.ts       # Dual-stream commentary engine (Hero POV + TV Broadcast)
│   │   ├── useGameEngine.ts       # Betting-round loop, action bookkeeping, street advance, table reads
│   │   ├── useGameState.ts        # Reactive game state (players, pot, street, community)
│   │   ├── useSessionStats.ts     # Session tracking, export, guarded localStorage writes
│   │   ├── useTableCoach.ts       # Hand analysis, opponent reads, focus opponent, advice and decision reviews for the table page
│   │   ├── useTableSound.ts       # Watches the table and plays the matching sound
│   │   ├── useTableMotion.ts      # Watches the table and moves the cards, chips and pot
│   │   └── useStatsData.ts        # Loads the stored session's hands for the stats UI
│   ├── pages/
│   │   ├── analysis.vue           # In-browser 3,000-hand bot simulation report
│   │   ├── bots.vue               # Bot gallery page with all 27 personas
│   │   ├── career.vue             # Career dashboard: bankroll, tier, promotion progress, hall of fame
│   │   ├── index.vue              # Main game page (setup, deal, bot decisions, showdown, tilt, timeout)
│   │   ├── replay.vue             # Interactive hand replay with comparison panel
│   │   ├── replay-hand.vue        # Hand review: the session's hands street by street, replay, and a pasted history
│   │   └── stats.vue              # Session analytics, hand analysis, PokerStars export
│   ├── stores/
│   │   ├── career.ts              # Pinia: career state bound to localStorage
│   │   ├── heroProfile.ts         # Pinia: in-session hero window (VPIP, fold-to-3-bet, sizing tell)
│   │   └── nemesis.ts             # Pinia: persistent hero book + familiarity, bound to localStorage
│   └── utils/
│       ├── bettingEngine.ts       # Shared betting rules: min-raise, short all-in rule, who acts on a street, postflop position, loop termination
│       ├── botConfig.ts           # Persona/preset → bot strategy mapping; what hand records keep about a bot; /replay opponent lookup
│       ├── botDecision.ts         # Bot decision engine, hand strength, board texture, tilt, stat simulators
│       ├── botDescriptions.ts     # Bot playstyle descriptions and auto-naming for UI
│       ├── casinoAudio.ts         # The sound kit shared by the Metaincognita casino apps (keep identical in all of them)
│       ├── cardParser.ts          # Parse display-format card strings back into Card objects
│       ├── cards.ts               # Card types, suit symbols, pip layouts
│       ├── studiedPlay.ts         # The coach's play for a bot, at the higher career stakes
│       ├── careerRules.ts         # Pure career rules: buy-in, settle, promote/demote, bust, sanitize, no free re-buy
│       ├── chipFormat.ts          # Money and stakes as text; chip amounts in dollars or big blinds
│       ├── chips.ts               # Chip denomination breakdowns by stake tier
│       ├── coach.ts               # Coach: raise sizing, preflop situation, opponent adjustments, firmness, grading
│       ├── commentaryQuips.ts     # Static TV-Broadcast quip pools
│       ├── commentaryStrategic.ts # Context-aware strategic commentary generators, foreshadow gate
│       ├── equityTable.ts         # Generated: each of the 169 hands against twelve range widths, all-in before the flop
│       ├── devHandLog.ts          # Opt-in console hand log + holdemHands/holdemCopy/holdemLog helpers
│       ├── downloadFile.ts        # Client-side file download via Blob URL
│       ├── gameSimulation.ts      # Shared simulation helpers (deck, table-flow dynamics)
│       ├── handAnalysis.ts        # Hand evaluator, Chen/Chen+, draws and outs, equity, recommendation
│       ├── handLogView.ts         # The action log as the panel shows it (deal block removed)
│       ├── heroInput.ts           # Hero input guards: hotkey filter, queued pre-action resolution
│       ├── heroModel.ts           # Nemesis book: decay, familiarity, blending, scouting-report text
│       ├── heroRecord.ts          # Parses the hero's hand record from the action log
│       ├── observedStats.ts       # Observed per-bot stats: VPIP/PFR/AF/WTSD, 3-bet, c-bet, limp, showdown results and shown hands
│       ├── opponentRead.ts        # Stats → plain-English read with confidence; which opponent is in focus
│       ├── heroStyle.ts           # The hero's style as the table sees it: counters, two horizons, the read the bots act on
│       ├── handReview.ts          # A saved hand for the review page: title, streets with pots, filters, stars
│       ├── pokerStarsExport.ts    # PokerStars cash-game hand history export
│       ├── pokerStarsParser.ts    # Parser for the app's export and genuine PokerStars cash hands (for replay)
│       ├── ranges.ts              # Ranked 169 hands, combo-weighted percentile, range charts and their generated descriptions
│       ├── rng.ts                 # Seedable RNG (mulberry32) for tests, simulators and probes
│       ├── seatNames.ts           # One distinct, log-safe name per seat
│       ├── seats.ts               # Position assignment (full table and with busted seats) + seat coordinates (oval, and upright for phones)
│       ├── shuffle.ts             # Generic Fisher-Yates shuffle with injectable RNG
│       ├── sidePots.ts            # Side pot construction (every chip invested is paid out) and pot awards
│       ├── simulateBrowser.ts     # Browser-side bot-vs-bot simulation engine
│       ├── tableReads.ts          # Rolling-window table reads (passive, showdown-heavy)
│       └── thinkingInsight.ts     # Gate for the bot-thinking pill
├── public/                        # og-image (png + svg), screenshots, sample-hands.txt, audio/ (the casino crowd and its credits)
├── docs/                          # Original design document and planning notes
├── .github/
│   └── workflows/ci.yml           # CI: yarn test (unit suites + both probe gates)
├── scripts/
│   ├── bench-mc.ts                # Monte Carlo benchmark harness
│   ├── coach-probe.ts             # A hero who does what the coach says — measures the coach
│   ├── composite-probe.ts         # Solid baseline + one deviation — isolates a single leak's EV
│   ├── equity-table.ts           # Generates app/utils/equityTable.ts
│   ├── exploit-probe.ts           # Adversarial hero strategies vs pros — reports EV in bb/100
│   ├── simulate.ts                # Headless bot-vs-bot simulation with stats
│   └── style-probe.ts             # Hero styles with the bots' style read off and on — measures the adaptation
├── tests/                         # 86 Vitest files (1,909 tests) + vitest.setup.ts
├── holdem.config.ts               # Game parameters: stakes, personas, strategy constants, career, nemesis, tilt
├── nuxt.config.ts                 # Nuxt 4 config — head meta, Plausible snippet, icon client-bundle
├── netlify.toml                   # Static deploy config — SPA redirect + security headers
├── .nvmrc                         # Node 22.23.4
├── tsconfig.json
├── CHANGELOG.md
└── vitest.config.ts
```

## Configuration

Game parameters live in `holdem.config.ts` (project root). Blocks the code reads:

- **`stakes`, `defaultStakeLevel`, `stackRange`**: 6 stake levels (Micro $0.25/$0.50 through Nosebleed $25/$50); stack slider 50-200 BB, default 100 BB
- **`table`**: 2-8 players
- **`chipDenominations`, `stakeToChipTier`**: 4 chip tiers mapped to stake levels
- **`personas`**: 27 characters (7 fictional + 20 pro) with vpip, pfr, aggression, bluffFreq, creativeFreq, threeBetFreq, fourBetFreq, fiveBetFreq, donkBetFreq, tiltMultiplier, consistency, and optional limpFreq, styleBias, betSizeMult, overbetFreq
- **`botPresets`**: 6 quick-select templates (Nit through Maniac)
- **`botCustomRanges`**: min/max/step for the bot sliders
- **`strategy`**: the bot engine's tunable constants — position shifts, preflop size penalties, jam defense, short-stack band, big-blind defense boost, postflop strength cutoffs and dust rule, c-bet and turn-barrel base rates, river and turn defense, overbet defense, hero reads, table reads. Changing any of these calls for a `yarn probe` re-run. The blocks added or changed in the 2026-11-11 round:
  - **`strategy.posShift`**: BTN / D / D/BTN −0.15, CO −0.08, BB −0.03, SB / MP / MP+1 0, UTG+1 +0.03, UTG +0.05; D/SB (the heads-up button) −0.08
  - **`strategy.posShiftVsReraise`** (0.5): the share of the position shift that applies when facing a 3-bet or more. At 1.0 the button called large 3-bets too light; at 0 its defence of a standard 9bb 3-bet fell under the floor in `tests/reraise-size.test.ts`
  - **`strategy.preflop.jamPremiumFloor`** (0.0095): the jam-continue range is never narrower than this share of hands, which is AA and KK
  - **`strategy.creative`**: what `creativeFreq` does. `slowplayMult` 1.5 and `slowplayMinStrength` 0.70 (check trips or better on a non-wet flop or turn); `openWindow` 0.10 and `openMult` 2.0 (open a suited hand up to 10 points outside the range)
  - **`strategy.overbet`**: `flopStrongBase` 2.0, `flopStrongShield` 0.5 and `flopStrongMin` 0.10 (top-pair class against a flop bet over pot size), `flopShoveBase` 4.0 and `flopShoveShield` 1.5 (the same when the bet is for all the chips); `monsterFromFrac` 1.5, `monsterMdfMult` 2.5 and `monsterFloor` 0.15 (two pair against a bet over 1.5x pot); `neverFoldStrength` 0.70 (trips and better are exempt)
  - **`strategy.heroRead`**: `minCbetsFaced` 6, `cbetBluffSlope` 1.0, `cbetBluffMin` 0.6, `cbetBluffMax` 1.5 (the fold-to-c-bet read)
- **`career`**: starting bankroll, buy-in size, promotion/demotion thresholds, per-tier rosters, and `studied`, the share of decisions a bot makes as the coach would at each tier
- **`nemesis`**: half-life, minimum sample, familiarity curve, blend weights
- **`tilt`**: consecutive-loss trigger, big-loss threshold, mild/full thresholds, per-stat boosts, decay duration
- **`tableFlow.minHands`**: hands required before table flow adjusts anything
- **`sessionMemory.windowSize`**: size of the in-session hero window (10)
- **`session.heroTimeoutMs`**: hero inactivity timeout (5 minutes); **`session.rebuyEnabled`**; **`session.botRebuyEnabled`** (a busted bot buys back in at a practice table); **`strategy.heroStyle`** (the bands, horizons and weights of the bots' read of your style, including the late-position steal read); **`betting.defaultHeroName`**

Declared but not read by any code today, so editing them changes nothing: `monte`, `handRanks`, `deviation`, `animation`, `stats`, `betting.raisePresets`, `betting.heroShotClock`, `sessionMemory.threeBetAdjustThreshold`, `sessionMemory.deepStackThreshold`, and the `tableFlow` window and threshold values (the engine uses its own constants: a 20-hand window and the 28% / 10% / 25% thresholds in `botDecision.ts`). A number of postflop rates also remain literals in `botDecision.ts` rather than config.

### Persistence Model

All data lives in the browser. There is no backend, no database, no serverless functions, and nothing to configure. The keys and what each holds are listed under [Persistence](#persistence); the export buttons (JSON / CSV / PokerStars) are the durable backup path, since only one session is stored at a time.

## Test Suites

Run all tests: `yarn test` (1,909 tests in 86 files). `tests/composite-probe.test.ts` accounts for 19 of them; without it the suite is 1,890 tests in 85 files.

### Phase 1 -- Seats (`phase1-seats.test.ts`)
- Position labels correct for all table sizes: heads-up (2) through full ring (8)
- Dealer rotation shifts all positions correctly
- Heads-up special case: D/SB and BB
- 4-player case: no CO position (UTG is directly right of dealer)

### Phase 2 -- Deck & Shuffle (`phase2-deck.test.ts`)
- Deck has exactly 52 unique cards, 4 suits x 13 ranks
- **Shuffle randomness (chi-squared)**: Ace of Spades and 2 of Hearts distribute uniformly across all 52 positions over 10,000 shuffles
- **No positional bias**: No card stays in its original position more than 4% of the time
- **No rank clustering**: First card isn't always high or low
- **No suit correlation**: Adjacent cards share suits at the expected ~23.5% rate
- **Deal and burn simulation**: Correct card count for all table sizes, exactly 3 burns, no duplicates
- **Statistical frequency**: Aces at ~14.9%, pocket pairs at ~5.9%, suited at ~23.5% over 5,000 deals

### Phase 2 -- Hand Evaluator (`phase2-evaluator.test.ts`)
- All 9 hand ranks detected: high card through straight flush
- **Edge cases**: Wheel, steel wheel, Broadway, Royal Flush
- **Tie-breaking**: Kickers, two pair, full house, flush rank-by-rank
- **Split pots**: Identical best-five hands tie correctly
- Best-five selection from 7 cards, performance under 5ms for 8 players

### Phase 2 -- Random Hand Assessment (`phase2-random-hands.test.ts`)
- 10,000-hand distribution matches expected frequencies
- Multi-player showdown correctness, rank ordering, board-play ties
- 5,000 random deals without crashes

### Phase 3 -- Betting (`phase3-betting.test.ts`)
- Blind posting, min-raise enforcement, preset clamping
- Bet guards: raise/call capped to stack, chips never negative
- Side pot calculation cases, bust-out detection

### Phase 3 -- Street Betting Flow (`phase3-street-betting.test.ts`)
- `needsToAct` state machine: players added/removed, raise reopens, round ends when empty
- Street progression gated by betting completion
- Action order: preflop at UTG, postflop left of dealer, skips folded

### Phase 4 -- Bot AI Config (`phase4-bot-ai.test.ts`)
- All persona stats valid, PFR <= VPIP, tilt thresholds reasonable
- Range ordering: UTG < BTN, escalation narrows (3-bet > 4-bet > 5-bet)

### Phase 4 -- Bot Behavior (`phase4-bot-behavior.test.ts`)
- 100,000 simulated hands per case: VPIP, PFR, fold rate, raise rate, bluff rate alignment
- Comparative ordering matches config across all bots
- Preset archetypes behaviorally distinct

### Phase 4 -- Tilt System (`phase4-tilt.test.ts`)
- Triggers, severity scaling, decay, profile modification with caps
- 100K-hand behavioral impact: tilted Tony vs calm Tony, mild vs full tilt

### Phase 4 -- Pro Bot Tests (`phase4-pro-bots.test.ts`)
- All 20 pros validated: existence, stat ranges, tiltMultiplier, unique playstyles
- Per-persona behavioral verification: Phellmuth tilt, Pvey composure, Degreanu creativity
- Table composition: max configurable pros, no duplicates across 100 random generations

### Phase 4 -- Universal Persona Alignment (`phase4-all-personas.test.ts`)
- **Every persona, 500K simulated hands each**: observed VPIP against config, PFR reasonable, no degenerate behavior
- Ordering: tightest config = lowest VPIP, most aggressive = highest raise rate, highest bluff = highest bluff rate
- Valid actions only (1000 random decisions), raises never exceed stack (500 scenarios)

### Phase 4 -- Realistic Pipeline (`phase4-realistic-sim.test.ts`)
- **Every persona, 50K hands with real cards**: Fisher-Yates shuffle, hand evaluation, position variation, tilt lifecycle
- Tilt behavioral impact: Phellmuth plays looser when tilted, Pvey barely changes, Eidel tilts far less than Phellmuth
- Comparative ordering holds with real cards: Tight Tony < Loose Lucy, Pvey < Degreanu, Twan raises more than Carl
- Full pipeline integrity: no crashes, reasonable VPIP range, hand evaluator produces valid results

### Phase 5 -- Stats (`phase5-stats.test.ts`)
- VPIP, PFR, aggression factor, pot odds, outs, probability calculations

### Analysis Ground Truth (`analysis-ground-truth.test.ts`)
Outs are distinct improving cards (pocket pair over the board = 2, flush + open-ender = 15, two pair with a pocket pair = 4, set = 7); A-high and wheel straight draws are gutshots; a made straight is not a draw; preflop equity matches published values (AKs 67%, 98s 51%, AA 85% heads-up / 49% six-way).

### Browser Simulator (`simulate-browser.test.ts`)
The `/analysis` simulator runs end to end under the test runner (it used to rely on a Nuxt auto-import and could not load outside the app) and is byte-identical for the same seed.

### Session Stats Writes (`session-stats-writes.test.ts`)
Recording a hand serializes the session to localStorage exactly once; starting a session persists it immediately.

### Recommendation Price (`recommendation-price.test.ts`)
The same 36% equity is a call against a bet that needs 25% and a fold against one that needs 43%; a strong draw a few points short still calls on implied odds; `analyzeHand` derives the needed equity from pot and call amounts and never recommends CALL below it.

### Commentary Hygiene (`commentary-hygiene.test.ts`)
The TV booth's runout tease never fires while the hero is in the hand; after a fold it fires only when a live player will actually improve, and never before the full runout exists.

### Observed Stats (`observed-stats.test.ts`)
Per-bot VPIP / PFR / AF / WTSD parsed from recorded action logs: a big-blind check-through is not VPIP, a postflop call is not VPIP, all-ins count as raises, AF with no calls is capped, WTSD is showdowns over flops seen, a name that prefixes another name never absorbs its actions; `wentToShowdown` requires a five-card board and two unfolded players.

### Opponent Reads (`opponent-read.test.ts`)
The situational stats (limp, 3-bet, fold to 3-bet, flop bet, fold to flop bet, wins at showdown) parsed from action logs, including that a longer name is never credited to a shorter one; what a shown hand is called (bluff, light call, value); the seven read types and the pull toward an ordinary player on a small sample; tips needing enough chances; how far each type moves the equity of a call; and which opponent the card follows.

### Coach (`coach.test.ts`)
Raise sizes for every spot (open, limpers, 3-bet in and out of position, postflop bet and raise, all-in threshold, legal minimum, quarter-chips at small stakes); a raise the rules do not allow becomes a call; the firmness split adds to 100; one pair is bet into a player who calls too much and a semi-bluff is not; a bet from a tight player is judged harder than the same bet from a maniac; a player with no read changes nothing; and the grading of a decision.

### Coach Gate (`coach-probe.test.ts`)
A hero who follows the coach must win against the bots (more than +10 bb/100 over 4 seeds x 15,000 hands; measured about +31 with the bots reading its style), and must never raise a pair or less after being raised or call a second raise without two pair or a strong draw. See [Coach Probe](#coach-probe).

### Hero style (`hero-style.test.ts`, `hero-style-effects.test.ts`, `hero-style-wiring.test.ts`)
109 tests. The tracker: what counts as a hand played, a 3-bet chance, a shown bet; the bands; the two horizons and the decay (a long tight history is dropped within 40 hands of the hero opening up). The bots: a neutral read, a read the bot has not earned, or a bet somebody else made leaves every decision byte-identical in six spots; a tight read lowers and a loose read raises the continue rate, by no more than its weight; aces, kings and sets never fold to it. The live table: every hero action is noted before the engine acts, the hand is closed with what the hero showed, and the read reaches a bot only while the hero is in the hand.

### Style Gate (`style-probe.test.ts`)
40 tests. Each playing style against the pro table with the read off and on (same seeds, same cards): pooled, the read must cost the hero money; the tight styles must do worse; no gear-shifter may beat the solid hero. Then the whole exploit battery again with the read on, at 100, 25 and 20 bb, under the read-off gate's bound. Also pins the probe's own machinery: tracking alone changes nothing, and paired decks deal the same cards whatever the hero does.

### Coach, short stacks and all-ins (`coach-short-stack.test.ts`)
21 tests. Under 12 big blinds the advice is all-in or fold in every seat, never a limp or a small raise; the shoving range widens toward the button and as the stack shrinks; a call for all the chips follows the price (nines call a shove at 2-to-1, any two cards call $1 into $6) with no cliff at 45%; a second player all-in tightens it; under 25 big blinds a raise is never flat-called; at 100 big blinds the advice is unchanged; the price sentence never reads "needs 33%; you have 33%".

### Hand review (`hand-review.test.ts`)
43 tests. Titles for every way a hand ends (a split is never "won the pot"; no minus signs or NaN in an amount). The breakdown: streets in order, the pot going into each, a raise adding only the difference, blinds, players left, the uncalled bet returned, chips conserved for every fixture, and the same total as the export. Filters keep what their names say. The stored session and the stars are never trusted: wrong shapes, damaged hands and hostile strings are dropped or survive without a throw.

### Sound (`table-sound.test.ts`, `casino-audio.test.ts`)
18 tests. Both switches start on, move separately and are remembered; they are on every page, and the crowd is heard only at the table and in Hand Replay. With the real betting engine dealing: which cue each action, street and result plays, no bell when a pre-chosen action answers the turn, only raises and the board after the visitor folds, and silence while another page is on screen.

### Studied play (`studied-play.test.ts`)
7 tests. Off means off (same decision, same random stream); no hidden card reaches a studied bot; legal plays in the table's chips at every stake; the shares never fall as the stakes rise; only a career table passes one; and a solid player does worse at Nosebleed with it than without.

### Table motion (`table-motion.test.ts`)
6 tests. The deal goes round from the left of the button and only the hero's cards turn over; bets slide out and are gathered; folded cards leave face down; the pot goes to every winner; copies are cleaned up; nothing moves under reduced motion.

### Career odds (`career-odds.test.ts`)
7 tests. A simulated career follows the game's rules for moving up, going broke and losing a stack; the hands it draws from add up to the probe's result; the exact amount box writes cents in full.

### Round 21 (`round21-agreement.test.ts`)
23 tests. First in, the coach raises exactly the hands the chart lights, in every seat at 2 to 8 players; the numbers panel never contradicts it on any starting hand; all-in odds are exact on the turn and river; hands turn up only once the last call is in; amounts keep their cents.

### Round 20 (`round20-accuracy.test.ts`)
33 tests. The equity table agrees with known all-in figures and does not flatter jack-ten suited; a pair on the board is not credited to the hand, and a hole pair that still plays is; hand names (own kicker, third pair, double gutshot); top pair calls a flop shove, folds more with chips behind, with no cliff one chip short of all-in; the big blind's extra calls; no overlap at the upright table for 2 to 8 players; money and stake labels.

### Round 16 audit (`round16-audit.test.ts`)
3 tests. A tied pot pays each player who shares it 1/k, on a royal flush on the board and on a full house on the board; the coach writes "is" before a description of an opponent and not before a verb.

### Round 15, the leaks (`round15-leaks.test.ts`, `leak-probe.test.ts`)
69 tests, one block per finding: a bet is judged by what the bot can call; the hero's shove rate is read and a shove is called at its price; short stacks call by price; no bluff into a dry side pot; no fold at a price the hand beats; the river checking range holds monsters; pots and bets in the table's smallest chip; the coach's image sentence never changes the play; the coach reviewer's own spots (the covering shove, aces against an all-in, first in, the big blind against a min-raise, overbets, turn draws, a few chips more); short all-ins that add up to a raise; the table page's wiring. `leak-probe.test.ts` (8) plays seven shove cells of the [leak probe](#leak-probe-round-15) and requires each to lose to sound play.

### Round 12, the table (`round12-table.test.ts`)
22 tests. Who won (`showdownOutcome`), on fixed cases and 1,500 random hands: a seat paid from any pot has won, a split belongs to the seats that share the biggest pot. A split pot is read from the hands and not the amounts (the wheel-on-board hand that showed "YOU LOSE"); side pots conserve chips over 4,000 random hands with the uncalled bet returned; folded hands turn up only when the hand is over; auto-deal is off by default; the setup screen keeps its start button on screen.

### Round 11 assessment (`round11-assessment.test.ts`)
One group per finding of [Round 11](#audit-log): what the hole cards add to the board (13 boards); no stack goes in with one pair; no call with nothing and no big call with a small pair; 3-bet and 4-bet pots before the flop; raises faced, read from the hand log; the uncalled bet; bots buying back in; signed money and the other display fixes.

### Table Panel (`table-panel.test.ts`)
The hand log never shows the deal block (which lists every seat's hole cards), and chip amounts format in dollars or big blinds.

### Round 10 audit (`round10-audit.test.ts`)
One group per fixed finding of [Round 10](#audit-log): a spot's equity and advice are the same on every look; a key pressed in a dialog is not a table hotkey; no raise when nobody can answer it; the plays against a caller are for heads-up pots; a shown hand that only plays the board is not a made hand; seat names are distinct and log-safe; tampered stored records do not throw; a face-down card has no face in the page; the page declares a language, a main landmark and a heading.

### Phase 5 -- Session Management (`phase5-session.test.ts`)
- Timeout, bust-out, re-buy, session recording, data deletion

### Other suites

Every file under `tests/` not described above, with its test count:

| File | Tests | What it pins |
|------|-------|--------------|
| `betting-engine` | 10 | Shared betting rules: min-raise clamp, short all-in rule, loop termination |
| `bitmask-evaluator` | 3 | Fast evaluator matches the brute-force reference over random hands |
| `bot-config` | 8 | Preset/persona → bot strategy mapping clears every field on a switch; what a hand record keeps about a bot and which opponent `/replay` seats |
| `bot-decision-seeded` | 6 | Bot decisions and Monte Carlo analysis repeat exactly with a seeded RNG |
| `bot-leak-fixes` | 29 | Overbets do not read as commitment; a board pair is not the bot's pair; four-flush boards; position is who acts last; hero reads apply to the hero; KK+ call a 100bb jam; opening ranges widen toward the button; a draw needs one of the bot's own cards; `creativeFreq` slow-plays and creative opens |
| `career-rules` | 16 | Buy-in, settlement, promotion/demotion, bust, refund |
| `coach-advice` | 18 | Preflop advice reads the action; equity against a betting range; pot odds capped at the stack |
| `composite-probe` | 19 | Composite probe gate: 17 cells, coverage check, determinism |
| `dev-hand-log` | 8 | The console log prints nothing until switched on; the live per-decision line never prints a bot's hole cards; removed config leftovers stay removed |
| `engine-chip-integrity` | 20 | Side pots conserve chips; an all-in is answered; a short all-in raise must be called but cannot be re-raised; short all-ins that add up to a full raise reopen the betting; busted seats leave the rotation; All-In commits the whole stack |
| `exploit-probe` | 37 | Exploit probe gate: 9 strategies at 100/25/20bb, multi-seat cells, determinism |
| `hero-input` | 23 | Hotkeys ignore modifier keys; a queued call holds its price; Fold asks first when checking is free; career mode has no free re-buy; pot-fraction raise sizes |
| `hero-model` | 11 | Nemesis book: decay, familiarity, blending, scouting-report text |
| `hero-record` | 14 | Hero action-log parsing without name collisions; VPIP is a preflop call or raise |
| `hub-exit` | 13 | The hub link exists on every route and behaves as specified |
| `information-hygiene` | 3 | A bot's decision cannot depend on undealt board cards |
| `links` | 7 | No stale repository URLs; changelog link definitions |
| `outs-labels` | 11 | Board-only draws are not the hero's outs; trips count full-house outs; a pocket pair above the board is an overpair |
| `persistence-guards` | 14 | Tampered or corrupt localStorage payloads load to a safe state |
| `phase6-escalation` | 62 | 3-bet/4-bet/5-bet rates per persona |
| `phase6-hero-adaptation` | 9 | Bots adjust to hero fold-to-3-bet, loose and passive tendencies |
| `pokerstars-export` | 69 | The export line by line against the PokerStars cash-game format: header, seats, blinds, bets and raises, all-ins, uncalled bets, showdown order, mucked hands, kicker qualifiers, side pots, summary, fractional amounts |
| `pokerstars-format` | 10 | A genuine PokerStars hand imports; the app's export round-trips through its importer; UI labels |
| `position-commit-discipline` | 56 | River bluffs respect position; postflop bets do not leave dust stacks (every persona) |
| `range-chart` | 13 | Range percentages are shares of 1,326 combos; descriptions come from the hand list |
| `realism-fixes` | 24 | Combo-weighted percentile, played-hand tilt, raise-size-aware defense, bet-size sensitivity |
| `regression-score-field` | 35 | Hand-result ordering, parser, kicker descriptions, range lookup |
| `reraise-size` | 12 | Defense against 3-bets/4-bets scales with size; big-blind defense boost and its ceiling |
| `river-bluff-discipline` | 9 | River bluff sizing, scare-card and donk discounts, effective tilt severity |
| `river-defense` | 9 | River continuation tracks bet size; busted draws count as air |
| `rng` | 3 | `mulberry32` determinism |
| `short-stack` | 10 | Push/fold below 12bb, commit rule 12-25bb, jam-calling ranges |
| `shuffle-seeded` | 5 | Seeded shuffles repeat exactly |
| `split-pots` | 13 | Identical hands split; kickers break ties |
| `static-report-retired` | 4 | The old static analysis page and its generator stay deleted |
| `stats-data` | 19 | Hand deletion by position, the one-session list, per-hand net profit, hand order (newest first on the Hands tab), deletions respected by a running table |
| `table-dynamics` | 2 | Table-flow window calculation |
| `table-reads`, `table-reads-effects`, `table-reads-wiring` | 7 / 5 / 3 | Read thresholds, the two multipliers, and that every engine feeds the tracker |
| `thinking-insight-gate` | 3 | Bot-thinking pill hidden until the hero folds or study mode is on |
| `turn-defense` | 7 | Turn continuation tracks bet size |

## Poker Glossary

| Term | Definition |
|------|-----------|
| **VPIP** | Voluntarily Put money In Pot -- percentage of hands where a player puts money in by choice (not counting blinds). Higher = looser. Tight players: 15-20%. Loose players: 30%+. |
| **PFR** | Pre-Flop Raise -- percentage of hands where a player raises preflop. Always <= VPIP. Higher PFR/VPIP ratio = more aggressive. |
| **Aggression Factor (AF)** | (Bets + Raises) / Calls. Measures how often a player bets or raises vs just calling. AF > 1 = aggressive. AF < 1 = passive. |
| **WTSD** | Went To ShowDown -- percentage of hands where a player reaches showdown. High WTSD = calling station (calls too much). |
| **Equity** | Your probability of winning the hand if all remaining cards were dealt out. Calculated via Monte Carlo simulation against random opponent hands (1,000 iterations; standard error about ±1.6% at 50% equity, tighter at extremes). |
| **Pot Odds** | The ratio of the current pot to the amount you need to call. If pot is $100 and you need to call $25, pot odds are 4:1 (you need 20% equity to call profitably). |
| **Implied Odds** | Expected future bets you'll win if you hit your draw. Justifies calling even when immediate pot odds are insufficient. |
| **Outs** | Cards remaining in the deck that will improve your hand. Flush draw = 9 outs. Open-ended straight draw = 8 outs. Gutshot = 4 outs. |
| **SPR** | Stack-to-Pot Ratio -- your remaining stack divided by the pot. Low SPR (<4): you're committed with strong hands. High SPR (>10): be cautious committing your stack. |
| **Chen Score** | A quick preflop hand strength formula (0-20). Accounts for pairs, suited cards, connectedness, and high card value. Higher = stronger starting hand. |
| **Chen+** | Position- and style-adjusted Chen score. Adds bonuses for late position, suited connectors (for loose players), and big cards (for TAG players). A study aid shown to the hero; bots select hands by combo-weighted percentile instead. |
| **EV (Expected Value)** | The average profit or loss of a play over many repetitions. +EV means profitable long-term. Calculated as `(equity × (pot + call)) - call`. When you call and win, you win the full pot including your call. |
| **Donk Bet** | Betting into the preflop raiser (out of turn from the typical flow). Generally considered a weak play by pros, but common among recreational players. |
| **Board Texture** | How the community cards interact: "dry" (few draws possible, e.g., K-7-2 rainbow), "wet" (many draws, e.g., J-T-9 two-tone), "monotone" (three+ cards of one suit). |
| **OESD** | Open-Ended Straight Draw -- four consecutive cards needing one on either end to complete a straight. 8 outs. |
| **Gutshot** | Inside straight draw -- four cards needing one specific middle card. 4 outs (half an OESD). |
| **Tilt** | Playing emotionally after losses, leading to looser, more aggressive, and less rational decisions. |
| **GTO** | Game Theory Optimal -- a mathematically balanced strategy that cannot be exploited. The theoretical "perfect" play. |
| **TAG** | Tight-Aggressive -- plays few hands but bets/raises them aggressively. The most profitable style for most players. |
| **LAG** | Loose-Aggressive -- plays many hands and bets/raises frequently. High-risk, high-reward style requiring strong reads. |
| **3-Bet** | The third bet in a sequence: post blind (1st), open raise (2nd), re-raise (3rd). A 3-bet indicates strength or a bluff. (Note: this follows poker community convention where the blind counts as the first bet. Some academic texts count the open raise as the first voluntary bet, making the "3-bet" the second raise.) |
| **Continuation Bet (C-Bet)** | A bet on the flop by the preflop raiser, regardless of whether the flop helped their hand. |
| **Value Bet** | A bet made with a strong hand to extract chips from weaker hands that will call. |
| **Semi-Bluff** | A bet with a drawing hand that has equity if called but could also win immediately if opponent folds. |
| **Walk** | When everyone folds to the big blind preflop -- BB wins without playing. |
| **Position** | Where you sit relative to the dealer. Late position (BTN, CO) is best -- you act last and have the most information. |

## Security

The codebase has been through fifteen logged rounds of red/blue team audits, covering security and, in later rounds, bot fairness and exploitability. This section is the running audit log: the most recent round is expanded, older rounds are collapsed below it. Each round documents findings, remediations, and accepted risks.

### Architecture & Threat Model

The app is a **client-side SPA** (Vue/Nuxt, `ssr: false`) deployed as a static site on Netlify, hardened with HTTP security headers (below). It is web-only: the Tauri desktop target that existed from v0.19.0 was removed in September 2026.

There is no server-side code anywhere — no database, no serverless functions, no accounts, no cloud sync. All game logic runs locally; `localStorage` is the only persistence layer. The one third-party script is the Plausible analytics snippet added in `nuxt.config.ts`, which sends cookieless page-view pings to `plausible.io`. The realistic attack surface:

- **Client-side code** — Vue/Nuxt SPA; all dynamic values render through Vue's auto-escaping (no `v-html` / `innerHTML` / `eval` in `app/`; the only inline script is the static Plausible bootstrap string in `nuxt.config.ts`)
- **Browser console** — the debug hand log (`app/utils/devHandLog.ts`) prints nothing unless the visitor has run `holdemLog('on')`. When on, a live hand prints public information and the hero's own cards only; every seat's hole cards are printed after the hand is decided. `holdemHands()` returns finished hands, all cards included, whether or not the log is on. See [Debug Hand Log](#debug-hand-log-browser-console)
- **localStorage** — the user's own poker hands (fake money)
- **Netlify** — static hosting with security headers
- **GitHub Actions** — the CI workflow (`.github/workflows/ci.yml`): `yarn test` (unit suites + both probe gates) on pull requests and pushes to `main`, with read-only token permissions and SHA-pinned actions

### Audit Log

#### Round 21 — Coach, numbers and chart agree; all-ins turned up (January 2027) — current

Scope: an analysis of the math, the fun and the interface, and the fixes for what it found.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **The numbers panel contradicted the coach before the flop.** It priced a call against random hands: "Fold" on 93 to 96% of the hands the coach opens from the first three seats, "Odds justify a call" on 99% of the hands it folds to a 3-bet. | **Fixed** — a raise is priced against the hands that raise, first in there is no verdict, and when price and advice differ the panel says price alone does not settle it (`callOdds`). Checked on all 169 hands in five spots. |
| 2 | Medium | **The coach ignored the app's own opening chart**: 52% from the cutoff against the chart's 30%. | **Fixed** — it opens by the chart. Against the old coach on fresh seeds: +1.0 ± 4.9 bb/100 at 2 players, −1.0 ± 5.8 at 4, −3.5 ± 3.1 at 5 (40 seeds; an earlier 18 read −14.0 ± 6.1), 0.0 ± 6.6 at 6. |
| 3 | Medium | **The chart was wrong in two places.** 42% for the heads-up button cost 30 ± 8 bb/100; the re-raise rows were wider than pays here. | **Fixed** — 85% heads-up; 3-bet and call-a-3-bet 4.5%, 4-bet 2%, 5-bet 1%, as the coach plays. |
| 4 | Medium | **An all-in had no reveal**: hands stayed face down while the board ran out. | **Fixed** — hands turn up once the last call is in, with each one's chance of the pot, and the cards come slower. |
| 5 | Low | **After the hero shoved, the page said "Hero is thinking"** and the coach advised CHECK. | **Fixed.** |
| 6 | Low | **Leaving mid-hand gave up the chips in the pot without a word.** | **Fixed** — it asks first and names the amounts. |
| 7 | Low | **Cents were lost or cut short** ("$1" for $1.25, "+$1.5"), the result card ignored the BB switch, and a bet was labelled a raise. | **Fixed.** |
| 8 | Low | **The action buttons were off screen in short windows.** | **Fixed** — the page fits from 632 px tall, has a one-row layout for short phones, and elsewhere the buttons stay at the bottom of the window. |
| 9 | Low | **The career odds in Round 19's follow-up could not be reproduced**: it says a solid hero reaches Nosebleed in 42% of careers; a second model with the same win rates gives 0 to 8%. | **Fixed** — it is about 8%. `yarn probe:career-odds` is now in the repository and the figures there are its own. |

New suites: `round21-agreement` (23), `career-odds` (7) and `table-motion` (6). Suite: 83 → 86 files, 1,873 → 1,909 tests.

<details>
<summary><strong>Round 20 — Phone table, coach accuracy, two bot leaks (December 2026)</strong></summary>

Scope: the open items from Rounds 15 and 16.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **On a phone the table was cramped** (Round 16, finding 10): the hero's cards covered the board and the board covered two names. | **Fixed** — below 640 px the table stands upright. No two seats, and no seat and the board, overlap at 2 to 8 players on a 360 px screen. On 390 × 844 the action buttons fit on the first screen; on shorter phones they need a short scroll. |
| 2 | Medium | **Bots folded too often to a flop shove** (Round 16, finding 3). Shoving every flop sound play checks made +3.8 to +8.2 bb/100 over sound play at three 30bb tables. | **Fixed** — top pair calls a bet for all the chips at about twice the old rate at 4 to 5 times the pot, blended in by the share of the stack at risk. |
| 3 | Low | **The coach's all-in arithmetic flattered suited connectors** (Round 16, finding 8). | **Fixed** — a generated table (`equityTable.ts`, 12,000 runouts per pair of hands) replaces the shortcut in the coach. Jack-ten suited against a top-20% range reads about 40%, not 53%. |
| 4 | Low | **The coach misjudged hands when the board was paired, and named some wrongly** (Round 15, finding 17). | **Fixed** — queens on K-K-9-9-2 are a pair worth calling with. The kicker named is the hero's own; third pair, an underpair and a double gutshot are called that. |
| 5 | Low | **The big blind over-folds small raises multiway** (Round 15, finding 8). | **Mostly not a leak.** Calling with the hands it folds, per hand: with one caller, +0.34bb in the top 30% and −0.13 to −0.75bb below that; with two or more callers, −0.13 to −0.96bb. It now calls the top 30% against one caller and nothing else changed. |
| 6 | Low | **Money was written unevenly** ("$0.25/$0.5", no thousands separators) and the career ladder wrapped on a phone. | **Fixed** on the career, setup, table, replay, review and analysis pages. |

| Shove any flop sound play checks | Before | Now | Shove only top pair or better, now |
|---|---|---|---|
| 8 players, bots 30bb, hero 300bb | +3.8 ± 2.1 | **−4.7 ± 1.9** | +0.3 ± 1.4 |
| 8 players, 30bb | +2.2 ± 1.7 | **−7.2 ± 2.1** | −4.9 ± 2.1 |
| 6 players, 30bb | +4.6 ± 1.4 | **−8.4 ± 2.2** | −2.3 ± 2.0 |
| 6 players, bots 30bb, hero 100bb | +8.2 ± 1.5 | **−8.7 ± 1.8** | −3.4 ± 1.6 |

bb/100 over sound play, 32 seeds × 10,000 hands; "before" and "now" are different seeds.

The coach, old against new on the same seeds (27 × 20,000 hands): −0.4 ± 2.1 at 6 players and −1.8 ± 2.0 at 8 with 100bb, which is no measurable change; +0.9 ± 0.7 at 30bb, +0.2 ± 0.6 at 18bb, +1.6 ± 0.3 at 10bb.

Checked: every exploit line still loses at 100bb and 25bb, and the career still gets harder: a solid hero goes from +15.4 ± 3.9 at Micro to −9.9 ± 2.8 at Nosebleed, the coach from +36.0 ± 6.2 to +11.5 ± 6.6.

New suite: `round20-accuracy` (33). Suite: 80 → 81 files, 1,822 → 1,855 tests.

</details>

<details>
<summary><strong>Round 19 — The career ladder (December 2026)</strong></summary>

Scope: Round 16's ninth finding, that the career stops getting harder after the second stake.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **Every stake played about the same for a good player.** A hero who follows the coach made +21 to +36 bb/100 at all six, with no slope. Re-seating the rosters by measured strength and giving the top seats fewer slips and less tilt were both tried: they moved a solid hero's results a little and the coach's hardly at all. | **Fixed** — from Medium up, a bot makes the coach's play for a share of its decisions (`career.studied`: 8%, 15%, 22%, 30%) and its own for the rest (`app/utils/studiedPlay.ts`). It uses its own two cards, the visible board and the betting, nothing else. Practice tables are unchanged. |

| bb/100, six-handed | Micro | Low | Medium | High | Big | Nosebleed |
|---|---|---|---|---|---|---|
| Solid hero, before | +13.6 | +6.2 | +10.3 | +5.2 | +3.5 | +1.8 |
| Solid hero, now | +13.6 | +6.2 | +0.8 | −2.2 | −6.6 | **−10.4** |
| Coach, before | +30.3 | +35.6 | +35.5 | +21.2 | +25.9 | +28.9 |
| Coach, now | +32.1 | +29.7 | +24.1 | +19.8 | +13.9 | **+12.1** |

48 seeds × 5,000 hands for the solid hero (standard errors 2.7 to 3.8), 24 and 28 seeds for the coach (3.1 to 5.2). `yarn probe:career` reproduces them. At a Nosebleed table none of fourteen scripted lines (the nine exploit lines, small bets, river and flop shoves, limping) makes money.

Checked: with the share at zero every decision and every random draw is the same as before; a studied bot never sees a card its street does not show; its plays are legal in the table's own chips at every stake. The Career page says why the higher stakes are harder.

Follow-up (December 2026): promotion now takes 5 buy-ins of the next stake instead of 10. What that does to a career, re-measured in January 2027 (10,000 careers a row, sessions of 100 hands, up to 30,000 hands each; the range is where 90% of the answers fall given the uncertainty in the win rates):

| | Reaches Nosebleed | Median hands to get there | Goes broke |
|---|---|---|---|
| Solid hero, 5 buy-ins | 8% (2 to 16%) | about 20,000 | 83% |
| Solid hero, 10 buy-ins | 0.4% (0 to 2%) | about 28,000 | 64% |
| Coach, 5 buy-ins | 57% (42 to 72%) | about 16,000 | 36% |
| Coach, 10 buy-ins | 25% (10 to 42%) | about 26,000 | 30% |

Those careers start with $150. The start was the harsh part: 37% of solid heroes were broke within 1,000 hands. A career now starts with $250 (five Micro buy-ins):

| Starting with | Solid: reaches Nosebleed | Solid: broke within 1,000 hands | Solid: goes broke | Coach: reaches Nosebleed | Coach: broke within 1,000 hands | Coach: goes broke |
|---|---|---|---|---|---|---|
| $150 | 8% | 37% | 83% | 57% | 23% | 36% |
| **$250 (now)** | **12%** | **15%** | **76%** | **71%** | **6%** | **21%** |
| $350 | 14% | 6% | 73% | 78% | 1% | 14% |
| $500 | 17% | 3% | 69% | 81% | 1% | 12% |

These replace figures of 42% for the solid hero, and 13,000 hands and 17% broke for the coach, whose model was not kept and could not be reproduced. To repeat them: `HANDS_OUT=dir yarn probe:career solid 10000 32`, then `yarn probe:career-odds dir solid` (the coach used 2,500 hands and 32 seeds). It plays by `careerRules.ts` and draws each hand from hands the probe played at that stake; a stack deeper or shorter than 100 big blinds plays the same hands.

New suite: `studied-play` (7). Suite: 79 → 80 files, 1,811 → 1,818 tests.

</details>

<details>
<summary><strong>Round 18 — River defence (December 2026)</strong></summary>

Scope: Round 16's second finding, that the bots fold too often to river bets with 40bb stacks.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **The bots folded too much of their range to a river bet.** Heads-up against three quarters of the pot they continued with 48 to 52% of hands where about 57% is needed. The shortfall is the same at 100bb; it only showed more clearly at 40bb, where results are less noisy. | **Fixed.** Over what sound play earns, six- and eight-handed at 40bb (96 seeds × 10,000 hands at each table): a third of the pot +5.2 → +2.6, three quarters +6.5 → +2.5, one and a half times +6.4 → +0.8, all-in +3.2 → +0.9 (standard errors 0.8 to 1.0). |
| 2 | Low | **Every pair below top pair called at one flat rate**, so second pair folded to a river bet as often as ace-high. | **Fixed** — the better the pair, the more it calls. This is where the extra defence comes from. |

Checked: the opposite line, betting every two pair or better for 1.2 times the pot, earns the same as before (+1.4 ± 0.8, now +1.4 ± 0.9), so the bots did not become payers. Every exploit line still loses at both depths, no shove cell reopened, and the coach makes +37.7 ± 2.4 (+33.8 ± 2.8 before, 24 seeds).

Suite: 79 files, 1,811 tests.

</details>

<details>
<summary><strong>Round 17 — River bluffs (December 2026)</strong></summary>

Scope: Round 16's first finding. The bots' big river bets were 4 to 6% bluffs (10 to 13% for a first bet in position), where a bet of half the pot to the full pot needs roughly 25 to 33%. So folding every pair to them was free money, and a river bet from a bot was never a hard decision.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **The bots hardly ever bluffed the river.** Folding one pair or less to a river bet earned +11.5, +10.7, +9.3 and +9.9 bb/100 at 2, 3, 6 and 8 players. | **Reduced by more than half**, to +5.2, +4.8, +4.7 and +3.1 (standard errors 0.9 to 1.6; 96 seeds × 10,000 hands for each figure, old and new code on the same seeds). A third barrel with nothing now fires several times as often, as does a first river bet; about a quarter to a third of most big river bets are bluffs. |
| 2 | — | **Is it too much now?** The opposite line, calling those bets with any pair sound play would fold, used to lose 4 to 5 bb/100 and now reads between −8.7 ± 3.1 and +1.4 ± 2.1. Bluffing more would start to pay the caller. | **Checked** — cells `call-river-pair` in `yarn probe:leaks`. |
| 3 | Low | **Two bots keep their leak.** Tight Tony "won't bluff rivers" and Calling Carl "rarely raises": both still bluff about a quarter as often as the formula gives the others. | **By design**, and tested. |
| 4 | Low | **The style gate judged the maniac on four seeds**, where its figure has a standard error as wide as the bound. | **Fixed** — sixteen seeds for that style, the same bound. Over 32 fresh seeds the bots' style read pays the hero −0.2 ± 1.1 bb/100 (+1.0 ± 1.0 before). |

What is left of finding 1 stays open at a lower severity. More bluffing is not the cure, since calling wider is already near break-even.

Side effects, measured: every exploit line still loses at both depths (3 seeds × 20,000 hands), every shove cell still loses except heads-up push/fold, which is level (+1.8 ± 2.1 and +2.2 ± 2.4), and the coach makes +33.8 ± 2.8 against these bots (+37.4 ± 2.0 before, 24 seeds). `river-75` at 40bb reads +2.6 ± 2.6 eight-handed and +8.3 ± 2.1 six-handed: Round 16's second finding was still open here (fixed in Round 18).

Suite: 79 files, 1,810 tests.

</details>

<details>
<summary><strong>Round 16 — Red/blue: the maths, the river, and the tables no gate plays (December 2026)</strong></summary>

Scope: an assessment of the whole app (the maths, the table, the bots, whether it is fun), then an attack on it. Red played 24 hero lines at six table shapes (144 cells) and re-ran the best results on 32 seeds the first pass had not used, because the best of 144 noisy cells always look like leaks. It also checked the equity figures against a separate calculation, and fuzzed the betting engine and everything that reads untrusted text. Blue fixed the defects with one right answer. **The bot leaks are left open on purpose:** earlier rounds show that a change to river play moves several other cells, so each needs a tuning pass of its own.

**The bots**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **The bots' river bets are too honest.** A solid hero who also folds one pair or less to any river bet of about 40% of the pot or more earns +9.9 ± 0.9 bb/100 heads-up, +9.3 ± 0.9 three-handed, +9.3 ± 2.1 six-handed and +9.9 ± 3.4 eight-handed. They bluff too rarely there for a call with one pair to pay. Round 15 logged this at +5.4 ± 2.6 as a low-severity readable size; it is the clearest leak left in the game. | **Reduced** by more than half in Round 17. Cells `fold-river-pair` in `yarn probe:leaks`. |
| 2 | Medium | **With 40bb stacks they fold too often on the river.** Betting any river that sound play checks earns +8.0 ± 2.3 (a third of the pot), +8.2 ± 2.3 (half), +9.3 ± 2.4 (three quarters) and +8.4 ± 2.7 (all-in) eight-handed; +6.8 ± 2.1 for three quarters six-handed. The composite gate plays its river cells at 100bb only, where the same bets are within about two standard errors of zero. | **Fixed** in Round 18. Cells `river-75` at 40bb in `yarn probe:leaks`. |
| 3 | Medium | **A covering flop shove still pays a little**: +6.5 ± 1.5 with the hero on 300bb and the bots on 30bb. The cell existed in Round 15, but its result was not in the published table. | **Fixed** in Round 20. |
| 4 | Low | **Three more cells lean the hero's way**, all eight-handed: a one big blind bet on the river (+9.0 ± 4.2), limping every hand sound play raises (+9.0 ± 4.1), and a river shove by a hero with 300bb into 30bb bots (+8.3 ± 3.0, 16 seeds). Each is two to three standard errors from zero. | **Open** — to be watched, not yet shown. |

**The maths and the coach**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 5 | Medium | **A tie counted as half the pot however many players shared it.** A royal flush on the board against seven opponents read 50% (it is 12.5%); ace-three on Q-Q-Q-9-9 against three read 40% (it is 20%). Heads-up was right, and ordinary multiway hands were off by less than a point. | **Fixed** — a shared pot counts as 1/k. The coach's results do not move: −0.3 ± 0.8 bb/100 over 24 seeds on identical cards. |
| 6 | Low | **"Dom Twan loose and aggressive, so this bet is trusted less"**: three of the seven opponent labels need an "is". | **Fixed.** |
| 7 | Low | **The probe tables in this README were out of date.** The exploit table dated from Round 9 (`donk-33` read −81.6; it is −149.2), and Round 15's leak figures were taken before its last three changes. | **Fixed** — exploit, composite and leak tables re-measured. Every exploit line still loses on every seed, at both depths. |
| 8 | Low | **The shortcut that prices all-in calls flatters suited connectors.** `equityVsRangeWidth` places a hand by rank alone. Over 105 hand-and-range pairs it is off by 6.1 points on average and 3.8 too high; jack-ten suited against a top-20% range is given 53% and has 39%. The coach's margin over the price is 3 points. | **Fixed** in Round 20 for the coach. The bots still use the shortcut. |

**The table and the career**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 9 | Medium | **The career ladder stops getting harder after the second stake.** A solid hero makes +18.9 ± 4.2 bb/100 at Micro, then +4.8 ± 3.9, +3.0 ± 4.6, +4.0 ± 4.1, +7.8 ± 3.4 and +8.4 ± 6.7 going up. The bots at $25/$50 are no tougher than the bots at $0.50/$1 as far as 12 seeds can tell. | **Fixed** in Round 19. |
| 10 | Low | **On a phone the table is cramped**: at 390 pixels wide the hero's cards cover the bottom of the board, and the board covers two opponents' names. | **Fixed** in Round 20. |
| 11 | Low | **Fold is offered, and the F key folds, when checking is free.** | **Fixed** in December 2026: the first press asks and a second folds; the queued fold is now "Check / fold". |

**Security**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 12 | Medium | **Four new moderate advisories** in the build and test toolchain, all `semver` (a slow regular expression). None of it ships to the browser. `yarn audit --groups dependencies,devDependencies` hid them: with a comma-separated list it audits 0 packages and reports 0 vulnerabilities. Run plain `yarn audit` and check the package count. | **Fixed** — `semver` 6.3.2 and 7.8.6; 0 advisories across 837 packages. |
| 13 | Low | **This README claimed a stronger HTTPS header than the site sends.** It said `includeSubDomains; preload`; the live site sends `max-age=31536000` alone. | **Corrected** here and in `netlify.toml`. Turning the two on affects every subdomain, so that is the owner's decision. |

Checked and sound: the evaluator (40,000 matchups against the independent one, no mismatch); the betting engine, side pots and split pots (40,000 random hands with uneven stacks at every stake: no chip created or lost, no stack below zero); 148,870 bot decisions with no illegal action and no amount off the table's chip size; the readers of saved careers, hero models and sessions (40,000 malformed values, no throw); the PokerStars parser (six hostile pastes of up to 300,000 characters, none slower than a fifth of a second); no `v-html`, `eval` or `new Function`, and no quick-start hook or source map in the production build; the live security headers other than the one above; Vite 8.4.2, not affected by GHSA-p4f5-76q4-ffq7; no WCAG AA violation that axe can detect on the setup, table and career pages. One suspicion did not hold: the coach calling with an open-ended straight draw on a three-diamond board is right, since the hand has about 34% against hands that would bet and needed 31%.

Not covered: every probe leaves out the live table's session-long adaptation to the hero and its table flow, so the bots you play are not exactly the bots measured here.

New suite: `round16-audit` (3), and six new cells in `scripts/leak-probe.ts`. Suite: 78 → 79 files, 1,806 → 1,809 tests.

</details>

<details>
<summary><strong>Round 15 — Three reviewers: the engine, every bot, the coach (December 2026)</strong></summary>

Scope: the four items Round 14 left open, then a review of the whole app by three reviewers working apart: the engine and the pages, every bot persona, and the coach on every street. The brief was a serious app with no leaks. Each reviewer wrote its own harness and played its findings; nothing below is from reading alone unless it says so.

The headline is that the bots were beaten by shoving any two cards, and the gates never saw it because every probe sat at one table: eight players, equal stacks of 100, 25 or 20 big blinds. Away from that table the line won 50 to 190 bb/100.

**The bots**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Critical | **A bot sized up a bet at face value, not at what it could call.** A 100 big blind shove into a 15 big blind stack was "a 100bb jam" and was called by 1% of hands, where the same 15 big blinds from a 15 big blind stack was called by 9%. A hero who covered the table shoved every hand for +66 to +189 bb/100; after the flop, second pair with 10bb behind called a 10bb shove 83% of the time and a covering one 5%. | **Fixed** — the bet a bot faces is capped at its stack before anything is decided, and the uncallable part leaves the pot it reads. The same cells now lose 276 to 1,039 bb/100. |
| 2 | Critical | **Calling a shove was a fixed share of hands**, whatever the price, the number of players, or how often the shover shoved. Shoving any two made +54 to +91 heads-up at 13 to 100bb, +61 to +90 three-handed, +52 to +58 six-handed at 30bb (the career table size), and +23 eight-handed at 30bb, between the gated depths. A big blind with 2bb behind, getting 2 to 1, folded seven hands in eight. | **Fixed** — the bots count how often the hero shoves, first in and over a raise (`heroStyle.ts`, a 25-chance half-life), and call at the price of a range that wide; a hero who shoves one hand in forty is called exactly as before. Under 12 big blinds a call is priced with no read needed. Players still to act and players already in tighten it. Every shove cell at 13 big blinds and up now loses, by 16 to 615 bb/100, on seeds the fix was not tuned on; the push/fold cells under 12 are between +0.3 ± 3.1 and −17.5. |
| 3 | High | **A bet of one big blind folded out every unpaired hand**, and a pair a quarter of the time: +18.7 and +18.9 bb/100 for betting 1bb wherever sound play checks. | **Fixed** — no fold at a price the hand beats: under 6% of the pot nothing folds, and up to a quarter-pot bet a hand calls when its class wins often enough. −2.3 ± 4.4 over 16 seeds eight-handed. Six-handed reads +8.1 ± 5.4: not separable from zero, logged as a residual. |
| 4 | Medium | **Made hands folded to an all-in raise of a few chips more** (2 into 62 folded bottom pair 24 to 51% of the time). | **Fixed** by the same floor. |
| 5 | Medium | **The river checking range was capped at one pair**: every two pair or better bet, so a shove into a check won the pot. +12 and +14 for the reviewer; +30.6 ± 3.0 in the new probe. | **Fixed** — out of position a monster is checked 30% of the time, and a hand that checked defends 1.5 times as much. −5.5 ± 5.1 over 16 seeds. The composite river cells came down with it: `river-33` +9.1 → −3.2, `river-100` +12.7 → 0.0, `river-value-150` +9.2 → −3.9, `turn-river-33` +11.0 → −1.6. |
| 6 | Medium | **Bluffs into a dry side pot.** With a player all-in and nothing to win from the others, a bot bluffed at the usual rate, folding out the hands that beat the all-in player. A 5bb hero among deep stacks made +36 eight-handed and +53 six-handed shoving every hand. | **Fixed** — the bots are told who is all-in and how much of the pot is still contested; with under a fifth of it live, a bet needs a pair. Those cells: −50 and −29. |
| 7 | Low | **A slip (the personas' deliberate mistakes) could fold aces or kings before the flop** to a shove, in 3 to 9% of such spots. | **Fixed.** |
| 8 | Low | **The big blind over-folds small raises multiway** (59 to 79% against a min-raise with two callers). No line the reviewer tried made money from it eight-handed. | **Mostly correct play**, measured in Round 20; the part that was a mistake is fixed there. |
| 9 | Low | **The thin river value bet is always 30 to 42% of the pot and always top pair or an overpair**: a readable size. Folding one pair to river bets of half pot or more made +5.4 ± 2.6. Dom Twan, a top-tier career opponent, loses to a solid hero on both seed sets. | **Open.** |

**The coach**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 10 | Critical | **A short stack called a covering shove with any two cards.** The price counted chips the hero could not win: seven-deuce with $60 against a $200 shove was "needs 22%" when the panel beside it said 47.9%. A 5bb coach hero among 11bb stacks lost 36 bb/100. | **Fixed** — one price everywhere (`callPrice`). That hero now makes +2.5 ± 1.4. |
| 11 | Critical | **The coach folded aces before the flop.** It counted raises as opponents and took two-thirds of the equity for each: an open, a 3-bet and a 4-bet shove between two players was "three opponents", and aces read 29%. Its own advice ("raise again for value") led into the fold. | **Fixed** — players are counted, not raises; kings and aces are never folded before the flop. |
| 12 | High | **Open-limping from every seat** ("call or fold depending on action"). Raising the same hands made +6.8 ± 2.5 and +8.9 ± 2.7 bb/100. | **Fixed** — first in is a raise or a fold. |
| 13 | High | **The big blind folded pairs and suited kings to a min-raise** at 3.5 to 1, and with 12 to 25 big blinds folded everything it did not shove. | **Fixed** — the big blind closes the action, so it defends by the price. |
| 14 | High | **One pair called any overbet**: king-three on K-9-4 called $194 into $12 as a "very strong hand (76% equity)". **A draw raised all-in on the turn** on two-card arithmetic, and raised bets bigger than the pot. | **Fixed** — past 1.5 times the pot it takes two pair or better; a draw on the turn, or against a big bet, is played by its price. |
| 15 | Medium | **Strong hands folded to a few chips more** (queens folded $4 into $96); **top pair and overpairs were checked** ("check and see the next card" with aces on 9-8-7); **a min 3-bet was folded to** with nines and ace-queen; a 5bb open was read as a short stack's shove; a $200 shove was a fold with $200 and an all-in re-raise with $202; an ace-high on a paired board was "one pair, bet it for value" against a calling station. | **Fixed**, each with a test on the reviewer's own spot. |
| 16 | Low | **Grading**: a shove where the coach bet $8 graded "close: right idea, big size". **Text**: "check to see a free card" on the river; "400 runouts" where 1,000 are run. | **Fixed.** |
| 17 | Low | **Hands that play only the board's pairs are classed as air** (queens on K-K-9-9-2 fold to half pot). Labels: "Top Pair, 9-kicker" names a board card; "Middle Pair" for third pair; a double gutshot is "open-ended"; one line of the numbers panel is in dollars when the table is in big blinds. | **Fixed** in Round 20. |

**The engine and the pages**

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 18 | Critical | **A career session could inherit the previous table's stacks.** Only the table page is kept alive, and a new session found the old seats: a bankroll from nothing, or a $0 stack with the buy-in debited. | **Fixed** — ending a session clears the table, and starting one clears the seats first. Checked in the browser: a session lost, then two more started; every seat $50 each time, bankroll $150 → $100 → $99.50 (one blind posted). |
| 19 | High | **Split pots were floored to the dollar** at $0.25/$0.50 and $0.50/$1: a $1 pot paid $1 and $0. | **Fixed** — pots split in the table's smallest chip, the odd chips one each clockwise from the button. |
| 20 | Medium | **Bots rounded every bet to the dollar**, so at $0.25/$0.50 every open was a min-raise. The hero's pot-fraction buttons did the same. | **Fixed** — a bot decides in chips (quarters or halves) and the amount is turned back into dollars. |
| 21 | Medium | **The stats page's Practice link opened the wrong hand** after a hand had been deleted. | **Fixed.** |
| 22 | Low | Several short all-ins that added up to a full raise reopened the betting to everyone, including a player who had already matched one of them; the header showed the next hand's number at showdown; a timeout could deal a busted hero in, or fold an all-in one; "New Session" at a career table zeroed the hands the career settles on; retiring with a career table open stranded it; bot names skipped the cleaning the hero's name gets. | **Fixed.** |
| 23 | Medium | **`/replay` (practise a hand again) seats the table from the session's defaults**, not the hand's own blinds, button and stacks. | **Open.** |
| 24 | Low | A folded player's chips beyond what anyone matched stay in the pot (a fold when a check was free); two tabs overwrite each other's session stats. | **Accepted.** |

**The four items Round 14 left open**

- *The coach does not know the hero's image.* Built and measured: letting the image change the play lost 3.7 ± 3.0 bb/100 eight-handed. Only one of the four rules fires for a hero who follows the coach (3-bet lighter, because rare 3-bets get credit), and alone it lost 2.6 ± 1.1. The coach now **says** what the image does to the play it advises ("you raise a lot from late position, so expect this one to be called or re-raised more often") and does not change the play.
- *Between 10 and 20 big blinds the coach trails the bots' own logic.* Closed: see the table.
- *Every probe plays eight-handed at equal stacks.* `TABLE=n` and `HERO_BB=n` on the coach and style probes, and the new [leak probe](#leak-probe-round-15), which is where findings 1 to 6 are now gated.
- *A mid-band hero gets a badge on one hand in six.* One in ten: the badge reads the 3-bet rate as if twelve more chances had gone the normal way. The bots' own read does not: with it they paid the tight styles again.

The coach, bb/100, with the solid baseline (the bots' own solid logic in the hero's seat) beside it. The 100bb rows are 8 seeds x 10,000 hands, the depth rows 12 x 8,000; the baseline fell because the bots got harder to beat.

| Table | Coach before | Coach now | Solid baseline now |
|---|---|---|---|
| 8 players, 100bb | +24.3 ± 7.7 | +43.6 ± 6.0 | +4.2 |
| 6 players, 100bb | +21.9 | +28.3 ± 7.3 | +3.7 |
| 3 players, 100bb | +7.2 | +24.7 ± 5.3 | +2.3 |
| Heads-up, 100bb | +1.4 | +27.4 ± 4.4 | +4.1 |
| 8 players, 40bb | +14.8 ± 3.4 | +27.1 ± 3.3 | +11.4 |
| 8 players, 30bb | +7.9 ± 1.5 | +22.2 ± 1.8 | +10.5 |
| 8 players, 20bb | +6.2 ± 1.3 | +7.3 ± 2.4 | +8.2 |
| 8 players, 14bb | +2.5 ± 1.2 | +6.7 ± 1.9 | +5.6 |
| 8 players, 10bb | −0.2 ± 1.2 | +1.2 ± 1.0 | +3.3 |
| 8 players, 8bb | +1.9 ± 1.1 | +1.8 ± 1.2 | +1.2 |
| 8 players, 6bb | +1.7 ± 0.7 | −0.7 ± 1.0 | +2.6 |
| 5bb hero among 11bb stacks | −36.1 | +2.5 ± 1.4 | +1.4 |
| 8bb hero among 100bb stacks | +14.9 | +14.1 ± 1.0 | +9.8 |

Checked and sound, by the reviewers: the evaluator (60,000 matchups against an independent one), the betting engine and side pots (25,051 random hands, chips conserved), the shuffle, export to parser to review (about 34,000 hands), what a bot may see, the dev hooks' absence from the build; min-3-betting, 4-bet shoving, check-raising every c-bet, floating, three barrels with air and click-backs all lose to the bots; 2,156,271 preflop spots put to the coach returned no illegal action or size.

New suites: `round15-leaks` (69) and `leak-probe` (8). Suite: 76 → 78 files, 1,729 → 1,806 tests.

</details>

<details>
<summary><strong>Round 14 — Adversarial audit: the bots and the coach against heroes who play differently (December 2026)</strong></summary>

Scope: the three items Round 13 left open, then one question put to a second reviewer: does everything still fit together when the hero plays tight, loose, passive, short-stacked, stealing, limping, or switching gears? It read the code, wrote its own hero lines and ran them. The bots held up at an eight-handed, 100 big blind table. The coach did not hold up with a short stack, and the "Your image" text could say the opposite of what the bots were doing.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **The coach had no short-stack game.** Under 12 big blinds it open-limped sevens under the gun, raised aces to $5 with $6, called a raise for a third of its stack "to see a flop", and folded pocket nines to a shove that needed 33%. A coach hero lost 9 to 12 bb/100 at 6 to 10 big blinds, where the bots' own logic breaks even. | **Fixed** — under 12 big blinds it is all-in or fold, by seat and stack; from 12 to 25 a hand is raised or folded first in and a raise is answered all-in or not at all. See the table below. |
| 2 | Medium | **Calling a shove was decided on hand rank with a cliff at 45%**, never on price: 8♠7♠ called an 11 big blind shove and folded to 13; ace-queen folded to 15; seven-deuce folded for $1 more into $6. | **Fixed** — a call for all the chips, or of an all-in nobody can re-raise, compares the price with an estimate of the hand against the range that shoves that much, two-thirds of it for each further player in. Continuous in price, stack and hand: tested for no step. |
| 3 | Medium | **Proof of light betting could weaken the read.** A hero tight before the flop who bets any two after it was read "light" at full strength until the twelfth hand shown, then at 0.4: the showdown read was vetoed by "plays few hands", and a vetoed read still carried its 60% of the weight as a zero. A hero who almost never bets but whose shown bets were all bluffs was told "your bets have meant a hand". | **Fixed** — a hero tight on both horizons has not changed gear, so the shown hands stand; when the shown hands are out of date the frequency read may say "bets a lot" but never "honest" against shown bluffs. |
| 4 | Medium | **"Your image" described each read alone; the bots act on blends** (a bet: the bet read plus half of hands played; a 3-bet: 60% the 3-bet read, 40% hands played). A tight hero with light shown bets read "they are called more" while the bots called less. The steal line showed three-handed, where no steal read is used; a tight hero who steals every button was labelled "Tight". | **Fixed** — each line gives the net effect and says when one part is outweighed ("…but you play so few hands that they are not called any more"); the steal line needs four players; the label is "Tight, steals a lot". Tested over every combination of the three reads. |
| 5 | Medium | **The bands used the table size the session began with, the steal seats the live one.** A career table that had shrunk from six to three read ordinary three-handed play as "Loose" at nearly full strength. | **Fixed** — both go by the players still seated. |
| 6 | Low | **The coach advised limping the button with more hands than it raised there**, and graded the raise as a miss. | **Fixed** — folded to on the button, a playable hand is raised. The coach hero went from +26.4 to +31.3 bb/100 (8 seeds x 30,000). |
| 7 | Low | **A hero who had never bet was told "Your bets have meant a hand"**; the price sentence could read "needs 33%; you have 33%. Fold."; a free rebuy reset the bots' table reads but not their read of the hero. | **Fixed** — "You rarely bet or raise after the flop: when you do, it is called less"; one decimal when whole numbers would read the same; the rebuy resets both. |
| 8 | Low | **Left open by Round 13: 125 build-time `yarn audit` advisories, and one contrast failure.** | **Fixed** — patched versions pinned and the test tools upgraded: `yarn audit` reports none. The contrast failure was real on a light-mode device: the app left light or dark to the device while every page is drawn for a dark background, so the green buttons got white text (2.2:1). The app is now dark only and the two toggles are gone; all pages, and the review page with a hand open, pass `axecap` at AA with no violations. |
| 9 | Medium | **The coach does not know the hero's image.** It 3-bets 4.4% of hands, which the bots read as "Rare 3-bets" on a quarter to a half of hands, and it advises "raise to steal the blinds" unchanged when the badge says "Steals a lot". | **Open** — measured cost of the read to the coach hero: −1.3 ± 1.3 and −1.7 ± 1.8 bb/100 on two seed sets, of +31. Teaching the coach its own image is a feature, not a patch. |
| 10 | Low | **A hero in the middle of every band still gets a badge on 14% to 18% of hands**, mostly the 3-bet read: the short horizon holds about 17 chances. | **Accepted** — a read that weak moves a bot's range by a point or two, and a longer sample would slow the reads that matter. |
| 11 | Info | **Every probe plays eight-handed with equal stacks.** Six-handed career tables, short-handed play and a short hero among deep stacks are not measured. | **Open** — the coach probe now takes a stack depth; a table-size option is the next step. |

The coach by stack depth, bb/100, 12 seeds x 8,000 hands, every stack reset to that depth each hand (the 6 and 8 big blind "before" figures are 4 seeds):

| Stack | Before | Now | Solid baseline |
|---|---|---|---|
| 6 bb | −10.5 | +1.7 ± 0.7 | +2.3 |
| 8 bb | −11.7 | +1.9 ± 1.1 | +2.0 |
| 10 bb | −9.0 ± 0.7 | −0.2 ± 1.2 | +2.8 |
| 14 bb | −0.1 ± 1.2 | +2.5 ± 1.2 | +6.6 |
| 20 bb | +2.3 ± 1.1 | +6.2 ± 1.3 | +7.9 |
| 30 bb | +7.0 ± 1.5 | +7.9 ± 1.5 | +8.1 |

It no longer loses at any depth; between 10 and 20 big blinds it still makes less than the bots' own logic.

Re-measured after the changes, 16 seeds x 20,000 hands on the original seeds and on 16 fresh ones: no playing style is paid by the style read on both (the largest, the 300/300 gear-shifter, reads +6.7 ± 2.1 and +0.5 ± 3.3; the maniac −4.9 ± 3.0 and +9.0 ± 4.5, losing 39 to 45 either way). The steal-fold hero is −1.0 ± 0.2 and −0.9 ± 0.2. `yarn probe`: every degenerate strategy loses or is within noise.

Checked and sound, by the second reviewer: limping the button is a steal declined, not a steal; a hero tight on one horizon and loose on the other gets no read while they disagree; the steal counters age per chance; an all-in call is never taken for the hero's bet; the read does not reach pots between bots; a timeout fold counts; with the nemesis on every lean is scaled by familiarity.

New suite: `coach-short-stack` (21). Extended: `hero-style` (43 → 56), `hero-style-wiring` (13 → 14), `round10-audit` (26 → 27). Suite: 75 → 76 files, 1,693 → 1,729 tests.

</details>

<details>
<summary><strong>Round 13 — Adversarial review: the open items, the hand review and the toolchain (December 2026)</strong></summary>

Scope: the three items Round 12 left open or unanswered, the new hand-review page, and the Nuxt and Node upgrade. The work was then given to a second reviewer with one brief: find leaks, incorrect plays, wrong numbers shown to the player, and inconsistencies. It read every changed code path and ran its own scratch hands. Its sixteen findings are below with what was done; nothing is carried over.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **The blind-stealer was paid by the style read** (Round 12, finding 4, accepted there): it raises every cutoff and button and nothing else, so it plays few hands, read "tight", and got +1.6 bb/100 in extra folds. | **Fixed** — the read counts how often the hero raises when folded to in those seats (22% to 49% for every normal style, 100% here). With it the read costs the stealer 1.0 ± 0.2 bb/100 (−1.3 ± 0.1 on sixteen fresh seeds of an earlier cut). Solid, nit, tight-aggressive and coach heroes are unchanged within noise. |
| 2 | Medium | **Review: the pot shown for later streets included chips that had been returned.** Hero shoves $200, the villain calls all-in for $80: flop, turn and river each read "Pot $280"; the result line read $160. | **Fixed** — the unmatched part of a street's top bet leaves the pot before the next street. Tested heads-up and three-way; what the streets return equals what the export says was returned, for every fixture. |
| 3 | Medium | **Review: banner, saved result and review title disagreed** when the hero won the main pot and two bots tied for a bigger side pot: "YOU LOSE" with a positive net, the hand saved as won, and the review titled "Split the pot". | **Fixed** — who won is decided in one function (`showdownOutcome`): a seat paid from any pot has won, and a split belongs to the seats that share the biggest pot. The banner, the saved result, the marks on the result card, the bots' tilt and the review title all read it. |
| 4 | Medium | **Review: a bot that won the main pot could tilt as if it had lost a big one**, because only the seat paid the most counted as the winner. | **Fixed** — same rule as finding 3. |
| 5 | Medium | **A hero who won only a side pot was told "YOU LOSE"** (noted and left in Round 12). | **Fixed** — "YOU WIN", or "YOU WON A POT" when the hand still lost money overall; each seat paid shows its own amount. |
| 6 | Low | **Review: a "steal chance" counted limped pots**, so a raise over limpers was a steal and limping behind was a steal declined. | **Fixed** — a chance is a pot folded to the hero: no raise and no caller in front. The live table and the probe use the same definition. |
| 7 | Low | **Review: the steal read reached further than steal defence, and switched on at one rate.** It replaced "hands played" for the whole hand, so a stealer's 3-bets and postflop bets from the button were also paid off lighter; and a tight hero stealing at 59% kept the full tight read while one at 61% was read loose. | **Fixed** — it applies only to the answer to the hero's open, and a tight read fades in proportion between a 40% and a 60% steal rate. Tested for no step anywhere from 40% to 100%. |
| 8 | Low | **Bots under 12 big blinds ignored the style read** (their shove-or-fold branch returned first). | **Fixed** — the shoving range over the hero's raise is scaled by the same helper. No read, or another player's raise: identical decisions. |
| 9 | Low | **A timeout fold was not counted in the hero's style.** | **Fixed** — noted as a fold when it was the hero's turn. |
| 10 | Low | **Review: "all cards face up" was not true of folded bots in the replay**, and all-ins were not labelled in the breakdown. | **Fixed** — the replay text deals every seat in; an action that puts in a player's last chips reads "calls $78, all-in". A street without betting says only that. |
| 11 | Low | **Review: coach notes were saved in whatever unit the table showed** ("You raised to 3bb" in a review that is in dollars). | **Fixed** — saved in dollars; the table keeps its own unit. |
| 12 | Low | **Review, accessibility**: tabs without arrow keys or panel links, an expand button pointing at an element that did not exist while closed, a star that announced its state twice, `?n=` scrolling without moving focus, low-contrast small text, and no Review hand link on phones. | **Fixed** — all six. `axecap` at AA: no violations on the page empty; with a session loaded, one item on the primary button, which measures as white on green in the headless run and renders dark on green in the browser (the app-wide theme, as on every other page). |
| 13 | Low | **Review: a hero named "Split: …" turned every outright win into a split** on the banner and in the title. | **Fixed** — the banner reads the seats that share the pot, and the title checks the hero's name against the list. |
| 14 | Low | **Review: dead code and a stale claim** — `onActivated` on a page that is not kept alive, and `@vue/devtools-core` listed for a package the upgrade removed. | **Fixed** — both removed. |
| 15 | Low | **Review: tests that would pass with the bug present** — several checks were patterns matched against source text. | **Fixed for the logic that broke** — who-won, returned bets, all-in labels, split titles, the steal fade and coach-note units now have tests on behaviour (including 1,500 random hands for `showdownOutcome`). The page-wiring checks remain patterns, by nature. |
| 16 | Low | **`yarn audit`: two critical advisories left in `simple-git`** (Round 12, finding 9). | **Fixed** — Nuxt 4.7 no longer depends on the dev tools that carried it: 236 advisories → 125, none critical. That needed Node 22.23.4 (`.nvmrc`). The remaining 125 (60 high) were in build-time packages; **closed in Round 14** (finding 8). |

Checked and sound, by the second reviewer: the style read applies only to a bet the hero made, in both the normal and the shove-or-fold branch, in the right direction; the steal counters cannot divide by zero and age only per chance; the steal seats match every label the table produces for four to eight players; a folded hero is never marked a winner; per-hand state is cleared at the deal; `?n=` has no off-by-one and ignores anything that is not a hand number; a tampered session (wrong shapes, twelve-card boards, `__proto__` names, hostile strings) never throws and is rendered as text; no `v-html`.

New suite: `hand-review` (43). Extended: `hero-style` (29 → 43), `hero-style-effects` (35 → 39), `hero-style-wiring` (11 → 13), `round12-table` (14 → 22). Suite: 74 → 75 files, 1,622 → 1,693 tests.

</details>

<details>
<summary><strong>Round 12 — Red/blue: the bots read the hero's style, and the table after the hand (December 2026)</strong></summary>

Scope: Round 11's open finding (the bots pay off a tight hero), re-measured before anything was changed; the adaptation built to answer it, attacked with heroes written to abuse it; a red/blue pass over everything new since Round 10 (inputs, storage, the production build, dependencies, chip accounting); and the live table played as a tight hero and as a loose one.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Round 11's headline numbers were wrong** — "+30 for the coach against +4 for a solid player" came from three seeds. Eight seeds x 40,000 hands read **+23 against +14**, and the pre-fix coach **−11.7**, not −6. The gap that finding 10 called a bot leak is about 10 bb/100, and most of a solid player's +14 is the personas' built-in mistakes and tilt (+4 and +6 with each switched off). | **Fixed** — figures corrected here, in [Coach Probe](#coach-probe) and in Round 11 below. `yarn probe:coach` now runs eight seeds, and the style probe reports a standard error with every figure. |
| 2 | Medium | **The bots played every hero the same way** — a raise from a hero who plays one hand in eight got the same defence as one from a hero who plays every other hand. Nine hero styles measured: the tight ones made +11 to +14, the loose ones lost 3 to 51. | **Fixed** — the bots read the hero's style from public actions and shown hands (`utils/heroStyle.ts`) and scale their answers to the hero's raises and bets inside configured bounds. A nit loses 2 to 4 bb/100 of its edge, a solid hero nothing, the spam strategies 20 to 120 more. See [Hero Adaptation](#hero-adaptation) and [Style Probe](#style-probe). |
| 3 | Medium | **Red team: the first version of that read could be banked and abused** — a hero who played tight for 300 hands and then went maniac gained about 10 bb/100 from the stale read, and a solid hero drifted outside the normal band by chance and was read wrongly (−4.0 ± 1.1 when it should have been 0). | **Fixed** — a read needs a short window (30-hand half-life) and a long one (120) to agree. The solid hero now reads 0 (−0.1 ± 1.4); the same gear-shifter gains +2.6 ± 2.0 on sixteen seeds and −2.6 ± 1.6 on thirty-two more, and loses 16 overall. |
| 4 | Low | **Red team: one style is still paid by the read** — the hero who only steals the blinds and gives up is read tight and gets more folds: +1.6 ± 0.2 bb/100. | **Fixed in Round 13** (finding 1). Accepted here at the time: it still lost 18 bb/100. |
| 5 | Medium | **A split pot was shown as a loss** — board A-2-3-4-5, both players playing it: the result card read "YOU LOSE", "Same hand type — Tennifer Jilly wins on kicker", and "+$5" for the other player. The chips were split correctly; the page decided "split" by comparing the amounts awarded, and the odd chip made them $3 and $2. | **Fixed** — `awardPots` reports who shares each pot (`tiedIds`), both table pages use it, and the banner reads SPLIT POT, and each player's card shows their own share. |
| 6 | Low | **Blue team: chip accounting had no randomised test with the uncalled bet returned** (added in Round 11). | **Fixed** — 4,000 random hands: every chip invested is awarded or returned, no folded seat is paid, nobody is paid from a pot they are not in or more than their stake covers. No defect found. |
| 7 | Low | **The finished hand could not be studied** — folded hands stayed hidden after the hand, and the auto-deal switch was a small control in the top bar. | **Fixed** — once the hand is over every seat's cards are face up, folded ones marked; auto-deal stays off by default and has a second, larger switch beside the deal button. During the hand a folded seat still shows nothing. |
| 8 | Low | **The setup screen needed scrolling to reach its only button** on a laptop-height window. | **Fixed** — two columns from 1024 px and a start button that stays at the bottom of the window. |
| 9 | Low | **`yarn audit`: 229 advisories, 7 critical, all in build-time packages** (carried from Round 10, finding 12). | **Partly fixed** — `cross-spawn` and `shell-quote` are pinned to patched versions (`resolutions`): 216 advisories, 2 critical. Both remaining criticals were `simple-git`, which the Nuxt dev tools imported; its fixed major version (4.x) broke `nuxt prepare` and was reverted. **Closed in Round 13** (finding 16). |
| 10 | Info | **Re-verified clean** — no `v-html`, `innerHTML`, `eval` or `document.write` in `app/`; the two URL inputs (`?hand=` on the replay pages) and every stored payload are read behind guards; the production build contains none of the dev-only hooks (`quickstart`, `demo=`, `hero=`), no source maps, no `eval(` or `new Function(`; the style read uses the hero's actions and shown cards only, is not persisted, and every lean is finite and within −1..+1 for any history; the CI token is read-only and the actions are SHA-pinned; headers and CSP unchanged. | **No action** |
| 11 | Info | **Checked live** — the table played by script as a maniac was read "Light bets" within 26 hands, and as a nit "Tight" (140 hands, +$19); no console errors. The read is shown to the player as a "Your image" badge. | **No action** |

Checked and sound: 1,622 tests, the typecheck and the static build pass. The exploit battery reads the same as before with the read off (it is off by default in the probes, so the recorded numbers are byte-identical) and every strategy loses with it on at 100, 25 and 20 bb. The composite probe is unchanged. The coach makes +25.8 bb/100 with the bots reading it.

New suites: `hero-style` (29), `hero-style-effects` (35), `hero-style-wiring` (11), `style-probe` (40), `round12-table` (14). Suite: 69 → 74 files, 1,493 → 1,622 tests.

</details>

<details>
<summary><strong>Round 11 — Played, not read: the coach's advice and the table (December 2026)</strong></summary>

**Corrected in Round 12.** The win rates in findings 1 and 10 were three seeds x 30,000 hands, which is too few. Over eight seeds x 40,000 hands the coach lost **11.7 ± 2.9** bb/100 before the fix (not 6) and makes **+23** after it without the style read and **+26** with it; the solid baseline makes **+14 to +15** (not +4). Finding 10 was therefore overstated: the coach leads a solid player by about 10 bb/100, not 26. It is closed in Round 12, finding 1.

Scope: an assessment made by playing the app. A script followed the coach's advice at the live table for a few hundred hands with the console and the page text watched, and a new probe (`scripts/coach-probe.ts`) played the coach's advice for 90,000 hands against the bots. Rounds 1 to 10 measured the bots and read the coach's code; none had measured the coach.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Following the coach lost money** — about −6 bb/100 over 3 x 30,000 hands at a table where a solid player makes about +4, with "matched the coach on 114 of 114 decisions" on the card when the hero went broke. Every test passed, because no test or probe played the coach's advice. | **Fixed** — the coach now makes about +30 bb/100 on the same seeds. `yarn probe:coach` measures it and `tests/coach-probe.test.ts` gates it. |
| 2 | High | **The coach put a stack in with one pair** — Q-J on 9-A-Q: it bet, was raised, raised back, was raised again and advised all-in for $340 ("Very strong hand, 79% equity"). Equity against random hands was discounted the same for a fourth raise as for a first bet, and anything over 75% was a raise whatever the hand was. | **Fixed** — the advice is checked against what the hole cards add to the board (`handStrength`) and the raises faced on the street (`raisesFacedThisStreet`): after a raise only two pair or better raises back; top pair calls one raise and folds to a second; less folds. |
| 3 | High | **The coach called with nothing, and called big bets with small pairs** — the largest losses in the probe's breakdown. King-high with no draw "covered the price" on equity against random hands. | **Fixed** — a call with no pair needs a real draw or a small bet; a pair below top pair calls only small bets and is not bet after the flop. |
| 4 | Medium | **Before the flop the coach ignored how often the pot had been raised** — tens and ace-queen suited raised again into a 4-bet; any hand of Chen 8 or more called a 3-bet. | **Fixed** — a 3-bet pot is continued with tens or better and ace-king; a 4-bet pot with jacks or better and ace-king suited. |
| 5 | Medium | **An uncalled bet was shown as pot and as winnings** — an $854 shove into a $346 stack showed "Pot $1200" and the winner "+$1200". The chips were right (the excess was a side pot only the bettor could win); the figures were not, and the recorded pot size was inflated. | **Fixed** — the unmatched part goes back to the bettor when betting is over (at an all-in runout and at the end of the hand): a $692 pot. |
| 6 | Medium | **The table emptied and stayed empty** — bots did not rebuy, and in one run four of five were broke by hand 79, leaving a heads-up match against a bot with every chip. | **Fixed** — a busted bot buys back in for a starting stack at the next deal (`session.botRebuyEnabled`). Career mode is unchanged: a busted seat stays empty there. |
| 7 | Low | **Negative money read "$-346"** in the Result card, the Stats page, the session summary and the replay. | **Fixed** — one `signedMoney` helper: "−$346". |
| 8 | Low | **"1 opponents to get through."** in the commentary when heads-up. | **Fixed** |
| 9 | Low | **Regressions from the fitted layout (the day before)** — the opponent's read was cut off ("loose and ag…"); a bot's thinking notes reached the hero's seat; with a long read and the coach in After mode the side panel scrolled and the hand log left the screen. | **Fixed** — the read wraps; the notes stay centred on their row; the opponent card gives up height and scrolls inside itself, so the hand log stays. |
| 10 | Medium | **The bots pay off a tight, value-heavy hero** — the fixed coach makes about +30 bb/100, where the bots' own solid baseline makes about +4. Hands in which it bets top pair or better, or 3-bets, carry the profit. | **Closed in Round 12** (finding 1: the gap was overstated; finding 2: the bots now read the hero's style). |

Checked and sound: 1,493 tests and the typecheck pass; about 120 auto-played hands raised no console error and showed no `NaN` or `undefined`; the table kept one size and the page never scrolled; Stats, Career, Bots, Bot Analysis and Hand Replay load clean.

A correction to the first measurement (and see the second one at the top of this round): the first throwaway harness left out the preflop situation and read −26 bb/100. With the situation passed in as the table page passes it, the figure was −5.8. The table above uses the corrected one.

New suites: `round11-assessment` (50 tests) and `coach-probe` (3 tests). Suite: 67 → 69 files, 1,439 → 1,493 tests.

</details>

<details>
<summary><strong>Round 10 — Coach, opponent reads and the rebuilt table page (December 2026)</strong></summary>

Scope: everything added in the coach and table-page work (`coach.ts`, `opponentRead.ts`, `observedStats.ts`, `useTableCoach.ts`, the side-panel cards, the bet controls, pause, auto-deal, the $ / BB switch, the seats and the felt), plus a re-check of information hygiene, stored data, accessibility and dependencies. Red listed suspected defects from reading the code, then ran each one; only the ones that reproduced are logged. Blue fixed them and pinned each fix in `tests/round10-audit.test.ts`. Findings 3 (the engine half), 8 and 9 predate this work and were found on the way. Bot decision code was not touched, so the probe figures in Round 9 still describe the bots.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **The coach's advice changed between looks at the same spot** — the win chance is a 1,000-runout simulation and the panel re-ran it, unseeded, every time the pot changed. Over 60 runs of one flop spot the equity ranged over 6 to 9 points, and the advice flipped between RAISE and CALL in 5 of 60 looks (top pair, weak kicker, facing half the pot) and 15 of 60 (flush draw facing a pot-size bet). The After-mode review graded the hero against whichever answer was showing. | **Fixed** — the simulation is seeded from the hero's cards, the board and the number of opponents (`spotSeed`), so a spot has one equity and one piece of advice for as long as it lasts. It is still a sample; the number is good to a point or two. |
| 2 | Medium | **A key pressed in a dialog played the hand underneath** — the new opponent card links to a bot's profile, and with that dialog open `F` folded the hero's hand behind it (reproduced in a browser). Auto-deal would also deal the next hand under an open dialog and start the hero's clock. | **Fixed** — table keys do nothing while the bot profile is open, and auto-deal waits for it to close. |
| 3 | Low | **A raise was offered, and advised, when nobody could answer it** — with every opponent all-in the controls showed a raise button and the coach could say "raise to $150"; the engine took the raise and handed the extra chips straight back. With a stack no bigger than the bet, `R` sent a raise the engine logged as `goes ALL-IN $30` against a $50 bet: a call for less, recorded as a hero raise and as a bet-size tell. | **Fixed** — `heroCanRaise` is false when the betting is closed to the hero, when the hero cannot cover the call, or when no other player has chips left; the button, the `R` key and the coach all read it, and `R` calls instead. |
| 4 | Low | **Plays against "a player who calls a lot" fired in multiway pots** — betting one pair thin, dropping the semi-bluff and sizing up were decided on a single opponent's read whoever else was in the hand, and the explanation named that one player. | **Fixed** — they apply only when that player is the hero's one opponent left (`opponentsInHand`). |
| 5 | Low | **A shown hand that only played the board was read as a made hand** — 3-2 betting the river on K-K-7-4-9 was noted "Bet the river with Pair of Ks" instead of a bluff, and on K-K-7-7-9 as a value bet with two pair. | **Fixed** — a hand no better than the five board cards is "only the board": a bet with it is a bluff and a call with it is a light call. |
| 6 | Low | **A hero who took a bot's name wrote that bot's stats** — the action log identifies a player by name, so ten hands of the hero raising and a same-named bot folding gave the bot a VPIP and PFR of 100%. The name field also had no length limit, and a name beginning `---` or with a space would be parsed as a street marker or a deal line. | **Fixed** — at the start of a table the hero's name is cleaned (control characters and line breaks removed, leading punctuation stripped, 20 characters) and every seat gets a distinct name: a hero who matches a bot becomes "Name (you)", a repeated bot name is numbered (`utils/seatNames.ts`). |
| 7 | Low | **A tampered hand record broke the side panel** — the stats are rebuilt from `holdem-session-stats` in localStorage; an action that was not a string, or a board that was not one, threw inside `computeObservedStats` or `handLogView`. | **Fixed** — both skip anything that is not a log line; cards and board are checked before parsing. Names such as `__proto__` are held in a `Map` and pollute nothing. |
| 8 | Low | **Face-down cards carried their rank and suit as hidden text** — the 3D flip kept every card's face in the page, so a screen reader, or anything else that reads the DOM, read out each opponent's cards. Found when the contrast audit reported text on the card backs. | **Fixed** — a card's face is rendered only while it is face up. This is about what the page announces unprompted; clicking a card to peek is still free and ungated by design. |
| 9 | Low | **Accessibility** — the page declared no language, had no `main` landmark and the table had no heading; the contrast audit found 30 WCAG AA failures on the table page (small grey labels, avatar initials, the Before pill, tier and blind badges). | **Fixed** — `lang="en"`, a `<main>`, an `<h1>` for the table title, and the colours darkened or lightened to pass. axe-core at AA plus best practices and the pixel-level contrast audit now report only the Nuxt devtools badge, which exists on the dev server alone. |
| 10 | Info | **Opponent stats were rebuilt on every action** — 24 ms per 2,000 recorded hands, on each bet and fold. | **Fixed** — rebuilt when a hand is recorded. |
| 11 | Info | **Re-verified clean** — no `v-html`, `innerHTML` or `eval` in `app/`; no new network request; the four new localStorage keys are read against a whitelist (`holdem-coach-mode`, `holdem-chip-unit`, `holdem-auto-deal`) or type-checked per entry (`holdem-panel-v1`); the dev-only `/?quickstart` shortcut is absent from the production bundle (searched after `yarn generate`); the hand-log card drops the deal block, which lists every seat's hole cards; shown hands come only from showdowns the table itself displayed; the coach's read of a player is built from recorded hands and never from persona settings. | **Verified** |
| 12 | Low | **`yarn audit` reports 229 advisories (7 critical, 99 high)** — all reached through `nuxt` and `@nuxt/ui`; the critical ones are in `cross-spawn`, `simple-git` and `shell-quote`, command-line helpers used while building. The deployed site is static files and runs none of them. | **Open** — not upgraded in this round; a toolchain upgrade needs its own pass through the suite and the probes. |

Not changed, by design: the session count of decisions that matched the coach includes hands played with the "Play it" button; a bot whose sliders are moved mid-session is renamed and starts a new read; the firmness bar is a sensitivity check and says so.

New suite: `round10-audit` (25 tests). Suite: 62 → 66 files, 1,357 → 1,435 tests (the other three files, `coach`, `opponent-read` and `table-panel`, came with the feature work).

</details>

<details>
<summary><strong>Round 9 — Whole-app review: chip integrity, overbet defense, coaching and stats accuracy (November 2026)</strong></summary>

Scope: the whole-app review of 2026-11-11, in which every defect was reproduced by running the code before it was logged. Findings 1–5 are engine defects that moved chips wrongly on the live table; 6–16 are bot leaks, wiring faults and the probe gates; 17–26 are places where the coaching panel, the stats page, the controls or the console told the player something untrue or showed too much. All are Fixed; the caveats that remain on the export are under [Known Issues](#known-issues).

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Folded players' chips vanished at showdown** — `calculateSidePots` sized each pot by counting the players who had invested at least that pot's level, so a folder who put in less was not counted at all. Two players all-in for 100 each plus a folded 2-chip big blind: 202 went in, 200 was paid out. Hands that ended by everyone folding were unaffected. Both simulators and both probes share the code, so every showdown at their tables leaked chips too. | **Fixed** — every contributor, folded or not, pays into each slice up to what they invested, and money a folder put in above the highest live level goes to the last pot. The composite probe's untouched baseline moved from −2.8 to +8.6 bb/100 with the engine fixes alone (8 seeds × 30,000 hands); the probe gates compare each cell against that baseline, so their bounds did not need to move. Pinned by `tests/engine-chip-integrity.test.ts`. |
| 2 | High | **An all-in was not answered when only one opponent had chips left** — the live loop's "nobody left to bet" shortcut ran on every resume, including while that opponent still owed a call. Heads-up, shove 200: the bot was never asked, the board ran out and the uncalled chips came back, so a shove was a free showdown. The simulators and probes use a different loop and did not have the bug. | **Fixed** — the decision is made once, when a street starts, by the shared engine (`startBettingRound`): nobody acts if at most one player has chips and owes nothing to an all-in. The live loop no longer re-decides it mid-round, so the remaining stack calls or folds. Pinned by `tests/engine-chip-integrity.test.ts` (heads-up and three-way, through the live engine). |
| 3 | High | **A short all-in raise was never called** — A bets 100, B calls, C is all-in for 150: the round ended with A and B still at 100 and C's extra 50 refunded. The half-raise rule was implemented as "does not put anyone back on the clock" instead of "does not reopen the betting", and Round 5's shared engine had carried that reading into the simulators and probes as well. | **Fixed** — players who had already acted are put back on the clock but may only call the difference or fold (`raiseClosed`); a raise from one of them is applied as a call, and the hero's Raise button is hidden. A player who has not yet acted may still raise, and a later full raise lifts the restriction. Short all-ins that together amount to a full raise over the last full bet level reopen the betting (`fullBetLevel`). |
| 4 | Medium | **Busted bots kept their seat** — they stayed in the position rotation and could post a blind from a refilled phantom stack. | **Fixed** — a busted seat gets no button, blind, cards or chips; the button skips it and position labels are laid out for the players still in (`assignLivePositions`, `nextLiveSeat`). With every bot busted the table says so and offers a new table (or, in career mode, leaving). Bots still do not rebuy. |
| 5 | Low | **The All-In button could leave chips behind** — it raised to the remaining stack, ignoring chips already in front of the hero (big blind with 198 behind: raised to 198, kept 2). | **Fixed** — every raise control tops out at stack plus chips already bet this street. |
| 6 | High | **Bots stacked off too light against big bets** — stack-to-pot ratio was computed with the bet being faced already in the pot, so any large overbet made the bot read itself as pot-committed: on the flop and turn it called a 16x-pot shove with top pair every time. Two pair or better never folded on any board (a set on a four-flush, four-straight board called a pot-size river shove 100% of the time). A hero who shoved the flop or turn with two pair or better gained +18.5 bb/100 over the solid baseline (4 seeds × 30,000 hands). | **Fixed** — SPR uses the pot before the bet. A new overbet rule set (`strategy.overbet`) makes top-pair-class hands on the flop continue at a rate that falls with the size past pot, and two pair mix in folds past 1.5x pot; trips and better still never fold to size alone. Two pair, sets and straights are marked down on four-flush boards (two pair and trips on four-straight boards), and a flush on a four-flush board by how many higher cards of the suit are out. New composite cell `value-jam-ft` reads −6.5 ± 1.7 on the final code (32 seeds × 30,000 hands); its opposite-direction control `air-jam-flop` (shove any two cards on every flop the baseline checks) reads −19.5 on 8 seeds, so the bots are not now folding too much. Both are gated. Pinned by `tests/bot-leak-fixes.test.ts`. |
| 7 | Medium | **A paired board turned air into "a pair"** — one-pair scoring did not check whether the pair was the board's. With 3-2 on K-K-7-4-9 a bot called a pot-size river bet 47% of the time (1% on an unpaired board) and never bluffed, and as the preflop raiser it c-bet 6-5 on K-K-2 at 71% (25% on K-J-2). | **Fixed** — a pair entirely on the board leaves the hand scored by its top card (ace-high to ten-high are bluff-catchers, lower is air). Pinned by `tests/bot-leak-fixes.test.ts`: that 3-2 continues under 8% and bluffs when checked to. |
| 8 | Medium | **Postflop position was the seat label, not who acts last** — BTN and CO always counted as in position and every other seat as out, whoever was left in the hand. | **Fixed** — `actsLastPostflop` (`bettingEngine.ts`) answers it from the players who can still act, and the live table, `/replay`, both simulators and both probes pass the result. The seat-label rule remains only as a fallback for callers that do not. |
| 9 | Low | **The live table never told a bot it had checked earlier on the street**, so the check-raise boost the simulators and probes exercised did not fire in real play. | **Fixed** — `index.vue` and `replay.vue` pass `checkedThisStreet`. |
| 10 | Medium | **The read on the hero was applied in every pot** — including hands the hero had folded, and the bet-sizing tell was applied to bets made by other bots. `foldToCbet` was tracked and never used. | **Fixed** — the read is passed only while the hero is in the hand; the sizing tell applies only to a bet the hero made (`facingHeroBet`); and fold-to-c-bet now scales a preflop-raiser bot's c-bet rate with nothing (`strategy.heroRead`, at least six c-bets faced). The scouting report prints the matching line. |
| 11 | Low | **Kings folded to a 100bb open-jam** — the size shrink on the jam-continue range took it under 0.7% of hands at 100bb, which is aces only. | **Fixed** — `strategy.preflop.jamPremiumFloor` (0.0095) keeps the range at KK+ whatever the size. Queens still fold. `nit-value` (jam only QQ+/AK) stays negative: −9.4 bb/100 at 100bb and −7.7 at 25bb (8 seeds × 30,000 hands; worst single seed −5.3). |
| 12 | Low | **Opening ranges barely moved with position** — the percentile shift ran from +3 points under the gun to −8 on the button, an 11-point spread; for Solid Sam's 22% opening range that works out to about 19% of hands under the gun and 30% on the button. | **Fixed** — `strategy.posShift` now runs from +5 (UTG) to −15 (button), with the cutoff at −8. Measured first in, six-handed: Solid Sam opens about 17% under the gun, 30% from the cutoff and 37% on the button. |
| 13 | Low | **The steeper shifts, applied to every preflop decision, made the button call big 3-bets too light** — found while measuring finding 12. Composite `prem3bet-25-fj` over 32 seeds × 30,000 hands read −9.0 ± 2.4 before the new shifts and +1.6 ± 1.9 with them applied in full. | **Fixed** — `strategy.posShiftVsReraise` (0.5): the full shift applies when opening or facing a single open, half of it when facing a 3-bet or more. The same cell read −2.6 ± 1.8 then and reads −2.9 ± 1.4 on the final code. Zero was tried (−2.2 ± 1.9) and rejected because it dropped the button's defence of a standard 9bb 3-bet under the floor in `tests/reraise-size.test.ts`. |
| 14 | Low | **A renamed bot lost its temperament, and `/replay` played a cut-down opponent** — consistency and the tilt multiplier were looked up by display name, so a bot auto-renamed after a slider change played at the defaults; `/replay` rebuilt each persona from eight of its fields and never rolled for a misplay. | **Fixed** — both lookups use the seat's preset; `/replay` uses the shared `botStrategyFromPreset` mapping and the persona's consistency. Hand records now keep each bot's preset, and its numbers when the sliders were moved (`recordedBotSpec`), so `/replay` seats the opponent that was actually at the table (`replayOpponent`). Pinned by `tests/bot-config.test.ts`. |
| 15 | Low | **Bots counted the board's draws as their own** — four cards of a suit on the board with none in hand was scored and called as a flush draw, although the card that completes it completes it for everyone; the same went for a straight draw the board held by itself. | **Fixed** — bots, and the bot-thinking pill, ask `detectDraws` for strict draws: a flush or straight draw counts only when one of the bot's hole cards takes part. Pinned by `tests/bot-leak-fixes.test.ts`. |
| 16 | Info | **Probe gates** — the composite probe gained `value-jam-ft` and `air-jam-flop` (bounds +6 and 0) and a third cell, `3bet-light` (bound −50), a control that 3-bets any two cards to 3.2x over every open the baseline would fold to (−112.9 on 8 seeds), so it gates 17 of 19 cells, and its tightest cell, `prem3bet-25-fj`, is now measured on 32 seeds after one 8-seed reading of +5.9 against its bound of 4 turned out to be noise (32 seeds: +1.6 ± 1.9 at the time). In the exploit-probe gate `nit-value` now runs 20,000 hands instead of 5,000 (one 5,000-hand seed read +10.8 after the chip-conservation fixes shifted the random stream, against a true rate near −10), and the fold-everything table-read calibration runs 12,000 hands instead of 3,000. | **Confirmed** — both gate files pass on the final code. Composite and battery numbers measured after the fixes are in the [Exploit Probe](#exploit-probe-adversarial-validation) and [Composite Probe](#composite-probe-round-8) tables. |
| 17 | Medium | **Preflop advice ignored the action** — it was keyed on Chen score and position only: 7-2 offsuit in the big blind with a free check said FOLD; J-T suited facing a 4-bet shove said RAISE. | **Fixed** — `recommend()` is told whether the chips to call are a raise. Nothing to call is never a fold; facing a raise, only premium hands re-raise, and a raise that needs more than 45% equity is a call only with a premium. Pinned by `tests/coach-advice.test.ts`. |
| 18 | Medium | **Postflop advice used equity against random hands even when facing a bet, and pot odds were not capped at the hero's stack.** | **Fixed** — facing a postflop bet, the recommendation, the pot-odds verdict and EV use `equityVsBettingRange` (a size-scaled discount with a floor at the chance of completing a flush or straight draw; a correction, not a range model), and `callPrice` prices a call for less than the bet at the all-in amount. The vs-random equity is still shown. Pinned by `tests/coach-advice.test.ts`. |
| 19 | Low | **Outs and labels were wrong in three spots** — a draw made entirely by the board was counted as the hero's, trips were not given the outs that pair the hero's other hole card, and a pocket pair above the board was labelled top pair. | **Fixed** in the coach panel (`detectDraws` strict mode): board-only draws are skipped, trips count every card that fills them up (K-5 on K-K-9 is 7), and the pair is labelled an overpair. The TV commentary, the Hand Analysis modal and `/replay-hand` use the same strict count. Pinned by `tests/outs-labels.test.ts`. |
| 20 | Low | **Range-chart percentages were shares of the 169 hand classes, not of dealt hands**, and each range's description was hand-written text that could disagree with the hands it lit. | **Fixed** — percentages are shares of the 1,326 combos (UTG 14.9%, 4-bet 3.8%, 5-bet 1.4%) and descriptions are generated from the hand list. Pinned by `tests/range-chart.test.ts`. |
| 21 | Medium | **Input guards** — a queued "Pre-call" called whatever the price had become by the hero's turn; `R`, `F` and `C` fired with Cmd or Ctrl held, so Cmd+R raised instead of reloading; and with the hero's raise closed by a short all-in, `R` was recorded as a hero bet size. | **Fixed** — a queued call holds its price and is dropped if the price changes; hotkeys ignore Cmd, Ctrl and Alt; a closed raise is applied as a call and not recorded as a sizing. The ¼ / ½ / ¾ / Pot buttons, the default raise and `R` had also sized against the pot without the call; they now use `potFractionRaiseTo` (chips in + call + fraction × (pot + call)). Pinned by `tests/hero-input.test.ts`. |
| 22 | Medium | **Per-hand results were not net results** — a recorded hand's profit was plus the whole pot on a win, zero on a fold and minus the whole pot on a loss; the post-hand panel assumed a winning hero took the whole pot; a hand abandoned by the inactivity timeout was not recorded, so its chips surfaced in the next hand; the hero's VPIP counted a big-blind walk. On the stats page, deleting a hand after an earlier deletion removed the wrong one, a running table restored deleted hands on its next save, Recent Hands showed the oldest 20, the profit sparkline ran backwards, the Sessions tab was always empty and the delete dialog spoke of "the cloud". | **Fixed** — `recordHand` derives profit as stack after minus stack before; the panel shows the stack change; a timed-out hand is recorded as a fold; VPIP is a preflop call or raise; deletion goes by current position and the game page adopts the stored hand list when it is shown again; Recent Hands is the newest 20, newest first; the Sessions tab lists the stored session; "New Session" starts from the current stack; the headline reads "Session Profit" and the delete dialog "Delete All Saved Data"; the Hands tab lists the newest hand first. A hand abandoned by the inactivity timeout is now finished properly: the hero folds, the pot goes to whoever is left (run out to showdown if more than one bot remains) and the hand goes through the normal end-of-hand path, so the bots' chips in that pot no longer vanish. Pinned by `tests/stats-data.test.ts` and `tests/hero-record.test.ts`. |
| 23 | Medium | **Career mode's "Buy More Chips" re-bought without debiting the bankroll.** | **Fixed** — `freeRebuyAllowed`: no free re-buy in career mode. A felted hero gets only "Back to Career", which settles the session. Pinned by `tests/hero-input.test.ts`. |
| 24 | Low | **The PokerStars export claimed compatibility it does not have, and the importer rejected real PokerStars headers.** | **Fixed** — the exporter was rewritten to the PokerStars cash-game format: currency code, PokerStars date and long hand number, stacks at the deal, blind posts, `Dealt to` for the hero only, `bets` / `raises X to Y`, all-ins on the action that emptied the stack, uncalled bets returned, a showdown only when two players reach it, in PokerStars' order (last river aggressor first, otherwise the first live player left of the button), `mucks hand` for a beaten hand unless the betting ended all-in, kicker qualifiers when two shown hands share a description, one `collected` line per winner per pot with side pots settled highest first, and a full summary. The showdown rules were derived from about 420 genuine PokerStars hand histories in open-source parser test suites and reproduce 785 of 787 shown-hand descriptions there. The importer accepts real PokerStars headers and round-trips the export, and `/replay-hand` applies uncalled-bet refunds. To support it, hand records now store the stack at the deal, the time, the blinds and the button. Not yet tried in a commercial tracker (Known Issues). Pinned by `tests/pokerstars-export.test.ts` and `tests/pokerstars-format.test.ts`. |
| 25 | Medium | **The debug console log printed bot hole cards during live hands** — the per-decision line carried the acting bot's cards, so an open console showed the table. This had been recorded in the README as a known property of the log. | **Fixed** — the live line prints `--` for any seat but the hero's; all cards appear in the block printed after the hand. The log is also opt-in now: nothing is printed, banner included, until `holdemLog('on')` has been run in that browser. Pinned by `tests/dev-hand-log.test.ts`. |
| 26 | Low | **`creativeFreq` changed nothing** — every persona carried it, tilt raised it and the configurator had a slider for it, but no branch of `decideBotAction` read it. The unused `session.autoSaveIntervalMs` was in the same state. | **Fixed** — `strategy.creative`: a bot checks trips or better on a non-wet flop or turn at `creativeFreq × 1.5`, and opens a suited hand up to 10 points outside its range at `creativeFreq × 2.0`. The gates pass after it. On 96 seeds, switching both plays off moves `river-33` from +9.3 ± 1.2 to +6.4 ± 1.2 and leaves `river-66` where it was; they were kept. `autoSaveIntervalMs` is deleted. Pinned by `tests/bot-leak-fixes.test.ts`. |

New suites: `engine-chip-integrity`, `bot-leak-fixes`, `coach-advice`, `outs-labels`, `range-chart`, `hero-input`, `stats-data`, `pokerstars-format`, `dev-hand-log`. Suite: 53 → 62 files, 1,132 → 1,357 tests.

</details>

<details>
<summary><strong>Round 8 — Exploitable bot leaks: river, turn, short-stack and blind defense (September 2026)</strong></summary>

Scope: the bot decision engine's preflop and postflop defense logic, red-teamed with a new technique introduced this round — a scripted hero who plays the baseline bot logic (Solid Sam's own) with exactly one deviation, isolating that deviation's own EV from the noise a jam-any-two hero buries it in (see [Composite Probe](#composite-probe-round-8)). Four findings were scoped from the outset; a fifth (turn defense) was added mid-round once fixing the first uncovered it as the largest remaining leak. All five below are Fixed; two are documented residuals, reduced but not eliminated, not closed.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **River defense was size-blind** — continuation against a river bet was a flat rate (top-pair class ~46/46/45% by static sweep against a 1/3-pot, pot-sized and 1.5x-pot bet) against a true minimum-defense frequency running from ~75% down to ~40% over that same range; betting small on every river the baseline would check was worth roughly +18 bb/100 to a scripted hero. A second, compounding cause: an unpaired hand or a busted draw kept flop-style equity credit that only makes sense with cards still to come, so ~95% of river bets were value and bluffs almost never fired regardless of the persona's configured rate. | **Fixed** — continuation is now anchored to a locally-computed river true-defense frequency, split across multiway defenders and scaled by where the hand sits in its class; an unpaired hand or busted draw is scored as air on the river, so bluffs fire at the persona's rate (capped at 35%). Static sweep after: 1/3, pot and 1.5x pot now grade properly instead of sitting flat. Composite probe (8 seeds × 30,000 hands, 4 batches): the whole family moved from a pre-fix range of roughly +14 to +19 bb/100 down to roughly +3 to +14 at final code; `river-50`/`river-66` demonstrably trip their own CI bound when the fix is reverted, proving the gate would catch a regression here, while `river-33`, `river-100` and `river-value-150` moved the same direction but landed inside a bound their own noise had widened (see [Composite Probe](#composite-probe-round-8) for the full per-cell table and why these are ranges, not points). Two of these remain documented residuals rather than closed leaks — reduced, not eliminated, even at final settings: defense against a half-pot bet (`river-50`, still roughly +6 to +14) and the river value-overbet (`river-value-150`, down from +14.1 to roughly +5 to +11). Pinned by `tests/river-defense.test.ts`. |
| 2 | High | **Short stacks played pure push/fold from 25bb down, and reused the shove range as the shove-*calling* range** — any raise below 25bb was itself a full shove or fold (bots never rebuy, so one lost pot ended a bot's normal short-stacked play for the rest of the session), and the pre-existing reraise-jam defense floor, tuned for deep-stacked jams, saturated at a flat ~4% continue range from ~20bb down to the shove threshold — it never widened as the jam got shorter. At 24bb, bots open-shoved 25.4% of hands and never raised normally; the composite probe measured the resulting exploit at roughly +22.9 bb/100. | **Fixed** — push/fold now starts at 12bb; from 12bb to 25bb normal preflop logic runs with a commitment rule (a raise costing 40%+ of the stack is promoted to all-in), and jam-calling ranges widen continuously as the jam gets shorter, applying to both open-jams and reraise-jams. At 24bb, bots now never open-shove and raise normally 33.2% of the time. Composite probe: `pf-exploit`@24bb demonstrably trips its CI bound when `pushFoldBB` is reset to 25 (reproduces +8.97 bb/100 against a bound of 6); final code reads roughly −2.6 to +0.3. `nit-value`, the standing short-stack knife-edge (worst reading +9.5 bb/100 at 24bb before this fix), is now solidly negative at every depth. Pinned by `tests/short-stack.test.ts`. |
| 3 | Medium | **Defense against a 3-bet or 4-bet was identical whether the re-raise was 7.5bb or 60bb** — the value/bluff 4-bet frequencies and both flat-call rates carried no size term at all, so 3-betting a premium huge was free money once past the open-sizing defense. Pre-fix composite probe: the flat-continue leak measured +8.1 to +8.3 bb/100, +5.3 to +6.1, and +16.2 (the original motivating cell) across three re-raise scenarios. | **Fixed** — a continuous penalty now shrinks value/bluff/flat-call frequencies past a reference size (9bb for 3-bets, 25bb for 4-bets, or a multiple of the bot's own prior bet, whichever is larger), unpenalized at or below it. Static sweep: continue rate vs a re-raise at 9/25/60bb moved from a flat ~19% to 19.1/12.6/2.4%. All three composite cells' canonical readings are now negative, and each demonstrably trips its own CI bound when the fix is reverted (`wide5-3bet-50-fj` reproduces +16.90 bb/100 against a bound of 2); across four measurement batches per cell, final code ranges roughly −16.5 to +1.0 across the family — comfortably negative in most readings, occasionally touching just positive for `prem3bet-50-fj` under the same heavy-tailed noise finding #1 discusses. One discontinuity is documented, not fixed: the size-penalty formula hands off to an older, separate jam-floor rule at the jam threshold, and a probe cell built to target that exact seam (`reraise-cliff-bluff`) reads roughly −255 to −244 bb/100 — confirmed catastrophically unprofitable to exploit, but the seam itself remains open. Pinned by `tests/reraise-size.test.ts`. |
| 4 | Low | **Big blind defense against a small open ignored its own pot odds** — the BB is already 1bb in the pot, so a 2-3bb open lays it better than 3:1, but the flat-call range treated every open size the same; static sweep measured 14.26% defense (multiway) against a 2.5bb open. | **Fixed** — a BB-only multiplier now widens the flat-call range against opens at or below 3bb, fading out linearly by 6bb, moving defense to 22.99% against the same 2.5bb open. A review round found the first version also stacked on top of the already-wide heads-up branch, pushing the defend frequency past 100% for several loose personas (Loose Lucy, Bean-Robert Jellande and Wild Wendy folded 0% of hands heads-up); heads-up is now excluded (already wide by design) and a hard ceiling (0.90) backstops any future constant change. This fix has no dedicated composite-probe cell of its own; its own first version (later corrected, above) briefly over-widened BB calling ranges and inflated a mid-round reading of the turn/river cross-street cell (finding #5) before that cell's own fix landed — corrected below. Pinned by `tests/reraise-size.test.ts`. |
| 5 | High | **Turn defense had the identical size-blindness the river had (#1) — found only once the river was fixed, and added to this round mid-flight.** Top-pair-class continuation on the turn was flat regardless of bet size (68.7/68.9/66.1% by static sweep against a 1/3-pot, pot-sized and 1.5x-pot bet). With this round's other fixes widening preflop continuing, more hands reached the turn with wider ranges, and a hero betting a third of pot on both the turn and river whenever checked to became the single largest number in the whole composite battery. | **Fixed** — mirrors the river fix exactly: continuation anchored to a locally-computed turn true-defense frequency, with wider floors than the river's own vetted constants (a card is still to come, so more of each class has real equity to continue with). Static sweep after: top-pair defense against 1/3, pot and 1.5x pot now grades 90.5/61.7/47.7% instead of sitting flat. The composite probe's three isolated turn cells (`turn-33`, `turn-river-33`, `turn-value-150`) did **not** demonstrate a trip under an equivalent neutralization test — a multiway-dilution effect specific to this probe's 8-handed table (see [Composite Probe](#composite-probe-round-8)) — so `tests/turn-defense.test.ts`'s static sweep, not the composite gate, is this fix's real regression guard. One residual is documented, not closed: the shipped turn constants are deliberately wider than the river's, and the value-direction check (`turn-value-150`) reads roughly +0.8 to +14.6 bb/100 across four measurement batches. **Correction**: a mid-round status brief cited the combined turn-and-river composite cell (`turn-river-33`) at +19.0 bb/100 before this fix; a clean re-measurement does not reproduce that figure — it reads +11.9. The gap traces to timing, not error: that reading was taken while finding #4's *first* version of the BB-defense fix (later corrected, above) was still active — turn itself was unfixed in both readings — and that first version had over-widened BB calling ranges enough to let more hands reach the turn and river than the corrected version (or final code) does, inflating how often this cross-street cell could fire. Pinned by `tests/turn-defense.test.ts`. |
| 6 | Info | **Three non-exploit correctness bugs, plus a documentation trail.** A preset switch in the bot configurator copied only 7 of a bot's 12 strategy fields, so switching a seat away from a persona with a donk-bet or limp tendency left that tendency attached to the new persona. The hero's own VPIP / fold-to-3-bet / fold-to-c-bet / aggression read was derived by scanning the hand log for `line.includes(heroName)`, so a hero named e.g. "Sam" absorbed every "Solid Sam …" line — and, in the mirror direction, a hero named e.g. "Wild" or "Mike" would have absorbed a longer bot name starting the same way. Separately: every GitHub link in the changelog and the in-app footer pointed at this project's old, 404ing repository name, and 20 changelog version headings had never had a link definition at all. | **Fixed** — one shared `botStrategyFromPreset` mapping (`app/utils/botConfig.ts`) now backs both the initial roster and the preset dropdown, assigning every field — including `undefined` for one the new preset doesn't define — so nothing can leak across a switch. Hero-log parsing (`app/utils/heroRecord.ts`) now anchors on the actor at the start of the line followed immediately by one of the engine's five action verbs, closing both name-collision directions; the setup screen also rejects a blank or whitespace-only hero name. Every stale link now points at `cschweda/metaincognita-holdem`, and every changelog version has a working compare link. Pinned by `tests/bot-config.test.ts`, `tests/hero-record.test.ts` and `tests/links.test.ts`. |

The new composite-probe CI gate (`tests/composite-probe.test.ts`) covers 14 of 16 composite cells at 8 seeds × 30,000 hands and is a **secondary, coarse net, not the primary regression guard** — that role belongs to the deterministic static-sweep suites named in the findings above, each independently shown to fail when its own fix is undone. The gate itself was shown (by reverting or config-neutralizing each fix in turn) to trip cleanly for the whole 3-bet/4-bet family, `river-50`, `river-66` and the short-stack cell; three river cells moved hard in the same direction but landed inside a bound widened by their own measurement noise; the three turn cells did not respond meaningfully to an equivalent test. This is a property of the probe's statistics for those specific cells, discovered and documented while building the gate, not a defect glossed over — see [Composite Probe](#composite-probe-round-8) for the full per-cell table, every "before"/"after" number in this section restated as the range it actually is, and the reasoning behind the turn cells' insensitivity. Suite: 43 → 53 files, 983 → 1,132 tests.

</details>

<details>
<summary><strong>Round 7 — Whole-app analysis: bot leaks, analysis correctness, efficiency, security (September 2026)</strong></summary>

Scope: the whole app, web-only (the Tauri target was removed in this round), across four lanes — hidden-information and strategic leaks in the bot opponents, correctness of the numbers the analysis panel and stats pages show, runtime/bundle efficiency, and a security re-verification. Findings were logged as open first, then worked through one by one in the same round: every one below is now Fixed or Confirmed, and both Round 6 carry-overs are closed.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Outs were overcounted** — `totalOuts` (`handAnalysis.ts`) summed overlapping draws, a pocket pair's two "overcards" were counted on top of its set outs, and the straight-draw classifier treated any window-edge miss as open-ended, so an A-high or wheel draw got 8 outs instead of 4. Measured: a pocket pair over the board showed 10 outs and "38% by the river" (true 2 and 8%); QQ on 7-7-2-3 showed 12 (4); A♥K♥ on Q♥J♥2♣ 22 (18); J♥T♥ on 9♥8♥2♣ 22 (21); flush + open-ender 16 (15). | **Fixed** — every draw now lists its physical out cards and the total is the union of distinct cards; A-high/wheel draws are gutshots; a made straight or flush is no longer reported as a draw; pocket pairs get a single set draw. Pinned by `tests/analysis-ground-truth.test.ts`. |
| 2 | High | **Preflop equity was a Chen-bucket lookup that scored suited broadways and connectors like pairs** — the panel showed AKs 77% heads-up (true 67.0), 98s 60% (51.1), T9s 60% (54.3), KQs 68% (63.4), AKo 68% (65.3), AKs 3-way 60% (49.8). Pairs were right. Postflop Monte Carlo was already accurate (river exact; flop within sampling noise). | **Fixed** — preflop equity now comes from the same 1,000-runout Monte Carlo pass as postflop (every hand above within ±2 points of published values); the bucket table is gone. Pinned by `tests/analysis-ground-truth.test.ts`. |
| 3 | Medium | **TV-broadcast commentary peeked at the undealt turn and river** — the flop and turn "foreshadow" quips (`useCommentary.ts`, `gs.allCommunity`) fired only when a live player *would* improve to a straight+ (flop) or two pair+ (turn) by the river, so a TV-mode hero could read "I've seen the future…" as a reliable signal about the future board. Hero-POV mode was unaffected. | **Fixed** — both peeks go through `foreshadowAllowed` (`commentaryStrategic.ts`), which returns false while the hero is still in the hand; the booth may tease the runout only after you fold. Pinned by `tests/commentary-hygiene.test.ts`. |
| 4 | Medium | **The opponent HUD was not observed play** — `opponentStats` (`index.vue`) mapped each bot's configured persona VPIP/PFR/AF and hardcoded `handsPlayed: 25` and `wtsd: vpip > 0.25 ? 35 : 22`; the "Went to Showdown" number was invented and the reads ("Nit — 3-bet liberally") printed from hand one. | **Fixed** — `observedStats.ts` parses per-bot VPIP / PFR / AF / WTSD from the session's recorded action logs (standard denominators: hands dealt, hands dealt, calls, flops seen); the panel's existing 10-hand minimum now actually gates the reads. Pinned by `tests/observed-stats.test.ts`. |
| 5 | Medium | **Stats page mislabeled uncontested wins as showdown wins** — `result: 'won'` includes pots where everyone folded, so "Showdown Rate" = (won+lost)/hands and "Won at Showdown" = won/(won+lost) (`useStatsData.ts`) both inflated. | **Fixed** — both stats now count only hands that reached showdown (five-card board and two or more unfolded players, `wentToShowdown`). |
| 6 | Low | **The action recommendation ignored the price** — `recommend()` received only a facing-a-bet boolean, so "CALL — 36% equity" was advised whether the bet was a third of the pot or three times it, while the panel's separate pot-odds verdict could say the opposite; `potOddsNeeded` was a `0` placeholder. | **Fixed** — `analyzeHand` takes the pot and call amounts, computes the equity the call needs, and `recommend()` folds when equity is short of it (a strong draw gets a few points of implied-odds slack); the reasoning names both numbers. Pinned by `tests/recommendation-price.test.ts`. |
| 7 | Low | **"Opponent reads" was dead code** — the engine's `handsForMemory`, `recentShowdowns` and `recentShowdownBluffs` counters (`useGameEngine.ts`) were declared but never incremented, so `opponentReads` was always `undefined` and bots ran on the constant defaults in `botDecision.ts`; no simulator passed it either. | **Fixed** — the field, the counters and the never-taken branches are removed (seeded probe battery byte-identical before and after, so nothing the bots do changed). Replaced by real, calibrated table reads (see [Table Reads](#table-reads)). |
| 8 | Low | **CSP kept `'unsafe-eval'` the production build doesn't need** — the built `_nuxt/*.js` contains no `eval(` / `new Function(`. Missing hardening: `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `Strict-Transport-Security`. | **Fixed** — `'unsafe-eval'` dropped, the three directives and a one-year HSTS header added to `netlify.toml` (`'unsafe-inline'` stays for Vue). The `api.iconify.design` origin is deliberately kept as a fallback: the client icon bundle is built from a source scan, and a dynamically named icon the scan misses would otherwise render blank. |
| 9 | Info | **No strategic leak found.** Twelve new degenerate hero strategies (steal-and-fold, limp-reraise, min-3-bet, 4-bet bluff, donk ⅓ pot, river overbet, float-then-overbet, any-pair value, polarized river jam, in-position barrel, flop check-raise, passive trap) × two seeds × 10,000 hands all lose at 100bb; the whole battery also loses at 25bb and 250bb (the CI gate only runs 100bb). Closest to break-even: steal-and-fold −19.9 / −19.5 bb/100, donk-33 −21.7 / −47.3, short-stack nit-value −2.1 (the designed knife-edge). The probe hides the board and position from the scripted hero and never applies hero adaptation, so it measures un-adapted bots (conservative). | **Confirmed** — and now guarded: steal-and-fold and donk-33 joined the CI probe, and the whole battery also runs at 25bb (short-stack nit-value sits at +2.1 bb/100 on the gate seed, the designed knife-edge, under the +10 bound). |
| 10 | Info | **Bots see no hidden information** (re-verified) — the decision context holds only the bot's own cards, the street-sliced board and public state; hero modeling records behavior only and the sizing tell keys on real showdowns; the live deck is a fresh Fisher-Yates shuffle from `Math.random` each hand, unseeded and unexposed; bot thinking time is uniform random, uncorrelated with hand strength; both simulators and the probe street-slice. | **Confirmed** |
| 11 | Info | **Hot paths are cheap** — 1,000-runout equity vs 3 opponents 1.1 ms, full flop analysis 1 ms, analysis keyed on the facing-bet boolean; session records ≈ 1.5 KB/hand (quota ≈ 3,400 hands, then warn-once), 2,000 hands serialize in 3.6 ms; the PokerStars parser is linear (130 MB in 1.1 s) and never throws. Shipped: 942 KB JS (308 KB gzip) + 228 KB CSS (31 KB gzip). Done in-round: the second per-hand write is gone (the deep watcher that re-walked the whole history and re-serialized it a second after every save is removed; saves are explicit on session start, each hand, and tab close). Deliberately not done: lazy-loading the quip table — it is 32 KB gzipped and commentary defaults to on, so nearly every session loads it anyway. The toolchain was upgraded within its ranges in-round: `yarn audit` went from 129 advisories (4 critical / 78 high, all build-time packages that never ship) to 1 low. | **Confirmed** |
| 12 | Info | **Security re-verified clean** — no `v-html` / `innerHTML` / `eval` / `document.write`; the only external link carries `rel="noopener"`; query params guarded; player names like `__proto__` parse without polluting prototypes; every setup input is a config-bounded slider; the betting engine terminates on NaN or negative stacks; git history holds only placeholder Supabase credentials; no `.env`, no tracked build output; every storage read is shape-guarded. | **Confirmed** |

Round 6 carry-overs closed in this round: the thinking-insight pill (#6) is gated behind a study toggle and the stale `public/analysis.html` (#7) is gone. New suites: analysis ground truth, observed stats, commentary hygiene, recommendation price, thinking-insight gate, static-report retirement; the probe gate gained two strategies and a 25bb run. The seeded probe battery changed only through the draw-classification fix in #1 and stays strongly negative on both recorded seeds.

</details>

<details>
<summary><strong>Round 6 — Live-path integrity: clairvoyance, keep-alive lifecycle, persistence guards (July 2026)</strong></summary>

Scope: whole-app red/blue sweep across three lanes (hidden-information fairness, injection/persistence, resource lifecycle), focused on the code added since Round 5 (career mode, Nemesis, hub exit) plus re-verification of every standing claim. Fixes were applied in-round; two findings remain open by design decision.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Live-game bots were clairvoyant** — Round 5 street-sliced the simulators but not the live table: `index.vue` (and `replay.vue`) passed the full 5-card runout into every bot decision context, so on the flop a bot evaluated its final 7-card hand and the turn/river-card branches ran on future cards. The CI difficulty gate was calibrated on fair bots while the shipped game played cheating ones. | **Fixed** — street-slice at the single `decideBotAction` entry point (no caller can hand a bot future cards) plus `visibleCommunity` at both call sites; contract pinned by `tests/information-hygiene.test.ts`; seeded probe battery byte-identical on both recorded seeds (the probe path was already fair — the live table now matches its calibration). |
| 2 | High | **The game kept playing itself after you left** — `engine.cleanup()` existed but had no callers, bot "thinking" sleeps were untracked, and the keep-alive game page kept acting and recording hands while you browsed `/stats` or `/career`; a stale timer could act into a freshly dealt hand, and `backToSetup()` mid-hand left the loop dereferencing emptied state. | **Fixed** — epoch guard invalidates in-flight betting loops, sleeps are tracked/cancellable, every teardown path (setup, rebuy, timeout, career leave, replay restart/unmount) calls cleanup, and route deactivation pauses bots / activation resumes them. Browser-verified: at most one in-flight action completes while away; clean resume on return. |
| 3 | High | **Career sessions failed to start from a cached table page** — `pendingSession` was consumed only in `onMounted`, but the game page is kept alive: the 2nd+ "Play" from `/career` debited the buy-in and left you on the old table with no locked session. | **Fixed** — consumed in `onActivated` with an active-session guard; browser-verified across consecutive Play/leave cycles. |
| 4 | Medium | **Persistence guards checked `version` but not shape** — a valid-JSON tampered/corrupt payload could brick `/career` in a render-throw loop (no in-app reset exists), throw inside live bot decisions (nemesis book), strand `/stats` on its spinner (mapping ran outside the guard), or crash `recordHand` mid-game; session-stats `localStorage.setItem` was uncaught, so quota exhaustion aborted the tail of `endHand`. | **Fixed** — `sanitizeCareerState` / `sanitizeHeroModel` validate-and-repair on load (fresh-default fallback, malformed history entries filtered, proto keys dropped); stats mapping moved inside its guard with shape checks; all session-stats writes go through a warn-once quota-guarded writer; commentary sliders NaN-clamp. 14 new tests including hostile-storage store loads. |
| 5 | Medium | **`/replay-hand?hand=%` crashed the page** — unguarded `decodeURIComponent` in `onMounted` threw `URIError` on malformed shared links and aborted the mount. | **Fixed** — guarded; malformed URLs get a parse error and the paste box. |
| 6 | Medium | **Bot "thinking insight" reveals the acting bot's hidden hand to the hero mid-hand** — the pill under the table prints Chen scores, made-hand class ("Made hand: Flush"), and draw outs computed from the bot's own hole cards, and only renders while the hero is still in the hand. | **Fixed (Round 7)** — the insight is built only once the hero is out of the hand, or when the setup screen's "Show Bot Thinking: Always" study toggle is on (`canRevealBotThinking`, pinned by `tests/thinking-insight-gate.test.ts`). |
| 7 | Medium | **`public/analysis.html` loads `cdn.tailwindcss.com`** — blocked by the site's own CSP (`script-src` has no such origin), so the page renders unstyled in production; it is also a stale hardcoded snapshot duplicating `/analysis` and the app's only external runtime fetch. | **Fixed (Round 7)** — the static page, its Netlify redirect and its generator (which would also have overwritten the live `/analysis` page) are deleted; pinned by `tests/static-report-retired.test.ts`. |
| 8 | Low | **Hotkeys stayed live on other routes** — the cached game page's `keydown` listener kept intercepting keys everywhere; pressing `f` on `/stats` folded the hero in the background game. | **Fixed** — listener bound on activation, removed on deactivation; browser-verified inert. |
| 9 | Low | **Reload mid-career-session refunds the full buy-in** — a free undo of any losing locked session (`refundAbandoned` on store load). | **Accepted** — documented refresh-to-undo tradeoff: table state isn't persisted mid-hand, and punishing every crash/accidental reload as a loss is worse for a training tool. Revisit if career results ever become comparable/shared. |
| 10 | Info | **Peek-to-reveal bot cards is ungated in Hero POV**, face-down card values sit in the DOM (CSS-flipped), and hand histories/exports include unshown bot hole cards. | **Accepted** — single-player local trainer: the full deck lives in client memory regardless, so the DOM is not a security boundary; peeking only cheats yourself. Noted for a future "strict training" toggle. |

Re-verified clean (standing claims still hold): no `v-html` / `innerHTML` / `eval` / `document.write` anywhere; Nemesis learning is fair — betting behavior only, sizing tell gated on real showdowns, never mucked cards; hero-POV equity is vs. ranges, never actual bot hands; prototype pollution not exploitable (persistence replaces, never merges); the PokerStars parser is total (never throws on any paste); Netlify headers and SPA redirects intact; Fisher-Yates deck shuffle unbiased.

Post-fix probe battery (6,000 hands per strategy, seeds 20260712 / 999): byte-identical to Round 5's recorded numbers, nit-value −18.0 / +2.4 bb/100 unchanged — expected, since the probe path was already street-sliced; the fix aligns the live table with the gate's calibration. Test suite grew 879 → 896.

</details>

<details>
<summary><strong>Round 5 — Engine integrity: unified betting rules + deterministic probe (July 2026)</strong></summary>

Scope: the betting-rules engine across all four execution paths (live game, browser sim, CLI sim, exploit probe), RNG injectability, and the CI difficulty gate.

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | **Betting rules had diverged across the four implementations** — only the live engine enforced minimum raises and the half-raise/reopen rule; both simulators and the exploit probe accepted illegal raise sizes, and two still used the `loops >= count*4` betting cap the live engine had replaced (it can truncate legitimate multi-raise rounds). Persona validation and the CI difficulty gate were measuring bots under different rules than the game the user plays. | **Fixed** — one shared `bettingEngine.ts` (min-raise, half-raise, skip-guard termination) now consumed by all four paths; the live engine delegates legality to it and keeps only UI bookkeeping. |
| 2 | Medium | **Browser-sim bots were clairvoyant** — `simulateBrowser.ts` passed the full 5-card runout into flop/turn decision contexts, so `/analysis` bots made decisions knowing future cards. The CLI sim and probe correctly sliced by street. | **Fixed** — community cards are street-sliced identically in all paths. |
| 3 | Medium | **CI exploit-probe gate was flaky by construction** — a statistical pass/fail over unseeded `Math.random()`; a sound strategy could randomly breach the bound, and failures could never be reproduced. | **Fixed** — an injectable RNG (`mulberry32`) threads through dealing, decisions, and tilt; the gate is seeded per strategy with a byte-identical repeat-run test. |
| 4 | Low | **Split-pot odd chip always went to the lowest player id**, deterministically favoring low seats over a session. | **Fixed** — remainder goes to the first tied player clockwise from the button (standard rule). |
| 5 | Low | **PokerStars export silently dropped fractional amounts** (`raises to $12.5` at Micro/Low/High stakes) — integer-only regexes, while the parser accepted decimals. | **Fixed** — decimal-safe matching, PokerStars-style formatting. |

Post-unification probe battery (6,000 hands per strategy, 100bb resets): every degenerate strategy loses under the real rules — open-jam −253.5 / −323.1 bb/100 (seeds 20260712 / 999), 3bet-jam −293.7 / −349.1, overbet-spam −1009.6 / −1166.3, minraise-spam −943.7 / −845.8, station −1085.3 / −1078.3, nit-value −18.0 / +2.4. Nit-value remains the knife-edge — its mean sits in the noise band around zero (a real leak historically shows +15 to +50), so the +10 bb/100 CI bound stands unchanged.

</details>

<details>
<summary><strong>Round 4 — Desktop & CI hardening (June 2026)</strong></summary>

Scope: the new Tauri desktop build, the GitHub Actions release pipeline, and the offline icon-bundling change. *Historical: the desktop target and its release workflow were removed in September 2026; findings 4 and 5 still apply to the web build and `ci.yml`.*

| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | Medium | **Tauri WebView shipped with no CSP** — `tauri.conf.json` had `"csp": null`. The web build enforces a CSP, but the desktop build (where the WebView sits next to the Tauri IPC bridge) injected none. Defense-in-depth gap; no live XSS sink exists to exploit it. | **Fixed** — restrictive CSP added to `tauri.conf.json`, mirroring the web policy with `connect-src` tightened to `'self'` (desktop is fully offline) plus `object-src 'none'` and `base-uri 'self'`. |
| 2 | Low | **CI workflow relied on default token permissions** — no top-level `permissions` block. | **Fixed** — top-level `permissions: contents: read` (least privilege); the build job opts up to `contents: write` only to create the Release. |
| 3 | Low | **Third-party Actions pinned to mutable tags** — `tauri-action@v0`, `dtolnay/rust-toolchain@stable`, `swatinem/rust-cache@v2`, `actions/*@v4`. | **Fixed** — all Actions pinned to full commit SHAs (with version comments); `dtolnay/rust-toolchain` also gets an explicit `toolchain: stable` input, since a SHA-pinned ref can't infer the channel. |
| 4 | Info | **Icons now bundled into client JS** (`nuxt.config.ts` → `icon.clientBundle`), removing the runtime fetch to `api.iconify.design`. | **Confirmed** — the desktop CSP needs no external `connect-src`; the web CSP keeps the iconify origin only as a harmless fallback. |
| 5 | Info | **CI workflow injection** — does any untrusted input reach a `run:` step? | **Confirmed safe** — only `github.ref_name` and `secrets.GITHUB_TOKEN` are interpolated, and only as `tauri-action` inputs, never into a shell command. |
| 6 | Info | **Tauri IPC surface** | **Confirmed minimal** — no custom commands, `core:default` capability only, no `fs` / `shell` / `http` plugins, `withGlobalTauri` disabled. |
| 7 | Info | **`route.query.hand` is fed into the hand-history parser** (`replay-hand.vue`). | **Confirmed safe** — parsed into structured objects rendered through Vue escaping; the worst case is a parse error. No sink. |

</details>

<details>
<summary><strong>Round 3 — Static SPA / local-only audit (2026)</strong></summary>



| # | Severity | Finding | Status |
|---|----------|---------|--------|
| 1 | High | No security headers on Netlify deployment | **Fixed** — X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, CSP |
| 2 | Medium | localStorage stores hand history unencrypted | **Accepted** — Training tool with fake money. No real-world sensitive data. |
| 3 | Info | No XSS vectors | **Confirmed safe** — No `v-html`, `innerHTML`, `eval`, or `document.write` anywhere |
| 4 | Info | Query params in replay.vue | **Confirmed safe** — String cast, array index bounds check, localStorage lookup only |

</details>

<details>
<summary><strong>Rounds 1–2 — Supabase era (historical, superseded)</strong></summary>

Earlier audit rounds covered the since-removed Supabase integration — auth UI, anonymous sessions, auto-sync, and `sendBeacon` telemetry. Those findings were fixed at the time and became **moot in v0.18.0**, when the app went fully local-only (no accounts, no cloud, no external connections).

</details>

### Security Headers

Deployed via `netlify.toml`:

| Header | Value | Purpose |
|--------|-------|---------|
| `X-Frame-Options` | `DENY` | Prevents clickjacking (no iframe embedding) |
| `X-Content-Type-Options` | `nosniff` | Prevents MIME-type sniffing attacks |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Limits referrer leakage to third parties |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | Disables unnecessary browser APIs |
| `Strict-Transport-Security` | `max-age=31536000` | Pins browsers to HTTPS for a year. This is what the site serves (`curl -I`, 2026-12-21). An earlier version of this table said `includeSubDomains; preload` were added by Netlify; they are not |
| `Content-Security-Policy` | See below | Restricts script/style/connect sources |

**CSP breakdown:**
- `default-src 'self'` — only load resources from same origin
- `script-src 'self' 'unsafe-inline' https://plausible.io` — `https://plausible.io` serves the Plausible analytics script; `'unsafe-inline'` is required by the Vue runtime (nonce-based CSP would require SSR); `'unsafe-eval'` was dropped in Round 7 after verifying the production bundle contains no `eval` / `new Function`
- `connect-src 'self' https://api.iconify.design https://plausible.io` — `'self'` covers all game needs; the iconify origin is kept only as a fallback for any icon name the client bundle's scan misses (icons are bundled into the client JS as of v0.19.0); `https://plausible.io` receives the analytics page-view ping (checked on the production site: the script loads and the page-view event is accepted with a 202 under this policy)
- `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` — no plugins, no `<base>` hijacking, no form posts off-origin (Round 7)
- `frame-ancestors 'none'` — prevents embedding in any frame

### Accepted Risks

| Risk | Justification |
|------|---------------|
| localStorage unencrypted | Data is poker hands with fake money — no financial, personal, or health data. Encrypting adds complexity without meaningful security benefit. |
| `unsafe-inline` in CSP | Required by Vue's client-side rendering. Moving to nonce-based CSP would require SSR mode, which is a fundamental architecture change not warranted for this app. (`unsafe-eval` is no longer allowed as of Round 7.) |

## Roadmap

| Phase | Status | Focus |
|-------|--------|-------|
| **1** | Done | Visual foundation -- table, cards, chips, setup, stats panel, bet controls |
| **2** | Done | Core engine -- deck, shuffle, hand evaluator, all 9 ranks, edge cases |
| **3** | Done | Game loop -- betting rounds, side pots, all-in auto-runout, blind rotation |
| **4** | Done | Bot AI -- 27 personas (20 pro), per-persona tilt + consistency |
| **5** | Done | Stats -- session tracking, analytics, PokerStars/CSV/JSON export, replay |
| **6** | Done | Advanced AI -- combo-weighted ranges, board texture, table flow, table reads, hero adaptation, hand analysis modal |
| **6b** | Done | Career mode, Nemesis bots, exploit-probe and composite-probe CI gates |
| **7** | Done | Polish -- sound, dealing animations, chip movement |

## Future Enhancements

- **Tournament mode**: Increasing blinds on a timer, eliminations, final table
- **Multi-session history**: keep more than one session locally so the stats page's lifetime and Sessions views have data again
- **Leak finder**: Analyze hand history for patterns ("You lose 80% of hands where you call a 3-bet with KJo")
- **Bot difficulty slider**: Scale all bots between Beginner and Shark
- **Multiplayer**: WebSocket-based real players (would require a server)
- **Advanced board texture reasoning**: Blocker analysis, range narrowing by street, turn/river card categorization (scare cards, blanks)

## Influences

This project draws inspiration from the poker software, online sites, books, and broadcasts that shaped how a generation learned the game.

### Software

- **Poker Academy Pro** -- The gold standard of poker training simulators. No longer available, but its card-aware bot AI, hand analysis, and replay features set the bar for what a poker learning tool should be. This project is, in many ways, an attempt to build something in that spirit for the browser era.

### Online Poker Sites

- **PokerStars** -- The hand history text this app writes is in the PokerStars format. The look, feel, and pace of online poker as popularized by PokerStars influenced the table design, blind structure, and overall game flow.
- **Full Tilt Poker** -- Full Tilt's pro roster and the era of "learn from the pros" shaped the pro-inspired bot personas. The idea that you could sit at a table with recognizable playstyles and learn by observation comes directly from Full Tilt's DNA.
- **Doyle's Room** -- Doyle Brunson's online poker room was foundational to the bot personality system. The concept of distinct player archetypes (tight-aggressive, loose-passive, etc.) that this simulator models comes from the Brunson school of poker thinking.
- **Two Plus Two Forums** (2+2) -- The poker strategy community that shaped modern poker thinking. Chen scoring, hand range charts, pot odds math, GTO concepts, and the idea that poker can be studied systematically -- all of this lives in the 2+2 DNA. The hand analysis panel, equity calculations, and range displays in this app owe a debt to thousands of 2+2 strategy posts.

### Books

- **David Sklansky** -- *The Theory of Poker* (1987) introduced the Fundamental Theorem of Poker, pot odds, and implied odds that underpin this app's analysis engine.
- **Bill Chen & Jerrod Ankenman** -- *The Mathematics of Poker* (2006) gave us the Chen formula used throughout the hand evaluation system.
- **David Sklansky & Ed Miller** -- *No Limit Hold'em: Theory and Practice* (2006) influenced the preflop range structure and positional play.
- **Dan Harrington** -- *Harrington on Hold'em* series (2004-2006) shaped the M-ratio and short-stack push/fold logic.
- **Doyle Brunson** -- *Super/System* (1979) and *Super/System 2* (2004) defined the player archetypes that the bot persona system models.
- **David Sklansky & Mason Malmuth** -- *Hold'em Poker for Advanced Players* (1988, revised 1999) contributed the hand grouping and starting hand ranking concepts visible in the ranges tab.

### Broadcasts

- **ESPN World Series of Poker** -- The Lon McEachern and Norman Chad commentary that made poker entertaining for millions. The TV Broadcast commentary mode (Chorman Nad & Mon LeEachern) is a direct homage to their chemistry, humor, and the way they made watching poker feel like appointment television.

**A note on the online poker era:** Some of the sites listed above -- particularly Full Tilt Poker and PokerStars -- became deeply controversial. Full Tilt was shut down for defrauding players, and the entire online poker landscape was upended by Black Friday (April 15, 2011) when the DOJ seized the domains of the three largest poker sites. That era is complicated, and the controversies are real.

But before all of that, there was a time -- roughly 2003 to 2011 -- when online poker was the most exciting thing happening on the internet. Chris Moneymaker won the WSOP Main Event from a $39 satellite. Two Plus Two forums were packed with strategy threads. You could sit down at a $1/$2 table at 2 AM and play against people from around the world while reading Sklansky between hands. Norman Chad was making ex-wife jokes on ESPN and you couldn't wait for the next episode. It was a specific vibe -- nerdy, competitive, analytical, communal -- and it doesn't really exist anymore. Not in the same way.

This project is an homage to that time. The bot names that seem familiar but aren't quite right. The PokerStars hand history format. The Chen scores and pot odds and hand ranges that came from 2+2 books and forum posts. The commentary booth with two voices -- one straight, one funny. It's all from that era, filtered through memory and nostalgia.

**This app is strictly educational.** No real money. No gambling. No multiplayer. Just a single-player poker trainer built for learning and fun, inspired by a time when poker felt like it belonged to everyone.

## What Makes This Different

Most poker trainers are either too simple (random bots, no personality) or too serious (solver outputs, no fun). This one tries to be both useful and enjoyable:

- **Bots you recognize** -- 20 pro-inspired personas with distinct playstyles, range shapes, sizing personalities, tilt systems, and leaks. Phellmuth limps his "white magic" range and melts down after one lost pot. Pvey is an emotionless machine. Jellande bluffs his own grandmother.
- **Watch like TV or play like a pro** -- flip between Hero POV (serious training, cards face-down) and TV Broadcast (all cards face-up, Chorman Nad cracking jokes while Mon LeEachern calls the action). Switch mid-hand.
- **Chorman is actually smart** -- slide from pure comedy to genuine strategic analysis. "That's an overbet — very strong hand or big bluff" mixed with "I've made better decisions at 3 AM at a Waffle House."
- **Real cards, real math** -- actual hand evaluation, Monte Carlo equity, blocker-adjusted draw math, position-aware 3-bet sizing, kicker differentiation, SPR awareness, river polarization, size-aware turn and river defense, and a CI gate that fails if a scripted exploit beats the bots.
- **Review and replay** -- every hand of your session street by street on `/replay-hand`, with the pot at each street and the coach's notes; replay any of them on the felt, or paste any PokerStars hand history. Step through action by action. Pause and study.
- **Run 3,000 hands in your browser** -- the `/analysis` page simulates heads-up, 6-max, and 8-max tables with pro bots, auto-selects the most interesting hands, and lets you download the hand histories in PokerStars format.
- **Learn from every hand** -- real-time equity, pot odds (percentage vs percentage for easy comparison), draws with outs, action recommendations pinned at the top of the stats panel. Board texture analysis in the Hero commentary.
- **Zero install** -- runs in any modern browser. No download, no account, no backend. Your data stays in your browser.

## License

MIT License. See [LICENSE](LICENSE) for details.
