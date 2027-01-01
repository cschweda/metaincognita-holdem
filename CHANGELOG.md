# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **The table moves** (`app/composables/useTableMotion.ts`): dealing, bets, folds, the board and the pot, at the table and in Hand Replay. Off under reduced motion.
- `yarn probe:career-odds` (`scripts/career-odds.ts`): how often a career reaches Nosebleed or goes broke, under the game's own rules. The README's career odds are now its figures: 8% for a solid player, not 42%.

### Fixed

- The exact amount box shows cents in full (20.50, not 20.5), like the raise button.

### Changed

- **A career starts with $250**, not $150. A solid player is broke within 1,000 hands in 15% of careers instead of 37%; Nosebleed is still hard to reach (12%, from 8%). Careers in progress keep their bankroll.
- **All-ins are turned up** (`app/utils/runoutOdds.ts`, `runout` in `useGameState.ts`): once the last call is in, every live hand is face up with its chance of the pot, and the board comes slower.
- **The coach opens by the range chart**, and the chart knows the table size (`app/utils/ranges.ts`). The heads-up button opens 85%, not 42%; the re-raise rows are what the coach plays.
- **The numbers panel agrees with the coach** (`callOdds` in `app/utils/coach.ts`): a raise before the flop is priced against the hands that raise, not random ones.
- **Leaving a table mid-hand asks first** and says what stays in the pot.
- **Short windows**: the table page fits from 632 px tall, phones with the browser bars showing get one row of sizes, and otherwise the action buttons stay at the bottom of the window.
- Amounts are written in full ($1.25, $1.50) in the commentary, hand log and results, and follow the BB switch in the log and results. The first bet of a street is called a bet.
- After the hero shoves, the page no longer says "Hero is thinking" or offers advice.

- Game sounds are a little louder than the casino crowd, as they are when you stand at the table. The quieter ones (chips, clicks, buttons) no longer get lost in it.


### Added
- **Sound, with two switches in the top bar** (`app/utils/casinoAudio.ts`, `app/composables/useTableSound.ts`, `app/components/SoundSwitches.vue`, `public/audio/`). Game sounds: the shuffle and deal, blinds, calls, bets and raises, a knock for a check, the board cards, a bell on your turn, the pot being pushed, and a tune for your own net result. Casino crowd: a recorded casino floor behind the table page and Hand Replay. Both start on, each has its own switch on every page, and the choice is remembered. After you fold only raises, board cards and the pot are heard.
- **Hand review** (`app/pages/replay-hand.vue`, `app/utils/handReview.ts`, `app/components/MiniCards.vue`). The Hand Replay page now opens on the current session's hands: a plain-words title per hand, filters with counts (played, won, lost, showdowns, big pots, coach differed, starred), stars, and a street-by-street breakdown with the pot going into each street, every action, the coach's note where it differed, and who showed what. Any hand replays on the table; Prev/Next walk the filtered list. The PokerStars paste is the second tab. A **Review hand** link sits beside Deal Next Hand at the table.
- **The coach's verdict on each decision is saved with the hand** (`coach` on the hand record), so the review can show it later.
- **Steal read** (`app/utils/heroStyle.ts`): how often the hero raises when folded to on the cutoff or button, aged per chance. Above 60% the hero's raises from those seats are defended against more, however few hands they play elsewhere.
- **Short-stacked bots read the hero's style** too: under 12 big blinds the shoving range over the hero's raise is scaled by the same read.
- **The bots read the hero's style** (`app/utils/heroStyle.ts`, `app/utils/botDecision.ts`, `strategy.heroStyle` in `holdem.config.ts`). Hands played, 3-bet rate, postflop bet rate and hands shown after betting are tracked from public information over a long and a short window; where both are outside a normal band on the same side, a bot scales its answer to the hero's raise or bet (ranges up to ±25%, continue rates up to ±10%). Inside the band, against another bot's bet, or for a bot that does not know the hero yet, decisions are byte-identical. The table shows the read as a "Your image" badge.
- **Style probe and style gate** (`scripts/style-probe.ts`, `yarn probe:style`, `tests/style-probe.test.ts`). Fourteen hero styles, including four that change gears to abuse the read and two that build one image and play the other, each with the read off and on over the same cards (`pairedDecks`), plus the exploit battery with the read on. A nit gives up 2 to 4 bb/100, a solid hero nothing, and no gear-shifter beats solid play.
- **The finished hand can be studied.** With auto-deal off (the default) every seat's cards are face up after the hand, folded ones included (see-through and tagged, the hero's too), until the next deal. A larger auto-deal switch sits beside the Deal Next Hand button.
- **Two-column setup screen** with the Deal Me In button fixed to the bottom of the window.
- Dev server: `/?quickstart&demo=N&hero=maniac` autoplays a hero who raises and bets everything; `&hero=nit` follows the coach but enters a pot only when it says raise (both compiled out of production builds).
- **Coach probe and coach gate** (`scripts/coach-probe.ts`, `yarn probe:coach`, `tests/coach-probe.test.ts`). A hero who does exactly what the coach says, at the bots' table. The probes measured the bots; nothing measured the coach. The gate requires the coach to average more than +10 bb/100 over 4 seeds x 15,000 hands and never to raise a pair or less after being raised.
- **Busted bots buy back in** at practice tables (`session.botRebuyEnabled`, on by default): a starting stack at the next deal. Career mode keeps the empty seat.
- **`handStrength`** (`app/utils/handAnalysis.ts`): what the hole cards add to the board (nothing, a pair below top pair, top pair or an overpair, two pair, three of a kind or better). **`raisesFacedThisStreet`** (`app/utils/opponentRead.ts`): how often the hero has been raised on the street, read from the hand log.
- **The table page fits the window without scrolling** (`app/pages/index.vue`, `app/assets/css/main.css`, `StatsPanel.vue`, `PanelCard.vue`, the side-panel cards). In a window at least 1280 px wide and 688 px tall the page is three columns of the window's height: the table is sized by whichever of width and height runs out first, the side-panel cards are condensed, and the hand log takes the height left over. Session and Ranges moved from the bottom of the side panel to buttons in the top bar that open dialogs, and the full breakdown opens as a dialog from the Numbers card; table keys and auto-deal wait while one is open. The Result card is about half its former height. Smaller windows and phones stack and scroll as before.
- **README screenshots retaken for the new table layout** (`public/screenshot01`–`03.jpg`), and a dev-server-only warm-up to take them with: `/?quickstart&demo=30&seed=11&stop=flop` plays thirty hands at fifty times speed with the hero following the coach, then stops at the hero's turn. `&commentary=tv` picks the commentary mode. Compiled out of production builds.
- **Coach, opponent reads and a rebuilt table page** (`app/utils/coach.ts`, `app/utils/opponentRead.ts`, `app/utils/observedStats.ts`, `app/composables/useTableCoach.ts`, `app/components/CoachCard.vue`, `OpponentCard.vue`, `HandLogCard.vue`, `PanelCard.vue`, `StatsPanel.vue`, `BetControls.vue`, `PlayerSeat.vue`, `PokerTable.vue`, `app/pages/index.vue`).
  - **Opponent reads.** `observedStats` now also parses 3-bet, fold to 3-bet, flop continuation bet, fold to it, limp, and wins at showdown from the recorded action logs, and remembers the last three hands each bot showed down with what it did on the river. `opponentRead` turns those into a plain-English type, one instruction, a confidence level and up to three specific tips. A read appears from 5 hands (it used to need 10), with the headline numbers pulled toward an ordinary player until the sample is worth trusting. The "About this opponent" card follows the action to the player you are up against; clicking a name holds it there.
  - **Coach.** The recommendation now comes with a raise size, a sentence describing the spot ("One player limped in."), and a bar showing how firm it is. A bet is judged by who made it: the equity a call is measured on moves down against a player who rarely bets and up against one who raises constantly. Against a player who calls too much, one pair is bet for value and a semi-bluff is checked. A button plays the advice, raise included. Three modes: Before, After (you decide first; each decision of the hand is then compared with what the coach advised at that moment) and Off.
  - **Side panel.** The four tabs are replaced by a stack of collapsible cards that are all visible at once: result, coach, numbers (four tiles, with the full breakdown one click away), opponent, hand log, session and ranges. Which cards are collapsed is remembered.
  - **Bet controls** stay on screen for the whole hand, dimmed until your turn. The presets are blind multiples before the flop and pot fractions after it, with a stepper, a slider, an exact-amount box and a Coach size button, and the three action buttons show their hotkeys. **The presets now choose a size instead of raising at once**: the raise button, which always shows the amount, puts the chips in, and `R` raises that amount.
  - **Table.** Pause in every mode (`P`), auto-deal (`A`), deal next hand (`D`), and a $ / BB switch for every chip amount on the table. Bets sit on the felt as chips in front of each seat, a dealer button marks the button, seats carry an avatar, and the hero's cards are larger. Cards and chips are sized against the table's width rather than the window's.
  - `/?quickstart` on the dev server skips the setup screen (compiled out of production builds).
- **README accuracy pass and Known Issues section** (`README.md`) — every section re-checked against the code: a short "How It Works" overview, persona tables regenerated from `holdem.config.ts`, the preflop/postflop decision flows rewritten to the formulae in `botDecision.ts`, the debug console log documented, test counts and the project tree corrected, stale Supabase/Tauri/multi-session claims removed. A new Known Issues section lists the open engine, bot and coaching defects found in the 2026-11-11 review. No code behavior changed.
- **Plausible analytics** (`nuxt.config.ts`, `netlify.toml`) — the privacy-friendly, cookieless Plausible snippet is injected into the page head, and the Content-Security-Policy allowlists `https://plausible.io` in `script-src` and `connect-src` so the script loads and its page-view ping is not blocked. It reports page views only; no hand, bet or result data leaves the browser. The README's "no outbound calls" wording is corrected to match.
- **Composite exploit probe** (`scripts/composite-probe.ts`, `yarn probe:composite`) — a scripted hero plays Solid Sam's own SOLID baseline logic and deviates in exactly one way per run, so the delta against the untouched baseline is that one deviation's own EV. Built because the pure-degenerate battery above can't see a postflop leak on its own: a hero who jams any two cards pays so much blind tax that a real +18 bb/100 river leak vanishes inside a −300 bb/100 line. 16 cells cover this round's five fixes plus two documented residuals and two design-validation controls; `tests/composite-probe.test.ts` gates 14 of them in CI at 8 seeds × 30,000 hands per cell (adds roughly 4s to the suite's wall-clock, most of it overlapped by Vitest's file-level parallelism). This is a **secondary, coarse net**, not the primary regression guard — the deterministic static-sweep suites below hold that role, each independently shown to fail when its own fix is undone. The composite gate itself was shown (by reverting or config-neutralizing each fix) to trip cleanly for the whole 3-bet/4-bet family, `river-50`, `river-66` and the short-stack cell; three river cells moved hard in the same direction but landed inside a bound widened by their own measurement noise; the three turn cells did not respond meaningfully to an equivalent test (a multiway-dilution effect in this probe's 8-handed table, not a defect — see the test file's own header and the README Probe section). Every cell's delta carries wide, heavy right-tailed run-to-run variance even at 8 seeds × 30,000 hands — bounds were derived from four independent measurement batches per cell, not a single reading. `tests/exploit-probe.test.ts` also gained a 20bb depth (`[100, 25]` → `[100, 25, 20]`) to exercise the 12-25bb short-stack commit-rule band that neither existing depth touched.

### Changed
- **The table stands upright on a phone** (`PokerTable.vue`, `PlayerSeat.vue`, `BetControls.vue`, `getUprightSeat` in `seats.ts`). Below 640 px wide it is a tall rounded rectangle with a clear band for the board, and the top bar shrinks to icons. The oval on larger screens is unchanged.
- **Bots call flop shoves more** (`strategy.overbet.flopShoveBase`, `flopShoveShield`). Shoving every flop sound play checks made +4 to +8 bb/100 against 30bb stacks and now loses 5 to 9.
- **The big blind calls a small raise with one caller in front with its top 30% of hands** (`preflop.bbOneCallerDefend`). Its other folds in that spot were measured and are correct.
- **The coach prices all-in calls from a table of real equities** (`equityTable.ts`, generated by `scripts/equity-table.ts`) instead of a shortcut that flattered suited connectors, credits a hole pair that still plays on a paired board, and names kickers, third pairs, underpairs and double gutshots correctly.
- **Money is written one way everywhere** (`money`, `stakeLabel` in `chipFormat.ts`): "$0.25/$0.50", "$60,000". The career ladder no longer wraps on a phone.
- **Fold asks first when checking is free** (`foldPress` in `app/utils/heroInput.ts`). The first press of the button or `F` only asks; a second press folds, and a double click or held key does not count. "Pre-fold" is now "Check / fold": it checks when checking is free and folds to a bet.
- **The career climb is shorter** (`career.promoteBuyIns` in `holdem.config.ts`): moving up takes 5 buy-ins of the next stake instead of 10. A hero who follows the coach reaches Nosebleed in about 16,000 hands instead of 26,000, by simulation. Careers in progress keep their bankroll and use the new rule from the end of their next session.
- **The career gets harder at every stake** (Round 19; `app/utils/studiedPlay.ts`, `career.studied` in `holdem.config.ts`). From Medium up, bots make the coach's play for 8%, 15%, 22% and 30% of their decisions. A hero who follows the coach used to make about the same at all six stakes; now it falls from about +32 bb/100 at Micro to +12 at Nosebleed, and a merely solid player loses from High up. Practice tables are unchanged. New `yarn probe:career`.
- **Bots defend the river better** (Round 18; `app/utils/botDecision.ts`, `strategy.river` in `holdem.config.ts`). Good second pairs now call river bets more often than ace-high does, where every such hand used to call at one flat rate, and the range as a whole folds less. Betting every river with 40bb stacks earned +3.2 to +6.5 bb/100 depending on the size and now earns +0.8 to +2.6 (96 seeds at each of two tables). Big value bets earn no more than before.
- **Bots bluff the river** (Round 17; `app/utils/botDecision.ts`, `strategy.river` in `holdem.config.ts`). Their big river bets were 4 to 6% bluffs; about a quarter to a third of most of them are now. Folding every pair to them earned a solid hero +9.3 to +11.5 bb/100 and now earns +3.1 to +5.2 (96 seeds, each table size). Calling wider does not pay either, so a river bet is a real decision. Bluffs are rarer into two or more players and out of position, and Tight Tony and Calling Carl keep their reputation for not bluffing. New `call-river-pair` cells in `yarn probe:leaks`.
- **Nuxt 4.5 → 4.7, Node 22.22.2 → 22.23.4** (`package.json`, `yarn.lock`, `.nvmrc`). Nuxt 4.7 no longer depends on `@nuxt/devtools`, which removes `simple-git` and the last two critical `yarn audit` advisories (236 advisories → 125, none critical). `vitest.config.ts` uses `import.meta.dirname`.

### Security
- **45 new `yarn audit` advisories in the build and test toolchain fixed** (15 high, 20 moderate, 10 low; `package.json` resolutions, `yarn.lock`): `node-forge` 1.7.0, `ws` 8.23.4, `tar` 8.2.4, `minimatch` 11.0.33, `glob` 15.0.21 and `@isaacs/nonrecursive-glob-match` 1.1.15. `yarn audit` reports 0 across 835 packages. None of these packages ships to the browser.
- **Round 16: red/blue on the maths, the river, and the tables no gate plays** (README Audit Log; `tests/round16-audit.test.ts`, six new cells in `scripts/leak-probe.ts`). Thirteen findings: five fixed or corrected, eight open.
  - **Open: the bots' river bets are too honest.** Folding one pair or less to them earns a solid hero +9.3 to +9.9 bb/100 from heads-up to eight-handed (32 seeds each).
  - **Open: with 40bb stacks the bots fold too often to river bets** (+8.0 to +9.3 bb/100 eight-handed), and 30bb bots to a covering flop shove (+6.5 ± 1.5). The river gate plays at 100bb only.
  - **Open: the career ladder stops getting harder above the second stake**; the all-in price shortcut flatters suited connectors; the phone table is cramped; Fold is live when checking is free.
  - **Four moderate `semver` advisories** in the build and test toolchain fixed (6.3.2 and 7.8.6): `yarn audit` reports 0 across 837 packages.
  - **The README claimed `includeSubDomains; preload` on the HSTS header**; the live site sends `max-age=31536000` alone. Corrected.
  - The exploit, composite and leak tables in the README were re-measured on current code. Every exploit line still loses on every seed.
  - Checked and sound: the evaluator, chip conservation over 40,000 random hands, about 149,000 bot decisions, malformed saved data and hostile pasted hand histories.
- **Round 15: three reviewers on the engine, every bot and the coach** (README Audit Log; `tests/round15-leaks.test.ts`, `tests/leak-probe.test.ts`, `scripts/leak-probe.ts`, `yarn probe:leaks`). Twenty-four findings: nineteen fixed, four open, one accepted.
  - **Shoving any two cards beat the bots** by 50 to 190 bb/100 wherever the probes had never sat: with the hero covering shorter bots, short-handed, and eight-handed at 30 big blinds. A bot now judges a bet by the part of it it can call, and prices a call of the hero's shove by how often the hero shoves (`openJamRate`, `reJamRate` in `app/utils/heroStyle.ts`; `app/utils/rangeEquity.ts`). Those lines now lose 16 to 1,039 bb/100.
  - **A one big blind bet folded out every unpaired hand** (+19 bb/100), and the river checking range was capped at one pair (+30 for a shove into it). A price floor on folds, a checked monster 30% of the time out of position, and no bluff into a dry side pot. The composite river cells fell from +9 to +13 to between −4 and 0.
  - **The coach called a covering shove with any two cards and could fold aces before the flop**; it open-limped from every seat, folded the big blind to a min-raise, stacked off one pair against a 16x pot bet and raised draws all-in on the turn. All fixed: +43.6 ± 6.0 bb/100 at 100 big blinds (the same seeds read +24.3 before), and it wins from heads-up to eight-handed.
  - **A career session could inherit the previous table's stacks**; split pots were floored to the dollar and every bot bet rounded to it at the two smallest stakes. Fixed: pots and bets are in the table's smallest chip.
  - The coach's image rules were built, measured (−3.7 ± 3.0 bb/100) and replaced with a sentence about what the image does; the status badge now flickers on one hand in ten, not one in six (`badgeThreeBetPriorChances`).
- **Round 14: adversarial audit of the bots and the coach across hero styles** (README Audit Log; `tests/coach-short-stack.test.ts` and extended suites). Eleven findings: eight fixed, two open, one accepted.
  - **The coach had no short-stack game** and lost 9 to 12 bb/100 under 12 big blinds. It now shoves or folds there, raises or folds up to 25, and judges all-in calls on price: +1.7, +1.9 and −0.2 at 6, 8 and 10 big blinds.
  - **The coach limped the button**; it now raises a playable hand when folded to there (+26.4 → +31.3 bb/100 at 100 big blinds).
  - **The showdown read** could be weakened by more proof of light betting; **"Your image"** could say the opposite of what the bots do; the bands ignored a table that had shrunk. All three fixed.
  - **`yarn audit` reports no advisories** (was 125): patched versions pinned in `resolutions`, `vitest`, `happy-dom` and `@nuxt/ui` upgraded.
  - **The app is dark only.** Left to the device, a light-mode device got white text on the green buttons (2.2:1). The two light/dark toggles are removed.
- **Round 13: adversarial review of the open items, the hand review and the toolchain** (README Audit Log; `tests/hand-review.test.ts` and extended suites). Sixteen findings, all fixed; build-time advisories remain open (none critical).
  - **Street pots in the review included returned chips** (a $200 shove called for $80 read "Pot $280" on every later street).
  - **Banner, saved result and review title disagreed** when the hero took the main pot and two bots tied for the side pot; a bot in the same spot could tilt as if it had lost. Who won is now one function, `showdownOutcome`.
  - **The steal read** counted limped pots, reached the hero's 3-bets and postflop bets, and switched on at a single rate. It is now a pot folded to the hero, applies to the answer to the open only, and fades in between 40% and 60%.
  - **No critical `yarn audit` advisories** after the Nuxt 4.7 upgrade (236 → 125).
- **Round 12: red/blue on the style read and the table after the hand** (README Audit Log; `tests/hero-style*.test.ts`, `tests/style-probe.test.ts`, `tests/round12-table.test.ts`, 129 tests). Eleven findings.
  - **Round 11's headline numbers were three seeds and wrong**: the bots do not pay a tight hero 26 bb/100 more than a solid one; the gap is about 10. Corrected throughout.
  - **The first version of the style read could be banked**: 300 tight hands bought a read a maniac then played into (+10 bb/100). A read now needs a short and a long window to agree.
  - **`yarn audit`**: `cross-spawn` and `shell-quote` pinned to patched versions (7 critical → 2, 229 → 216 advisories). `simple-git` 4.x breaks `nuxt prepare` and stays open; none of it ships.
  - Re-verified: no unsafe HTML sinks, guarded URL and storage inputs, no dev hooks or source maps in the production build, chip conservation over 4,000 random hands.
- **Round 11: the app was played, not read** (README Audit Log; `tests/round11-assessment.test.ts`, 50 tests; `tests/coach-probe.test.ts`). Ten findings, nine fixed, one open:
  - **Following the coach lost money**: about −6 bb/100 over 90,000 hands, and it advised all-in with second pair after being raised twice. It now makes about +30 bb/100. The advice is checked against what the hand actually is and how much raising there has been: only two pair or better raises back after a raise, top pair folds to a second raise, a call with no pair needs a real draw, a small pair calls only small bets, and 3-bet and 4-bet pots are continued with the hands that want them.
  - **An uncalled bet was shown as pot and as winnings** ("Pot $1200", "+$1200" for a $692 pot). The unmatched part now goes back to the bettor when betting is over.
  - **The table emptied**: bots did not rebuy and four of five could be broke inside eighty hands. They buy back in.
  - **Display**: negative money read "$-346"; "1 opponents"; the opponent's read was cut off; thinking notes reached the hero's seat; the hand log could leave the screen.
  - **Open:** the bots pay off a tight, value-heavy hero (about +30 bb/100 for the fixed coach against +4 for their own baseline).
- **Round 10 red/blue audit of the coach, the opponent reads and the table page** (README Audit Log; `tests/round10-audit.test.ts`, 25 tests). Twelve findings, each reproduced before it was logged; eleven closed.
  - **The coach's advice changed between looks at the same spot.** The equity simulation ran unseeded each time the pot changed: the number moved by 6 to 9 points and the advice flipped in up to 15 of 60 looks. It is now seeded from the hero's cards, the board and the number of opponents.
  - **A key pressed in a dialog played the hand underneath.** `F` in the bot profile folded the hand; auto-deal dealt under it. Table keys and auto-deal now wait for the dialog.
  - **A raise was offered and advised when nobody could answer it**, and `R` with a stack no bigger than the bet was logged as an all-in raise. `heroCanRaise` now covers both.
  - **Plays against a player who calls a lot fired in multiway pots.** They are now for a pot against that player alone.
  - **A shown hand that only played the board was read as a made hand.** 3-2 on K-K-7-4-9 is now a bluff.
  - **A hero who took a bot's name wrote that bot's stats.** Seat names are made distinct and log-safe when a table starts (`app/utils/seatNames.ts`).
  - **A tampered hand record in localStorage broke the side panel.**
  - **Face-down cards carried their rank and suit as hidden text**, which a screen reader read out. A card's face is rendered only while it is face up.
  - **Accessibility.** The page now declares its language, has a `main` landmark and a heading, and the table page's 30 WCAG AA contrast failures are fixed.
  - **Open:** `yarn audit` reports 229 advisories in build-time packages under `nuxt` and `@nuxt/ui`. None of them runs on the deployed static site.

### Fixed
- **Equity counted a tie as half the pot however many players shared it** (`app/utils/handAnalysis.ts`). A royal flush on the board against seven opponents read 50%; it is 12.5%. Ace-three on Q-Q-Q-9-9 against three read 40%; it is 20%. The panel, the coach, the commentary and the hand replay all use the corrected figure. The coach's results do not change (−0.3 ± 0.8 bb/100, 24 seeds on identical cards).
- **"Dom Twan loose and aggressive, so this bet..."** (`app/utils/coach.ts`): the coach's notes about an opponent are whole sentences now.
- **The blind-stealer was paid by the style read** (+1.6 bb/100): it plays few hands, so it read tight. With the steal read it now loses 1.2 bb/100 more with the read on than off.
- **A hero who won only a side pot was told "YOU LOSE"**, and a tied or separate side pot's winner was not marked. Anyone paid from any pot is now marked with their own amount; the banner reads YOU WON A POT when the hand still lost money overall.
- **A timeout fold was not counted** in the hero's style.
- **A split pot was shown as a loss** when the odd chip made the shares unequal ("YOU LOSE", "wins on kicker" on a board both players played). `awardPots` now reports who shares each pot and both table pages use it; the banner reads SPLIT POT.
- **Coach probe figures corrected** (README): eight seeds x 40,000 hands instead of three x 30,000. The coach lost 11.7 bb/100 before the December fix (not 5.8) and makes about +26 now; a solid baseline hero makes about +15 (not +4).
- **The table changed size between bets in the fitted layout** (`app/pages/index.vue`). The table takes the height left above the status line and the bet controls, and those were minimum heights: one row of sizing buttons or two, the deal button, a bot's thinking notes each gave a different height, so the table shrank and grew as the hand went on. Both rows now have an exact height in the fitted layout (3.25 rem and 10 rem) and their content is anchored to the bottom, so the table and the Fold / Call / Raise buttons stay where they are.
- **The page crashed when opened over plain HTTP at a network address** (`app/utils/newId.ts`, `app/composables/useSessionStats.ts`, `app/pages/stats.vue`) with "crypto.randomUUID is not a function". `crypto.randomUUID` exists only in a secure context (HTTPS or localhost), so the dev server reached from another computer on the LAN had no way to create a session. Session ids now come from `newId()`, which builds the same v4 UUID from `crypto.getRandomValues` when `randomUUID` is missing. The stats page's copy button, which had the same dependency on the clipboard API, falls back to a temporary text area. The deployed site is HTTPS and was not affected. Pinned by `tests/new-id.test.ts`.
- **Pre-merge batch** (`app/utils/bettingEngine.ts`, `app/utils/heroInput.ts`, `app/components/BetControls.vue`, `app/utils/devHandLog.ts`, `app/pages/index.vue`, `app/composables/useStatsData.ts`, `app/utils/pokerStarsExport.ts`).
  - **The ¼ / ½ / ¾ / Pot buttons were not pot fractions when facing a bet.** They sized the raise-to total as a fraction of the pot on the table, so "Pot" over a bet was well short of a pot-size raise. They now call first and raise by the fraction of the pot after the call (`potFractionRaiseTo`); the default raise size and the R key use the same rule.
  - **A hand abandoned on the inactivity timeout made its whole pot disappear.** The hero's chips were booked as a fold, but the bots' chips in that pot went nowhere. The hand is now finished: the hero folds and the pot goes to whoever is left, run out to a showdown if more than one bot remains.
  - **Two short all-ins that together make a full raise did not reopen the betting.** The engine tracks the level of the last full bet (`fullBetLevel`); short all-ins stack on it and reopen the action once they add up to a full raise.
  - **The debug hand log printed to every visitor's console.** It is now opt-in: `holdemLog('on')` in the console turns it on for that browser. Finished hands are still kept in memory, so `holdemHands()` works without it.
  - **The Hands tab listed the oldest hand first** while Recent Hands listed the newest first.
  - **Export showdowns showed every hand and had no kicker qualifiers.** Showdown now follows PokerStars' order (last river aggressor first, else first live player left of the button; side pots settled highest first), a beaten hand writes `mucks hand` unless the betting ended all-in, and descriptions carry the qualifier PokerStars adds when two shown hands share a name (`- Ace kicker`, `- lower kicker`). The rules were derived from about 420 genuine PokerStars hand histories in open-source parser test suites; they reproduce 785 of 787 shown-hand descriptions there. Unconfirmed for lack of samples: qualifiers on same-named flushes and quads, and straight-flush wording.

  Probes on the final code (8 seeds × 30,000 hands): all 9 battery strategies lose at 100bb and 25bb (closest: nit-value −9.4 and −7.7); `pf-exploit` at 24bb reads −0.4 against its baseline; all 17 gated composite cells are inside their bounds. `river-33` on 96 seeds reads +9.3 ± 1.2 with the creative plays on and +6.4 ± 1.2 with them off — a 1.7-standard-error difference that the larger river size does not show (+5.6 ± 1.2 vs +5.2 ± 1.4), so the creative plays are left as they are.
- **The items the 2026-11-11 review left open** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.creative`, `app/utils/botConfig.ts`, `app/pages/index.vue`, `app/pages/replay.vue`, `app/pages/stats.vue`, commentary, `HandAnalysisModal.vue`, `replay-hand.vue`, `tests/composite-probe.test.ts`).
  - **`creativeFreq` changed nothing.** Every persona carried it, tilt raised it and the configurator had a slider for it, but no decision read it. It now buys two plays: trips or better on a board that is not wet is sometimes checked on the flop or turn (`creativeFreq × 1.5`), and a suited hand up to ten percentile points outside the first-in opening range is sometimes opened anyway (`creativeFreq × 2`). Both probes re-run: all 9 battery strategies lose (nit-value −6.8 at 100bb, −7.6 at 25bb over 8 seeds × 30,000 hands) and the gated composite cells stay inside their bounds.
  - **`/replay` looked opponents up by display name,** so a renamed bot, or one whose sliders had been moved, was replayed as somebody else. Hand records now store each bot's preset, plus its strategy numbers when they differ from the preset, and `/replay` seats that opponent. Older records fall back to the name.
  - **Recorded hands stored end-of-hand stacks** (with the pot added a second time for the winner) in a field documented as the stack at the deal. They now store the stack at the deal, and `/replay` starts from it instead of giving everyone 100bb.
  - **TV commentary, the Hand Analysis modal and `/replay-hand` still counted the board's own draws as a player's outs.** Every caller now counts only draws a hole card takes part in.
  - **The stats page said "Lifetime"** for the one stored session.
  - **`session.autoSaveIntervalMs`** was read by nothing and is removed.
  - **The hand-history export was not PokerStars format.** `app/utils/pokerStarsExport.ts` is rewritten to produce PokerStars cash-game text: `($1/$2 USD)` header with an Eastern-time date and a stable numeric hand number, seats with stacks at the deal, `Dealt to` for the hero only, `bets` / `raises $X to $Y` / `and is all-in`, `Uncalled bet ($X) returned to …`, a showdown section only when there is one (with hand descriptions), one `collected` line per winner per pot with main and side pots itemised, and a full summary. The importer round-trips it (uncalled bets, side-pot collections, blind posts), `/replay-hand` gives uncalled bets back, and hand records now carry the time, blinds and button. Checked structurally and by export → import round trip over 900 simulated hands; it has not been loaded into a commercial tracker. Not covered: kicker suffixes on hand descriptions, and `mucks hand` (every showdown hand is shown).
  - **A timed-out hand was recorded without its players.**
  - **The composite gate's tightest cell was measured on too few seeds.** `prem3bet-25-fj` (bound 4) has a standard error of about 4 on 8 seeds and read +5.9 there while its 32-seed value was +1.6 ± 1.9. The gate now measures that cell on 32 seeds.
- **Five engine defects that moved chips wrongly** (`app/utils/sidePots.ts`, `app/utils/bettingEngine.ts`, `app/utils/seats.ts`, `app/composables/useGameEngine.ts`, `app/composables/useGameState.ts`, `app/components/BetControls.vue`, `app/pages/index.vue`) — found in the 2026-11-11 whole-app review, each reproduced before it was fixed and pinned by `tests/engine-chip-integrity.test.ts` (18 tests).
  - **Folded players' chips vanished at showdown.** `calculateSidePots` sized each pot from the players who had invested at least the live players' level, so a folder who put in less was not counted: two players all-in for 100 plus a folded 2-chip blind paid out 200 of 202. Every contributor now pays into each slice up to what they invested, and dead money above the highest live level joins the last pot. Both simulators and both probes share this code; the composite probe's baseline moved from about −2.8 to about +8.6 bb/100 on this fix alone, because the whole table had been losing chips to nowhere at every showdown.
  - **An all-in was not answered when only one opponent had chips left.** The "nobody left to bet" shortcut in the live `runBettingRound` also ran on resume, while that opponent still owed a call: heads-up, a hero shove was never called or folded, the board ran out and the uncalled chips came back. Who acts on a fresh street is now decided once, by `startBettingRound` in the shared engine (nobody, when at most one player can act and owes nothing to an all-in).
  - **A short all-in raise never had to be called.** A bets 100, B calls, C is all-in for 150: A and B saw the showdown for 100. Players who already acted are now put back on the clock for the difference, call-or-fold only (`raiseClosed`); the Raise controls are hidden for a hero in that spot.
  - **Busted bots kept their seat.** They stayed in the position rotation with a refilled phantom stack and could post a blind. Busted seats now leave the rotation — no button, blind, cards or chips — and positions are laid out for the players still in (`assignLivePositions`, `nextLiveSeat`). When every bot is out, the table says so instead of dealing to nobody.
  - **The All-In button left chips behind.** It sent the remaining stack as a raise-to total, so a big blind with 2 posted and 198 behind raised to 198 and kept 2.

  The probe gate's two noisiest samples were lengthened rather than re-seeded: nit-value now runs 20,000 hands (true rate about −9 bb/100 over 8 seeds × 30k both before and after; one 5,000-hand seed read +10.8 once the RNG stream shifted) and the table-read calibration 12,000.
- **Bots stacked off to any big overbet, read a board pair as their own pair, and took position from the seat label** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.overbet`/`strategy.heroRead`/`strategy.posShift`/`strategy.preflop`, `app/utils/heroModel.ts`, `app/pages/index.vue`, `app/pages/replay.vue`, simulators and probes) — also from the 2026-11-11 review; pinned by `tests/bot-leak-fixes.test.ts` (25 static frequency tests) and three new composite-probe cells.
  - **Overbets read as pot commitment.** Stack-to-pot ratio counted the bet being faced as pot, so a 10x-pot shove gave an "SPR" under 1 and triggered the auto-commit: top pair called a 16x-pot shove every time on the flop and turn, and two pair or better never folded on any board. A hero who shoved the flop or turn with two pair or better won **+18.5 bb/100** over the solid baseline. SPR is now measured against the pot before the bet; the flop gets a size-anchored defense above a pot-size bet (the turn and river already had one); two pair mixes folds above 1.5x pot; trips and better never fold to size alone. The same cell now reads −6 to −12 bb/100, and its opposite-direction control (`air-jam-flop`: shove any two cards on every flop the baseline checks) loses 13–18.
  - **A paired board turned air into "a pair".** One-pair scoring did not check whose pair it was: 3-2 on K-K-7-4-9 called a pot-size river bet 48% of the time and never bluffed. A pair that sits on the board now leaves the hand ranked by its top card (ace-high down to ten-high are bluff-catchers, the rest is air).
  - **Made hands ignored four-flush and four-straight boards.** A set on 7-8-9-T-2 with four clubs was a monster that never folded, as was a 3-high flush on a four-flush board. Two pair, trips, sets and straights are now discounted on a four-flush board, two pair and trips on a four-straight board, and a one-card flush by how many higher cards of the suit are still out.
  - **Postflop position came from the seat label.** Button and cutoff always counted as in position and every other seat as out, whoever was left. Position is now whether the bot acts last among the players who can still act (`actsLastPostflop`).
  - **The live table never told a bot it had checked earlier on the street,** so the check-raise boost the simulators and probes exercise did not fire in real play.
  - **The read on the hero steered every pot.** It applied in hands the hero had folded, and the bet-sizing tell applied to bets made by other bots. Both are now scoped to the hero. Fold-to-c-bet, tracked but unused, now moves a preflop raiser's air c-bet rate once the hero has faced six c-bets, and the scouting report says so.
  - **Kings folded to a 100bb open jam** (only aces continued). KK+ now always continue.
  - **Opening ranges were nearly flat across positions** (Solid Sam: 19% under the gun, 30% on the button). The positional shifts are steeper: the button opens more than 15 points wider than under the gun. The shift used to apply to every preflop decision, so on its own this had the button calling big 3-bets lighter too (composite `prem3bet-25-fj` went from −9.0 ± 2.4 to +1.6 ± 1.9 over 32 seeds × 30,000 hands); facing a 3-bet or more only half of it now applies (`strategy.posShiftVsReraise`), which reads −2.6 ± 1.8.
  - **Bots counted draws they did not hold.** With four clubs on the board and none in hand, a bot had a "flush draw" and called every half-pot turn bet. Only draws one of its own cards takes part in count now.
  - **Renamed bots lost their persona's misplay rate and tilt multiplier** (looked up by display name), and `/replay` rebuilt opponents from a cut-down profile with no misplays.

  Balance: all 17 gated composite cells inside their bounds (8 seeds × 30,000 hands), including the new `value-jam-ft`, `air-jam-flop` and `3bet-light` (3-bet any two cards light: −107); all 9 exploit-probe strategies lose at 100bb and 25bb over 8 seeds × 30,000 hands (closest: nit-value −8.4 and −8.3). The river-bet cells read as they did after Round 8 on a 32-seed sample (river-33 +6.7 ± 1.8, river-66 +2.2 ± 1.6, river-100 +3.6 ± 2.2, river-value-150 +4.9 ± 2.0).
- **Coaching, stats and input defects** (`app/utils/handAnalysis.ts`, `app/utils/ranges.ts`, `app/utils/heroInput.ts`, `app/utils/heroRecord.ts`, `app/utils/careerRules.ts`, `app/utils/devHandLog.ts`, `app/utils/pokerStarsParser.ts`, `app/composables/useSessionStats.ts`, `app/composables/useStatsData.ts`, `app/components/StatsPanel.vue`, `app/pages/index.vue`, `app/pages/stats.vue`) — the rest of the 2026-11-11 review.
  - **Preflop advice ignored the action** (7-2 offsuit in the big blind with a free check said FOLD). With nothing to call the advice is never a fold, and it knows whether the pot has been raised.
  - **Postflop advice compared the hand with random cards even when facing a bet.** Facing a bet, equity is discounted by bet size (`equityVsBettingRange`) for the recommendation, the pot-odds verdict and EV; the raw figure is still shown.
  - **Pot odds were not capped at the hero's stack.**
  - **Outs counted draws the board held by itself, missed full-house outs with trips (K5 on K-K-9 is 7, not 4), and called QQ on J-7-2 "top pair".**
  - **Range chart percentages were a share of the 169 hand classes, not of the 1,326 combos,** and the descriptions were hand-written text that contradicted the lit cells. Both now come from the same hand list.
  - **A queued "Pre-call" called any amount.** It now holds the price it was queued at and is dropped if the price changes.
  - **F / C / R fired with Cmd, Ctrl or Alt held** (Cmd+R raised instead of reloading).
  - **Per-hand profit was not net profit** (whole pot on a win, zero on a fold, minus the whole pot on a loss). It is now the change in the hero's stack, so folds cost what was invested, split pots are partial and the hands add up to the session total. The post-hand result panel uses the same figure.
  - **Stats page:** deleting two hands in a row removed the wrong one (stale indexes); the Sessions tab was never filled; Recent Hands showed the oldest 20 and the profit timeline ran backwards; hands deleted there came back when the cached game page saved its next hand; copy said the data lived in "the cloud".
  - **A big-blind walk counted as the hero voluntarily entering the pot** (as did checking the big-blind option), which fed the bots' read of the hero's VPIP.
  - **Career mode's showdown-row "Buy More Chips" gave a free stack** without debiting the bankroll. A felted career hero now settles through "Back to Career".
  - **A timed-out hand was never recorded,** so the chips left in its pot turned up in the next hand's result. It is booked as a fold.
  - **The per-decision console log printed bot hole cards during live hands.** It prints `--` for everyone but the hero; the end-of-hand dump is unchanged.
  - **"PokerStars format" export was not PokerStars format.** It is now labelled PokerStars-style text and the tracker-compatibility claims are gone; the importer accepts the real `($1/$2 USD)` header. The differences are listed in `app/utils/pokerStarsExport.ts`.
  - Removed a stale Supabase comment and the unused `storage` block from `holdem.config.ts`.
- **A bot could bet its whole stack off as a pure bluff and not know it had, and out of position the river could not tell the blinds from the button** (`app/utils/botDecision.ts`, `app/pages/index.vue`, `holdem.config.ts` `strategy.postflop`/`strategy.river`) — found from a single reported hand: Ihil Pvey (`tiltMultiplier: 0.3`, the "almost untiltable" persona) led the river for 88% of a 17bb stack with king-high from the small blind on `3h 4s 8s Th 7d`, sat down behind $4, and wore a FULL TILT badge while doing it. Four independent defects, each measured before and after:
  - **Postflop bet sizes never consulted the stack.** `sizedBet`/`maybeOverbet` return a pot fraction, and `applyCommitRule` — which already promotes a committing raise to an all-in — was wired only into `decidePreflopAction`. In the reported spot 87.7% of river bluffs either overflowed the stack (13.8%, silently clamped by the betting engine) or left 1–5bb of unplayable dust behind (73.9%); a stub like that buys no more fold equity than a smaller bet and no more than the shove, and cannot threaten a later street. `applyPostflopCommitRule` now wraps the whole postflop path and promotes a bet to all-in when the leftover is dust — under a quarter of the pot the bet creates **and** under 6bb outright. Both tests are needed: the ratio alone shoved a half-pot turn bet that left 30bb behind in a 3-bet pot, reopening the `prem3bet-25-fj` composite cell at +6.1 bb/100 against its bound of 4; a BB floor alone would shove 6bb into a pot of 3.
  - **The river ignored position.** `ipAggBoost` (1.25 IP / 0.85 OOP) reached the c-bet, turn-barrel and river-barrel branches but not the river block that catches every bot that didn't bet the turn — which, because all three river branches return before the IP/OOP probe section, is the only place a river bluff can come from for such a bot. Measured at 40,000 seeded decisions in the reported spot, an SB lead and a BTN bet fired at byte-identical 9.24%. Now 6.27% SB against 9.22% BTN (0.68x) for Ihil Pvey, and the same discount holds for all 27 personas.
  - **The river ignored the board.** The same block had no texture or scare-card read, so it bluffed a straight-completing river as though the card had not come. The `riverBluffBoost`/`riverScareCard` computation is now hoisted out of the barrel branch and shared by both.
  - **A lead into the preflop aggressor took no donk discount.** On the flop and turn an OOP lead runs at 0.18 where the in-position probe runs at 0.40; the river had no equivalent, so a bot led it into the raiser as often as it bet in position. Personas carrying an explicit `donkBetFreq` lead at their own rate; a pro (`donkBetFreq: 0`, which in this engine means "use the rare fallback", not "never") now takes a `proDonkMod` of 0.45.
  - **The tilt badge reported a number no bot plays at.** `updateTilt` pins `severity` to 1.0 on a big-pot loss regardless of `tiltMultiplier`, and `PlayerSeat` rendered that raw value — so Ihil Pvey read FULL TILT while `applyTilt` was scaling him to 0.3. New `effectiveTiltSeverity(tilt, multiplier)` returns what the bot actually plays at, `applyTilt` routes through it so the two cannot drift, and the table binds the badge to it. Behavior is unchanged; only the label was wrong. The underlying separation was already correct and is now gated: on full tilt from the SB, Ihil Pvey's stack-off-with-air moves +1.07pp where Mike the Mouth moves +9.64pp and Hill Phellmuth +8.77pp.

  Balance: full suite 1132 tests / 53 files green, all 16 composite cells inside their bounds (the first cut of the commit rule tripped two and is guarded by its own regression test), and all 9 exploit-probe strategies still lose. Suites `tests/river-bluff-discipline.test.ts` (10 gates, 9 of which fail against the pre-fix engine) and `tests/position-commit-discipline.test.ts` (56 gates across every persona; 28 fail pre-fix).
- **The `--- DEAL ---` log labelled every hand with the previous hand's positions** (`app/pages/index.vue`) — `dealNewHand` wrote the deal log and then advanced the button, but the blinds and every bot decision run *after* that advance, so the log was one seat behind the hand it described. Surfaced by the per-hand console dump below, whose own seat table (built at hand end, from the advanced button) disagreed with it; the chip flow settled which was right — a player the deal log called UTG had posted exactly the big blind and folded. The button now advances before anything reads `positions`. Play was always correct; the log was not, and it feeds the in-app replay view and the PokerStars export as well as the console.
- **Per-decision console log** (`app/utils/devHandLog.ts`, `app/composables/useGameEngine.ts`) — one line per decision from every player, hero included, printed as it happens: street, position, hole cards, visible board, stack in bb, pot, SPR, amount to call with its pot odds, and the action taken with the share of stack and pot it commits. Anything that commits half a stack or more, goes all-in, or leaves under 6bb behind is flagged with `>>>` so a weird shove is findable by eye or by grep. Hooked into `applyAction`, the single choke point every seat's every action already funnels through. This does print a bot's hole cards while the hand is still live — unavoidable if the line is to explain the decision, and the reason this is a debugging build rather than a shipping one.
- **Per-hand console log** (`app/utils/devHandLog.ts`, `app/pages/index.vue`) — temporary debugging aid that prints one collapsed console group per hand: every seat's position, hole cards, stack in bb, invested, result, and both raw and effective tilt, followed by the full action line from deal to river. Called only from the hand-end handler, after the hand is decided, so an open console cannot be used to play the hand in front of you. Prints one flat `console.log` per hand as a single plain string — the first cut used `console.groupCollapsed` + `console.table`, which collapses to a line that is easy to miss among boot noise and, worse, cannot be copied out, since a console table is a rendered widget rather than text. It was also gated behind `import.meta.dev`, which deleted it from exactly the built artifact the game is normally played on. It now runs in every build, and a boot banner names itself on load so its absence immediately identifies a stale build. Console helpers: `holdemHands(n)` returns the last n hands as one pasteable string, `holdemCopy(n)` puts them on the clipboard, `holdemLog('off')` stops it without a rebuild. Visible to anyone who opens a console on a public deploy — delete the file and its two call sites before that matters. Verified in a live browser session across several hands, not by inspection.
- **River defense ignored bet size** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.river`) — continuation on the river was a flat rate (roughly 46/46/45% against a 1/3-pot, pot-sized and 1.5x-pot bet, by static sweep) against a true minimum-defense frequency running from ~75% down to ~40% over that range, and unpaired hands / busted draws kept flop-style equity credit that only makes sense with cards still to come, so bluffs almost never fired (~95% of river bets were value). Continuation is now anchored to a locally-computed river true-defense frequency, split across multiway defenders and scaled by where the hand sits in its class; an unpaired hand or busted draw is scored as air on the river, so bluffs fire at the persona's configured rate (capped at 35%). Static sweep after: 1/3, pot and 1.5x pot now grade properly instead of sitting flat. Composite probe (8 seeds × 30,000 hands, 4 batches): the family moved from a pre-fix range of roughly +14 to +19 bb/100 down to roughly +3 to +14 at final code; `river-50`/`river-66` demonstrably trip their own CI bound on revert (proving the gate catches a regression here), while the rest of the family responded the same direction but stayed under bounds widened by their own noise. Two of these remain documented residuals rather than closed leaks, even at final settings: defense against a half-pot bet (`river-50`, still roughly +6 to +14) and the river value-overbet (`river-value-150`, down from +14.1 to roughly +5 to +11). Suite `tests/river-defense.test.ts`.
- **Short stacks played pure push/fold from 25bb down, and reused the shove range as the shove-calling range** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.preflop`) — any raise below 25bb was itself a full shove or fold (bots never rebuy, so one lost pot ended a bot's normal short-stacked play for the rest of the session), and the reraise-jam defense floor, tuned for deep-stacked jams, saturated at a flat ~4% continue range from ~20bb down to the shove threshold. At 24bb, bots open-shoved 25.4% of hands and never raised normally. Push/fold now starts at 12bb; from 12bb to 25bb normal preflop logic runs with a commitment rule (a raise costing 40%+ of the stack is promoted to all-in), and jam-calling ranges widen continuously as the jam gets shorter, applying to both open-jams and reraise-jams. At 24bb, bots now never open-shove and raise normally 33.2% of the time. Composite probe: `pf-exploit`@24bb trips its CI bound when `pushFoldBB` is reverted to 25 (reproduces +8.97 bb/100 against a bound of 6); pre-fix it measured roughly +22.9, final code roughly −2.6 to +0.3. `nit-value`, the standing short-stack knife-edge, moved from a worst-case +9.5 bb/100 (24bb) to solidly negative at every depth. Suite `tests/short-stack.test.ts`.
- **Defense against a 3-bet or 4-bet didn't scale with its size** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.preflop`) — the value/bluff 4-bet frequencies and both flat-call rates were identical whether the re-raise was 7.5bb or 60bb, so 3-betting a premium huge was free money once past the open-sizing defense. A continuous penalty now shrinks all three past a reference size (9bb for 3-bets, 25bb for 4-bets, or a multiple of the bot's own prior bet, whichever is larger) — unpenalized at or below the reference. Static sweep: continue rate vs a re-raise at 9/25/60bb moved from a flat ~19% to 19.1/12.6/2.4%. Composite probe: all three re-raise cells (`prem3bet-25-fj`, `prem3bet-50-fj`, `wide5-3bet-50-fj`) have negative canonical readings and each demonstrably trips its own CI bound on revert (e.g. `wide5-3bet-50-fj` reproduces +16.90 bb/100 against a bound of 2); pre-fix they measured roughly +5.3 to +16.2, and across four measurement batches per cell final code ranges roughly −16.5 to +1.0 across the family — comfortably negative in most readings, occasionally touching just positive for `prem3bet-50-fj` under the same heavy-tailed noise the river fix above discusses. One discontinuity is documented, not fixed: the size-penalty formula hands off to an older, separate jam-floor rule at the jam threshold; a probe cell built to target that exact seam (`reraise-cliff-bluff`) reads roughly −255 to −244 bb/100 — confirmed catastrophically unprofitable to exploit, but the seam itself remains. Suite `tests/reraise-size.test.ts`.
- **Big blind defense against a small open ignored its own pot odds** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.preflop`) — the BB is already 1bb in the pot, so a 2-3bb open lays it better than 3:1, but the flat-call range didn't know it; static sweep measured 14.26% defense against a 2.5bb open (multiway). A BB-only multiplier now widens the flat-call range against opens at or below 3bb, fading out linearly by 6bb, moving defense to 22.99% against the same 2.5bb open. A review round found the first version also stacked on top of the already-wide heads-up branch, pushing the defend frequency past 100% for several loose personas (Loose Lucy, Bean-Robert Jellande and Wild Wendy folded 0% of hands heads-up); heads-up is now excluded (already wide by design) and a hard ceiling (0.90) backstops any future constant change. Suite `tests/reraise-size.test.ts`.
- **Turn defense had the same size-blindness the river had, found once the river was fixed** (`app/utils/botDecision.ts`, `holdem.config.ts` `strategy.turn`) — top-pair-class continuation was flat regardless of bet size (68.7/68.9/66.1% by static sweep against a 1/3-pot, pot-sized and 1.5x-pot bet); with preflop continuing widened elsewhere this round, a hero betting a third of pot on both the turn and river whenever checked to became the single largest number in the composite battery (roughly +11.9 bb/100 — a mid-round reading of +19.0 did not reproduce; it was taken while the BB-defense fix above's first version, later corrected, was still active and had itself been widening BB calling ranges enough to let more hands reach the turn and river than final code does — turn itself was unfixed in both readings). Turn continuation is now anchored to the same true-defense-frequency mechanism as the river, with wider floors (a card is still to come). Static sweep after: top-pair defense against 1/3, pot and 1.5x pot now grades 90.5/61.7/47.7% instead of sitting flat. The composite probe's isolated turn cells (`turn-33`, `turn-river-33`, `turn-value-150`) did not demonstrate a trip under an equivalent neutralization test — `tests/turn-defense.test.ts`'s static sweep, not the composite gate, is this fix's real regression guard (see Added, above). One residual is documented, not closed: the shipped turn constants are deliberately wider than the river's own vetted ones, and the value-direction check (`turn-value-150`) reads roughly +0.8 to +14.6 bb/100 across four measurement batches. Suite `tests/turn-defense.test.ts`.
- **Preset switch in the bot configurator could inherit the previous persona's betting tendencies** (`app/components/SetupScreen.vue`) — `applyPreset` copied only 7 of a bot's 12 strategy fields, so switching a seat away from, say, Calling Carl (`donkBetFreq: 0.22`, `limpFreq: 0.65`) to a pro left those fields attached to the new persona; `generateDefaultBots` had the correct mapping but as a second, separately-drifting copy. Both call sites now share one `botStrategyFromPreset` (`app/utils/botConfig.ts`), which assigns every field unconditionally — `undefined` included, for a field the new preset doesn't define — so a switch can no longer leak a stale value. Suite `tests/bot-config.test.ts`.
- **Hero session read broke on a name-sharing bot** (`app/pages/index.vue`) — VPIP, fold-to-3-bet, fold-to-c-bet and aggression were derived by scanning the hand log with `line.includes(heroName)`, so a hero named e.g. "Sam" absorbed every "Solid Sam …" line; the same substring test drove the bots' tilt-`participated` flag, and a hero named e.g. "Wild" or "Mike" would have absorbed a longer bot name the other direction ("Wild Wendy", "Mike the Mouth"). `actedInLine` (`app/utils/heroRecord.ts`) now anchors on the actor at the start of the line, immediately followed by one of the engine's five action verbs, closing both collision directions; the setup screen also rejects a blank or whitespace-only hero name, falling back to the configured default. Suite `tests/hero-record.test.ts`.
- **Every GitHub repository link pointed at the wrong, 404ing repo, and 20 changelog versions had no link at all** (`CHANGELOG.md`, `app/pages/index.vue`, `package.json`) — 21 links (20 in this changelog's own version headings, 1 in the in-app GitHub footer) were templated from the project's old name, `cschweda/holdem-simulator`; the real remote is `cschweda/metaincognita-holdem`. Fixed everywhere, `package.json` now declares `repository`, and 20 previously-undefined version headings (0.11.1 through 0.19.0) got their compare-link definitions. Suite `tests/links.test.ts`.

### Removed
- **`sessionMemory.shortStackThreshold`** — dead config field, superseded by `strategy.preflop.pushFoldBB` / `shortStackCeilingBB` (see Fixed, short stacks); nothing read it, and its pinning test is gone with it.

### Documentation
- README: Preflop/Postflop Decision Flow sections updated for the short-stack, re-raise-size and blind-defense changes above; the Exploit Probe section's results table refreshed to this round's own 8 seeds × 30,000-hand protocol, and a new Composite Probe section added with the per-cell before/after table. Security → Audit Log gained a Round 8 entry. Test counts refreshed: 983 tests / 43 files → 1,132 tests / 53 files.

## [0.20.0] - 2026-09-03

### Added
- **Multi-seat exploit probe** — `runStrategy(..., heroSeats)` and a sixth CLI argument seat several copies of a strategy (the pro lineup fills the rest; bb/100 is per seat), because one hero cannot make an eight-handed table abnormal. Two new gate cells at 100bb: four calling stations (the station read fires in most windows; −669 bb/100 per seat) and four fit-or-fold seats (−563). The sweep is also what retired the weak-tight read.
- **Table reads** — bots notice a calling-station table (check-heavy, everything reaches showdown) and value-bet the river thinner (×1.4) and bluff-raise it less (×0.3). Public signals only, over a rolling 30-hand window (`app/utils/tableReads.ts`); thresholds calibrated outside a normal pro table's range and gated behind `minFlops`; bounded multipliers in `config.strategy.tableReads`. The live engine, both simulators and the exploit probe feed the same tracker, so the read is measured end to end in CI (`station` −1,080 → −1,142 bb/100 at 100bb). A second "weak-tight" read (probe bets ×1.25) was built and removed the same day after multi-seat probe runs showed it can never fire at a realistic table. Replaces the dead "opponent reads" plumbing removed earlier in Round 7.
- **Browser simulator test** (`tests/simulate-browser.test.ts`) — the `/analysis` simulator relied on a Nuxt auto-import for `chenScore` and could not load under vitest or vite-node, leaving it the only table-read consumer with no automated coverage. Explicit import; the new suite runs a seeded 40-hand session end to end and pins seed determinism.
- **Wider CI exploit-probe gate** — two new degenerate hero strategies from the Round 7 red-team, `steal-fold` (open CO/BTN any two, fold to 3-bets, one c-bet) and `donk-33` (call opens, bet ⅓ pot whenever checked to), the two that came closest to break-even; and the whole battery now also runs at 25bb (`runStrategy(..., depthBB)`, `yarn probe all 10000 <seed> 25`), since short stacks change the jam/call maths and the gate only ever measured 100bb. The scripted hero can now see the street-sliced board, its position and whether it was the preflop raiser. All nine strategies lose at both depths (fit-or-fold added with table reads).
- **Round 6 security audit** — whole-app red/blue sweep (hidden-information fairness, injection/persistence, resource lifecycle) covering the post-Round-5 code: career mode, Nemesis, and the keep-alive game page. Ten findings — six fixed in-round (see Fixed below), both remaining Round 6 findings were closed in this release (the thinking-insight pill is gated behind the study toggle, and the static analysis report is gone), two accepted (career refresh-refund, client-side card visibility). Full log in README → Security → Audit Log. New suites: `tests/information-hygiene.test.ts` (bots can never see future streets) and `tests/persistence-guards.test.ts` (hostile localStorage); the vitest `~` alias now points at `app/` (Nuxt 4 srcDir semantics), making stores testable. Suite: 879 → 896 tests.
- **The hub exit — a way back to the floor.** A gold **METAINCOGNITA** wordmark now sits at the far left of the top status bar on every route, linking to [metaincognita.com](https://metaincognita.com) — the floor where all nine Metaincognita games live. Until now the hub linked out to every game and not one of them linked home; a player deep in a session had no way back but the browser's back button. It is a real `<a href>`, opens in the **same tab** (an exit, not a side trip), is never hidden or gated, and **never confirms** — it destroys nothing, and the point is that you can always leave. Suite chrome, per METAINCOGNITA-GUIDELINES v1.2 §5.
- **Nemesis bots** — cross-session opponent modeling (the Vexbot homage): a persistent decay-weighted book on the hero (O(1) storage, 500-hand half-life) blends with the live session read, and each persona scales the existing hero-adaptation exploit by its own familiarity with you (log curve, full strength at ~300 hands faced; the bet-sizing tell needs Regular familiarity). Scouting report in the bot profile modal shows the reads and familiarity tier; career sessions always exploit, quick-play gets a default-off "Bots Remember You" toggle; learning is always on with a one-click reset. The exploit probe is structurally untouched (purity test added). foldToCbet is tracked for the coaching pillar but gets no read line — the engine has no c-bet counter-exploit, and the panel never claims an exploit the engine isn't applying.
- **Career mode** (`/career`) — persistent-bankroll ladder over the six stake tiers with per-tier persona rosters (fish at Micro → elite at Nosebleed), real bankroll-management movement rules (10-buy-in/100-hand promotion, 2-buy-in demotion floor, bust archives the run to a hall of fame), retire-to-archive, and session settlement wired into the existing live table (leave/felted/timeout). Pure rules module (`careerRules.ts`, boundary-tested) + Pinia store with guarded localStorage persistence + dashboard; quick-play unchanged. Live testing during the build caught and fixed a pacing flaw: a one-buy-in starting bankroll made any losing first session a career bust — starts at $150 (3 Micro buy-ins).
- **One betting engine** (`app/utils/bettingEngine.ts`) — minimum-raise enforcement, the half-raise/reopen rule, and skip-guard termination now live in a single framework-free module consumed by the live game, the browser simulator, the CLI simulator, and the exploit probe. Before this, only the live engine enforced min-raises: the sims accepted illegal raise sizes and two of them still used the `count*4` lap cap the live engine had already replaced — so persona validation and the CI difficulty gate were measuring bots under different rules than the game you actually play. Contract tests in `tests/betting-engine.test.ts` (a 20-raise war terminates only when action closes; short all-ins don't reopen; sub-min raises clamp up).
- **Seedable RNG** (`app/utils/rng.ts`, mulberry32) — threaded through dealing, all 63 randomness sites in bot decisions, tilt, the Monte Carlo analysis loops, and both simulators. `yarn probe all 6000 <seed>` and `simulate.ts --seed=N` reproduce byte-identically; the CI exploit-probe gate is seeded per strategy (it was a statistical pass/fail over unseeded randomness — flaky by construction, and failures could never be reproduced locally).
- **Typecheck** — root `tsconfig.json` + `yarn typecheck` (vue-tsc). The codebase had no tsconfig, so nothing had ever type-checked; 471 initial errors triaged (index-access strictness deferred via `noUncheckedIndexedAccess: false`, all 23 genuine errors fixed — including a dead river branch in the OOP donk logic and a tilt-config tuple mismatch).
- **Typed personas** — `Persona` interface exported from `botDecision.ts`; the config personas array is annotated (`satisfies Persona[] as Persona[]`), killing every `(p as any)` persona read across the sims, probe, and setup UI. Field-name typos in `holdem.config.ts` now fail typecheck instead of silently reading as `undefined`.
- **`config.strategy` block** — the position-shift table, jam-defense factors, 3-bet size-penalty exponents, postflop strength cutoffs, and c-bet/turn-barrel base rates lifted verbatim from `botDecision.ts` branch logic into `holdem.config.ts`. This is the prerequisite for the roadmap difficulty slider. Seeded probe battery byte-identical before/after the move.
- **MC benchmark** (`scripts/bench-mc.ts`) — before/after harness for the analysis hot loops.
- **CI engine-leak gate** (`tests/exploit-probe.test.ts` + `.github/workflows/ci.yml`) — the exploit probe now runs as a regression test on every push/PR: each degenerate hero strategy must stay below +10 bb/100. The gate immediately caught a real leak the old probe's noise had hidden (see Fixed).
- **Bitmask hand evaluator** (`handAnalysis.ts`) — `eval7`/`rank7`/`handCategory7` compute hand category and tiebreaks from rank/suit bitmasks with no 21-combo enumeration; equity estimation, hand-probability simulation, and side-pot resolution use them in hot loops. The brute-force evaluator survives as `bestHandOracle`, with an equivalence suite (`tests/bitmask-evaluator.test.ts`) proving identical rank/score/name/ordering over 100k+ random hands.

### Fixed
- **Outs were overcounted** (Round 7 #1, `handAnalysis.ts`) — `totalOuts` summed overlapping draws, a pocket pair's "overcards" were counted on top of its set outs, and any straight window missing an edge rank was called open-ended, so A-K-Q-J and A-2-3-4 got 8 outs instead of 4. A pocket pair over the board showed 10 outs and 38% by the river (true 2 and 8%); QQ on 7-7-2-3 showed 12 (4). Every draw now carries its physical out cards, the total is the union of distinct cards, made straights/flushes are not draws, and the panel lists the exact out cards from the same source. Commentary uses the same de-duplicated total. New suite `tests/analysis-ground-truth.test.ts`.
- **Preflop equity was a Chen-score bucket table** (Round 7 #2) — suited broadways and connectors were scored like pairs (AKs 77% vs 67% true, 98s 60% vs 51%). Preflop now runs the same 1,000-runout Monte Carlo pass as postflop; every checked hand lands within ±2 points of published values.
- **Bot thinking pill revealed the acting bot's hand mid-hand** (Round 6 #6) — the insight (Chen score, made hand, draws) was built precisely while the hero was still in the hand. It is now built only once the hero is out, or when the new setup toggle **Show Bot Thinking: Always** is on — a study aid that knowingly reveals hidden cards. `canRevealBotThinking` in `app/utils/thinkingInsight.ts`, pinned by `tests/thinking-insight-gate.test.ts`.
- **Action recommendation ignored the price** (Round 7 #6, `handAnalysis.ts`) — `recommend()` saw only a facing-a-bet flag, so a 36%-equity "CALL" was advised against a third-pot bet and a 3× overbet alike, sometimes contradicting the pot-odds verdict beside it. `analyzeHand` now takes pot and call amounts, `potOddsNeeded` is real, and the recommendation folds when equity is short of the price (strong draws get a few points of implied-odds slack). Suite `tests/recommendation-price.test.ts`.
- **TV-mode commentary foreshadowed the undealt runout** (Round 7 #3, `useCommentary.ts`) — the flop/turn "I've seen the future" quips read the full board and fired only when a live player would improve by the river, a real signal for a TV-mode hero. Both peeks now go through `foreshadowAllowed` (`commentaryStrategic.ts`), which refuses while the hero is still in the hand. Suite `tests/commentary-hygiene.test.ts`.
- **Opponent HUD showed persona config, not observed play** (Round 7 #4, `index.vue`) — the per-bot VPIP/PFR/AF were the bot's configured numbers with a hardcoded 25 hands and an invented WTSD, so the "Nit — 3-bet liberally" reads printed from hand one. New `app/utils/observedStats.ts` parses per-bot VPIP / PFR / AF / WTSD from the session's recorded action logs with standard denominators; the panel's 10-hand minimum now gates the reads for real. Suite `tests/observed-stats.test.ts`.
- **Stats page counted uncontested wins as showdown wins** (Round 7 #5, `useStatsData.ts`) — "Showdown Rate" and "Won at Showdown" now count only hands that reached showdown (five-card board, two or more unfolded players).
- **Live-game clairvoyance** (Round 6) — the browser-sim fix below missed the live table: `index.vue` and `replay.vue` still passed the full 5-card runout into every bot decision context, so live bots evaluated flop decisions with their final 7-card hand and ran turn/river-card logic on future cards — the CI difficulty gate was calibrated on fair bots while the shipped game played cheating ones. Community is now street-sliced at the single `decideBotAction` entry point (no caller can hand a bot future cards) and both call sites pass `visibleCommunity`. Contract pinned by `tests/information-hygiene.test.ts`; the seeded probe battery is byte-identical on both recorded seeds, confirming the probe path was already fair and only the live table changed.
- **Keep-alive lifecycle** (Round 6) — navigating away mid-hand no longer leaves the game playing itself in the background: route deactivation pauses the engine (bots hold at their next "thinking" sleep) and activation resumes it. Stale bot timers can no longer act into a freshly dealt hand or throw after `backToSetup()` empties the table — the engine gained an epoch guard, tracked/cancellable sleeps, and cleanup on every teardown path (setup, rebuy, timeout, career leave, replay restart/unmount). Career "Play" now works from a cached table page (`pendingSession` consumed in `onActivated`; previously the 2nd+ session debited the buy-in and never started), and the f/c/r hotkeys go inert off the game page (pressing `f` on `/stats` used to fold the hero in the background game).
- **Persistence hardening** (Round 6) — career and nemesis loads now shape-validate and repair (`sanitizeCareerState` / `sanitizeHeroModel`) instead of trusting any `version: 1` JSON, so a tampered or corrupt localStorage payload can no longer brick `/career` in a render-throw loop, throw inside live bot decisions, or strand `/stats` on its loading spinner. All session-stats writes go through a warn-once quota-guarded writer (a full localStorage no longer aborts the tail of `endHand`), commentary sliders NaN-clamp their stored values, and `/replay-hand?hand=%` shows a parse error instead of crashing the mount. 14 new tests in `tests/persistence-guards.test.ts`, including hostile-storage store loads.
- **Phone layout** — the game column shrink-wrapped below the `xl` breakpoint (`items-start` parent, no explicit width), collapsing the table to ~315px at any sub-1280px viewport — with fixed-size cards (the community row alone was 432px) and a non-wrapping top bar forcing horizontal scroll, both phone orientations were unplayable. The column now takes full width, all three card sizes scale down below 640px at the definition site (`PlayingCard.vue`, so every usage inherits), seat nameplates/gaps compress, the top bar wraps, and a CSS `clamp()` keeps the 3-and-9-o'clock seats on-screen (a no-op at desktop widths). Verified at 390×844 portrait and 844×390 landscape.
- **Browser-sim clairvoyance** (`simulateBrowser.ts`) — `/analysis` bots received the full 5-card runout in their flop/turn decision contexts (the CLI sim and probe correctly sliced by street), so browser-sim stats were computed from bots that could see the future. Community cards are now street-sliced identically in all paths.
- **Split-pot odd chip** (`sidePots.ts`) — remainders always went to the lowest player id, deterministically favoring low seats over a session; now awarded to the first tied player clockwise from the button (standard rule). All five callers pass their dealer seat.
- **PokerStars export dropped fractional amounts** (`pokerStarsExport.ts`) — the action regexes were integer-only, so `raises to $12.5` at Micro/Low/High stakes silently vanished from exported histories while the parser accepted decimals. Amounts now format PokerStars-style (whole bare, cents two-decimal).
- **Sort-by-3-bet NaN** (`bots.vue`) — sorting personas by `threeBetFreq` compared `undefined` for personas without the field, producing NaN comparisons and unstable order.
- **Nit-value leak: reraise-jam defense floor now decays with jam size** (`botDecision.ts`) — the v0.18.1 floor that keeps the table wide vs any-two reraise-jam-spam was flat (0.85), so bots called even 100bb 3-bet jams with top ~3.4% hands (TT/AQs) — paying off a hero who jams only QQ+/AK. The floor now gets full weight vs jams ≤40bb and decays as `sqrt(40/jamBB)`: ~top 2% (QQ+/AK) vs a 100bb reraise-jam, ~KK+ at several hundred bb. Probe: nit-value **+64 → −14 bb/100** while 3bet-jam any-two stays ruinous (−314 bb/100).
- **Exploit-probe harness: stacks pin to exactly 100bb every hand** (`scripts/exploit-probe.ts`) — the old refill-only-below-40bb rule let winners' stacks balloon past 1,000bb, so a few monster coolers dominated the metric (±100 bb/100 swings run-to-run, the "±38 noise" was really much worse). Constant depth makes every hand an i.i.d. sample and the CI gate stable (~±3 bb/100 at 10k hands).
- **`yarn probe` silently did nothing** — the CLI guard checked `process.argv[1]` for the script name, which vite-node consumes; keyed off `process.env.VITEST` instead.
- **River thin value** (`botDecision.ts`) — strong one-pair hands (top pair / overpair) now bet ~⅓ pot on the river at a passivity/position/multiway-aware frequency instead of always check-calling, so bluff-catching is no longer free against the bots.
- **No-fold-the-nuts brain fart** (`botDecision.ts`) — the consistency misplay can no longer randomly fold a strong made hand (two pair+); misplays are wrong folds of marginal hands, loose calls, and mis-sized stabs, not punted monsters.
- **Paired-board nut awareness** (`botDecision.ts`) — made flushes/straights are discounted on paired (0.82×) and trips/double-paired (0.62×) boards where a full house is live, so bots stop stacking off non-nut flushes into boats.
- **Betting-round orbit guard** — the round now ends only when a full lap finds nobody able to act, replacing a fixed iteration cap that could truncate a legitimate multi-raise multiway pot mid-action (engine + probe harness).
- **Unbiased lineup shuffle** — bot lineup selection used `sort(() => Math.random() - 0.5)`; replaced with a Fisher-Yates util (`shuffle.ts`). Card decks were already correct.

### Changed
- **README screenshots 02 and 03 retaken** (`public/screenshot02.jpg`, `public/screenshot03.jpg`) for the fitted table page: the whole page in one 1600×960 window, Session and Ranges in the top bar, the coach's suggestion in capitals.
- **The coach's suggestion is in capitals** (`CoachCard.vue`): FOLD, CHECK, CALL $24, RAISE TO $65, in the headline and on the "Play it" button. The sentences that review a decision afterwards keep ordinary case.
- **Table-flow gate unified** — one `getTableDynamics` (config-driven `minHands`) replaces three drifted copies (live 10, browser sim 5, CLI config); the browser sim now waits the same 10 hands before heater/cold adjustments as the live game.
- **Escalation counting unified to live semantics** — the sims/probe now bump the preflop raise level on any applied raise (as the live engine always has), instead of gating on `raiseTotal > currentBet`.
- **analyzeHand runs one Monte Carlo pass** — equity and hand-improvement probabilities come from the same 1,000 seeded runouts (was two independent 1,000 + 800-iteration simulations); improvement probabilities now sample 1,000 runouts postflop.

### Removed
- **Static analysis report and its generator** (Round 6 #7) — `public/analysis.html` loaded `cdn.tailwindcss.com`, which the site's own CSP blocks, and was a stale snapshot of the live `/analysis` page; `scripts/generate-analysis.ts` shelled out to a tool that isn't installed and would have overwritten the live page with a static one. Both deleted with the Netlify redirect; `sample-hands.txt` stays and the README shows how to refresh it. Pinned by `tests/static-report-retired.test.ts`.
- **Dead "opponent reads" plumbing** (Round 7 #7) — `DecisionContext.opponentReads`, the engine's never-incremented table-memory counters, and the bot-brain branches keyed on them (thin-value boost, probe-bet boost, river-bluff penalty vs a passive table) are gone. None of it ever ran: the counters that gated it were never advanced and no simulator passed the field. The seeded probe battery is byte-identical before and after.
- **Tauri desktop target** — `src-tauri/`, the `desktop-build.yml` release workflow, the `yarn tauri` script, and the `@tauri-apps/cli` dev dependency are gone; the simulator is web-only (static SPA on Netlify). The desktop build was an experiment that never became a priority, and carrying a second distribution target meant a second CSP, a Rust toolchain in CI, and a multi-gigabyte local build directory for no user-facing benefit. Round 4's desktop findings stay in the README audit log as history.

### Performance
- **One storage write per hand** (Round 7 #11, `useSessionStats.ts`) — the deep watcher that re-walked the entire hand history on every change and re-serialized it a second after each explicit save is gone; persistence is explicit on session start (new: a fresh session is saved before its first hand), on each recorded hand, and on tab close. Suite `tests/session-stats-writes.test.ts`. Lazy-loading the 32 KB-gzipped quip table was considered and skipped: commentary defaults to on, so nearly every session loads it anyway.
- **`analyzeHand` ~1.7x faster** (32ms → ~19ms per 20 flop calls) from the merged runout pass; the shared loop builds the deck once, partial-shuffles only the drawn prefix, and reuses one 7-card buffer into `rank7`. `estimateEquity` alone gains only ~10% — the loop is eval-bound (~0.25µs per `rank7`), so further gains require a faster evaluator, not loop surgery.
- **O(1) preflop hand index** — `handRankIndex` uses a precomputed Map instead of an O(169) `indexOf` that ran several times per preflop decision; the full test suite dropped from ~114s to ~80s, dominated by the N=500k escalation sims.
- **One draw scan per postflop decision** — `decidePostflopAction` shares its `detectDraws` result with `postflopHandStrength` (the same 7 cards were scanned twice).

### Security
- **Toolchain upgraded within its ranges** (Round 7 #11) — Nuxt 4.4.2 → 4.5.2, Nuxt UI 4.6.0 → 4.11.0, Vitest 4.1.2 → 4.1.11, vue-tsc 3.3.7 → 3.3.11 and friends. `yarn audit` goes from 129 advisories (4 critical / 78 high / 38 moderate / 9 low, all build-time packages) to 1 low. Typecheck, the full suite and the production build are green; the bundle still contains no `eval` / `new Function`.
- **CSP tightened** (Round 7 #8, `netlify.toml`) — `'unsafe-eval'` dropped (the production bundle has no `eval` / `new Function`), `object-src 'none'`, `base-uri 'self'` and `form-action 'self'` added, and a one-year `Strict-Transport-Security` header. `'unsafe-inline'` stays for the Vue runtime; the iconify origin stays as an icon-bundle fallback.
- **Round 7 audit** — whole-app analysis across four lanes (bot hidden-information and strategic leaks, analysis correctness, efficiency, security), every finding was worked through in the same round (see the README audit log). Headline: the analysis panel overcounts outs (a pocket pair over the board shows 10 outs / 38% instead of 2 / 8%) and its preflop equity table scores suited broadways like pairs (AKs 77% vs 67% true); the opponent HUD prints configured persona stats with an invented WTSD; TV-mode commentary foreshadows the undealt runout; the engine's "opponent reads" counters are never incremented. No strategic leak: twelve new degenerate strategies lose on both seeds at 25/100/250bb. Security re-verified clean; the CSP dropped 'unsafe-eval' and deliberately kept the iconify origin as an icon-bundle fallback.
- **Red/blue audit — Round 5 (Engine integrity).** Full findings in the README Security audit log: the rules-divergence, clairvoyance, and probe-flakiness fixes above, plus the post-unification probe battery (all six degenerate strategies lose; nit-value remains the knife-edge in the noise band around zero, −18.0 / +2.4 bb/100 across two seeds).

### Documentation
- README: test counts refreshed (983 tests / 43 files), Security audit log Round 5 added.
- README: exploit-probe section rewritten — corrected run command (`yarn probe all 10000`), fresh fixed-depth results for all nine strategies at 100bb and 25bb, and a post-mortem of the nit-value leak replacing the old "+64 bb/100 is fine, as in real life" rationalization.

## [0.19.0] - 2026-06-24

### Added
- **Desktop app (Tauri 2)** — the simulator now builds as a native desktop app for macOS, Windows, and Linux. Same Nuxt SPA, packaged into the OS WebView via a minimal Rust core (no custom IPC commands, `core:default` capability only). `yarn tauri dev` opens a hot-reloading native window; `yarn tauri build` produces a local installer. See the new README "Desktop App (Tauri)" section.
- **CI release pipeline** (`.github/workflows/desktop-build.yml`) — builds macOS (universal), Windows, and Linux installers on a version-tag push (`v*`) or manual dispatch, and attaches them to a draft GitHub Release.
- **Offline icon bundling** — `nuxt.config.ts` `icon.clientBundle` embeds used icons into the client JS, so the static/desktop build renders fully offline with no runtime fetch to `api.iconify.design`.

### Security
- **Red/blue audit — Round 4 (Desktop & CI hardening).** Full findings live in the README "Security" section (now a collapsible audit log). Highlights:
  - **Tauri WebView CSP** — the desktop build shipped with `"csp": null`; added a restrictive CSP to `tauri.conf.json` (mirrors the web policy, `connect-src 'self'` since the desktop app is fully offline, plus `object-src 'none'` / `base-uri 'self'`).
  - **CI least privilege** — added a top-level `permissions: contents: read` to the release workflow; the build job opts up to `contents: write` only to create the Release.
  - **CI supply chain** — pinned every GitHub Action in the release workflow to a full commit SHA (was floating tags like `@v4` / `@v0`); `dtolnay/rust-toolchain` gets an explicit `toolchain: stable` input.
  - Confirmed safe: no XSS sinks anywhere (no `v-html` / `innerHTML` / `eval`), minimal Tauri IPC surface, no untrusted-input → shell flows in CI, and `route.query.hand` rendered through Vue escaping.

### Documentation
- README: new "Desktop App (Tauri)" section (prerequisites, `tauri dev` / `tauri build`, CI pipeline, config files); Security section restructured into a collapsible red/blue audit log (current round expanded, older rounds in `<details>`); Architecture updated for the dual web + desktop targets; Tech Stack, Project Structure tree, and table of contents brought current.
- README: new "How the Bot Intelligence Works" section — plain-language explainer of where the pro stats come from (authored from live-poker stat bands, validated by simulation), how a stat becomes a decision (percentile thresholds + `Math.random()` frequency rolls, with a worked example), and an explicit "no AI, no cloud, no network — all local deterministic algorithms" statement.
- README: table of contents expanded with nested sub-navigation for the large sections (bot intelligence, bot behavior, simulation, desktop, security) and reordered to match the document; fixed a duplicate-anchor collision where the Desktop App's "Configuration" subsection shadowed the main Configuration section (renamed to "Configuration Files").

## [0.18.1] - 2026-06-10

### Added
- **Exploit probe** (`scripts/exploit-probe.ts`) — adversarial validation: a scripted hero plays one degenerate strategy per run (open-jam any two, 3-bet-jam, overbet-spam, min-raise spam, station, nit-value) against a fixed pro lineup and reports hero EV in bb/100. Five of six strategies lose 1,000-2,300 bb/100; nit-value sits at +64 +/- 38 (mildly +EV vs non-adapting opponents, as in real life).

### Fixed
- **Jam-call ranges scale with jam size** — a 20bb shove gets called by ~TT+/AQs+, but a 100bb open-jam now gets called by ~KK+ only (was a flat top-4.5% at any size; a hero jamming only QQ+/AK printed +210 bb/100 off TT/AQ calls). Facing a reraise-jam in a raised pot, defense stays wide enough that any-two jam-spam can't run the table over.
- **Brain-fart misplays respect big bets** — the consistency misplay generator no longer randomly calls bets over 10bb / 30% of stack at meaningful frequency (nobody "accidentally" calls off 100bb with a random hand).

### Documentation
- README brought fully current: preflop/postflop decision-flow sections rewritten for the v0.18 engine (combo-weighted percentiles, limp model, jam defense, board-relative strength, call-down discipline), historical audit sections labeled as pre-overhaul, exploit probe and simulator flags documented.

## [0.18.0] - 2026-06-10

### Removed
- **All Supabase integration** — local-only persistence (localStorage + JSON/CSV/PokerStars export). No accounts, no cloud, no serverless functions; static Netlify deploy with zero external connections (CSP narrowed to iconify). The auth UI, anonymous sessions, auto-sync, and sendBeacon paths are gone.
- **Documentation-only bot config blocks** (`botRanges`, `botEscalation`, `botEquityThresholds`, `botSizing`) — nothing consumed them; the engine owns its tuned constants.

### Fixed (bot realism overhaul — engine)
- **Combo-weighted hand percentile** — `idx/169` treated all hand classes as equally likely (pairs are 6 combos, suited 4, offsuit 12), so every bot played 3-8pp tighter than configured. VPIP now lands within ~2pp of config. Also restored two missing hands (`94s`/`94o`) — the "169-hand list" had 167.
- **Tilt only on played hands** — folding preflop no longer counts as a "loss". Phellmuth (threshold 1) was permanently tilted and played 24/17 maniac instead of his configured profile; tilt is now episodic, as intended.
- **Board-relative hand strength** — "two pair" using a board pair, board trips, and played-the-board rivers were scored as monsters, producing constant raise wars between one-pair hands (20% of hands went all-in; average pot 190bb). Now scored as the marginal hands they are. All-ins: ~6%; average pot ~55-60bb.
- **Raise-size-aware preflop defense** — calls scale with raise size; jam-like raises get premium-only continues (TT+/AQs+/AK) instead of 20%-of-hands calls.
- **Bet-size sensitivity postflop** — top-pair-class hands fold to overbets at realistic rates and respect sustained turn/river pressure (passives call down more); multiway flop bets get more respect; MDF defense splits across multiway defenders instead of applying heads-up math.
- **SPR auto-commit restricted to flop/turn** — no more one-pair river jams.
- **Misplays softened** — the consistency "brain fart" now produces wrong folds/loose calls/mis-sized stabs, not random raise wars.

### Changed (personas)
- **Pro stats retuned to live full-ring realism** — 3-bet/4-bet frequencies now 2-9% per opportunity (verified per-opportunity in the sim); Phellmuth reshaped to his real identity (18/11, limpy "white magic", big-card bias, episodic mega-tilt); Ivey/Brunson aggression raised; Dwan 32/26 with 1.2x sizing and 18% river overbets; Negreanu small-ball sizing with suited-connector bias; Selbst suited-ace 3-bet bias; Tilly/Ungar tilt sensitivity up.
- **New persona fields** — `limpFreq` (open-limp the PFR-VPIP gap), `styleBias` (per-category range shapes), `betSizeMult`, `overbetFreq`. Fictional teaching bots keep their deliberate leaks and now limp explicitly.

### Added
- **Hero adaptation fully wired** — fold-to-3-bet and fold-to-c-bet are now derived from the real action log (previously hardcoded false, so bots never exploited them), and the bet-sizing tell is live: bots classify your showdown sizings after 8+ revealed hands and adjust calls/folds to your pattern.
- **Grounded commentary** — Mon's tilt reads fire only on real TiltState (with severity-aware phrasing), new-hand callouts announce genuine tilt episodes and heaters from the actual last-10-winners window, and all-in analysis computes real pot/call equity instead of canned lines.
- **Sim instrumentation** — per-bot WTSD, W$SD, per-opportunity 3-bet%, fold-to-3-bet vs config; cash-game top-ups below 40bb; `--players=` flag pins an exact lineup for repeatable comparison runs; WTSD denominator fixed (previously only counted never-folded players).

### Validation
Three fixed-lineup 3,000-hand 8-max pro runs (same seats as the pre-fix baseline): avg pot $379→~$113, all-in hands 17.5%→~5.8%, 3-bet pots 36.9%→~21%, per-opportunity 3-bet within ~1pp of each persona's config, fold-to-3-bet 60-79%, W$SD 43-54%, run-to-run persona VPIP stable within ±1pp. 796 tests green.

## [0.17.2] - 2026-03-29

### Fixed
- **Mon board analysis matches actual board texture** — Mon's flop commentary now checks the real board (paired, monotone, dry, wet, ace-high, connected, etc.) before speaking. Previously picked random quips from a single pool, causing mismatches like saying "the board just double-paired" on a monotone flop.

### Added
- **All showdown hands in stats panel** — When 3+ players reach showdown, all hands are shown in a flex layout (not just hero vs winner). Winner highlighted green, hero red, others gray.

## [0.17.1] - 2026-03-29

### Removed
- **Fold countdown/cancel** — Pressing F now folds instantly, like real online poker. The 2-second undo window was removed.

## [0.17.0] - 2026-03-29

### Fixed (simulation script)
- **Bots could see future community cards in simulation** — `simulate.ts` passed all 5 community cards to bot decisions regardless of street. On the flop, bots could "see" the turn and river when evaluating hand strength and draws. Now correctly passes only visible cards per street (3 on flop, 4 on turn, 5 on river, none preflop). The live game was not affected — it deals cards incrementally. This fix significantly improves simulation accuracy: avg pots dropped ~40%, showdowns dropped ~20%, all-in hands dropped ~15%, all moving toward realistic NLH distributions.

### Changed
- **Raise-or-fold preflop opens** — Bots now open-raise with their full VPIP range. Limping eliminated, matching modern NLH strategy.
- **Reduced cold-calling vs raises** — OOP cold-call range narrowed from 75% to 60% of VPIP; freed hands moved to 3-bets. Modern 3-bet-or-fold tendency.
- **Increased 3-bet base frequency** — Calculation raised from `pfr × 0.35 × aggression` to `pfr × 0.45 × aggression`. Per-bot 3-bet% now 3-7%.
- **SB 3-bet-or-fold strategy** — Small blind raises 70% of defense range (worst postflop position should rarely flat). BB raises 45% (pot-odds discount).
- **Tilt VPIP cap** — Tilt can only widen VPIP by 50% of base (20% → max 30%). Prevents tilt-prone bots like Hill Phellmuth from becoming unrecognizable (was inflating from 20% to 30%+).
- **Rhip Ceese aggression bump** — Config aggression increased from 1.10 to 1.25. Post-bump AF rose from 1.81 to 2.05 and he became the biggest winner across 5 simulation appearances (+$32K avg). A legendary player isn't just tight — they're selectively aggressive.
- **Position-aware postflop aggression** — All postflop decisions now factor in whether the bot is in position (IP) or out of position (OOP):
  - IP aggression boost (1.25x): c-bets, barrels, bluffs, and value raises all fire more often in position
  - OOP caution factor (0.85x): betting rates reduced when out of position
  - IP probe bets: when checked to in position, bots bet aggressively with full range (85% monsters → bluff-freq air)
  - OOP donk bet reduction: pro bots lead into the raiser less often from OOP (leak correction)
  - IP strong-hand raises doubled (22% × aggression, up from 12%) for value extraction
  - IP semi-bluff raises boosted 75% (draw + fold equity combination)
  - IP floating: call with nothing on the flop more often in position to steal later streets

### Fixed
- **Per-bot 3-bet% tracking** — `threeBetCount` was initialized but never incremented. Now detects 2nd+ preflop raise and attributes it to the correct player.
- **Postflop AF formula** — Aggression Factor now counts bets in addition to raises/all-ins, matching the standard `(bets + raises) / calls` definition.

### Added
- **Mon bot play observations** — 24 new commentary quips where Mon comments on surprising bot plays, board-aware reads, and analytical observations during the hand.

## [0.16.1] - 2026-03-29

### Fixed
- **River draws/outs suppressed everywhere** — Three places incorrectly referenced draws and outs after the river was dealt (no more cards to come):
  - Stats panel recommendation said "9 outs to improve. Check to see a free card" on the river. `recommend()` now zeros out draw outs on the river street.
  - Mon said "Hero has 9 outs to the flush draw" on the river. `onHeroTurn()` now skips `detectDraws()` entirely on the river.
  - Mon said a player was "chasing the flush draw" when calling on the river. `onAction()` call handler now skips draw detection on the river.

### Changed
- **Dedicated Chorman Frequency slider** — New independent slider controls how often Chorman speaks (Nonstop → Every play → Regular → Selective → Rare). Decoupled from the Style slider which now purely controls quips↔strategy. ALL Chorman speech is gated through the frequency check — previously many paths (all-ins, bluffs, hero folds, board texture, showdowns) bypassed it entirely, making Chorman comment after every single play.
- **Chorman Style slider accuracy** — When set high (50%+), Chorman prefers strategic observations first, Mon-banter second, quips only as fallback. When set low, pure quips dominate.
- **Player names in action quips** — Chorman now occasionally names the player when commenting on their play (~35%): "Degreanu there. Another one bites the dust." / "Oh, Hero. Fold. The most underrated play in poker." Only on action-specific quips — generic banter stays impersonal.
- **TV commentary color-coded by speaker** — All Mon lines are blue, all Chorman lines are amber. Previously text color varied by type (green/cyan/amber/gray) regardless of speaker.

### Added (Position-Aware Commentary)
- **Mon fold assessments with position** — `lonFoldAssessment()` generates dynamic, context-aware fold analysis considering hand strength, position, street, and whether facing a raise. Examples: "Degreanu folds Ah Qd from the cutoff facing a raise. Disciplined. Most players can't fold that." / "Pvey folds 7h 2d from under the gun. Easy decision."
- **Chorman reacts to fold assessments** — 15 new `normanFoldReactionQuips`: "Mon's right. That fold makes sense. I would have called, which is why I'm broke and they're not."
- **Position on junk EP opens** — Mon critiques questionable early-position raises: "Opening that hand from under the gun? That's either a read or a mistake." Chorman follows with position-specific quips: "From under the gun with THAT? My ex-wife makes better decisions."
- **Position on premium raises** — Mon includes position label when analyzing strong preflop raises in TV mode.
- **Positions passed to commentary composable** — `useCommentary` now receives position labels via the GS interface from index.vue.

### Added (Commentary Overhaul — Variety & Banter)
Comprehensive assessment found Mon's pools too thin (61 phrases, repeats within a session), Norman's thin pools (4-8 quips each for common triggers), no inter-voice dialogue, and strategic generators too shallow. All fixed:

- **Mon pools doubled** — 61 → 126 static analytical phrases across 6 pools. lonShowdownAnalysis: 6 → 18. lonTiltReads: 8 → 19. lonPotAnalysis: 10 → 20. lonStreetTransition: 10 → 21. lonPlayerReads: 12 → 22. lonBoardAnalysis: 15 → 29. No more repeats within a typical session.
- **Norman thin pools padded & converted to UniquePool** — normanHeadsUpQuips: 4 → 12. normanPotSizeQuips: 6 → 14. normanRiverQuips: 8 → 16. normanDrawQuips: 8 → 16. Board subcategories: scary 3→7, turnScare 4→8, riverComplete 4→8. All converted from plain arrays to UniquePool for no-repeat guarantees.
- **Inter-voice banter (Norman → Mon)** — 25 new quips where Norman reacts to Mon's analysis: "What Mon said. I understood about half of it, but what he said." / "Mon makes it sound so simple. Like poker is just math. It's not just math. It's also crying." Fires ~20% of the time after Mon delivers board analysis.
- **Inter-voice banter (Mon → Norman)** — 20 new quips where Mon briefly reacts to Norman's jokes then pivots back to analysis: "...Anyway. Back to the poker." / "That joke was free and it was overpriced. Meanwhile, the flop favors—" / "My partner, ladies and gentlemen. He'll be here all night. Unfortunately." Fires ~12-15% after Norman's board texture quips.
- **20 new bot/AI awareness quips** — "I tried to shake hands with one of the bots earlier. It didn't end well." / "Bot Phellmuth just tilted. Even in code, that man can't control his emotions." / "These bots run on algorithms. I run on caffeine and regret." Added to deal-time rotation alongside existing self-aware pool.
- **Strategic generators expanded** — `commentaryStrategic.ts` grew from ~16 to ~30 observation templates. New: multi-street narrative ("double barrel — representing real strength"), hero critique ("Hero missed completely — folding to any bet is disciplined"), combo draw awareness ("combo draw with 15 outs is actually a favorite"), card-specific board reads, session-context showdown analysis.
- **Draw quips wired in** — normanDrawQuips pool (16 entries) now fires when hero has a drawing hand on hero's turn. Previously used inline text with only 2 variations.

### Pool inventory after expansion
| Category | Before | After |
|----------|--------|-------|
| Mon static phrases | 61 | 126 |
| Mon strategic generators | ~16 | ~30 |
| Norman action pools | ~140 | ~140 |
| Norman situation pools | ~89 | ~89 |
| Norman thin pools | 26 | 58 |
| Norman board texture | ~51 | ~63 |
| Norman banter/bot-aware | ~38 | 103 |
| Norman persona quips | ~85 | ~85 |
| **Total commentary lines** | **~506** | **~694** |

## [0.16.0] - 2026-03-29

### Fixed (Poker Rules — Engine Audit)
Eight fixes to bring the poker engine from C+ to B+/A- poker accuracy.

- **Min-raise enforcement** — Engine now tracks `lastRaiseIncrement` and enforces legal minimum raises. Previously, the min-raise was always `currentBet + BB` which is wrong after 3-bets and beyond. Now correctly calculates: if someone opens to $6 (BB $2), min 3-bet is $10 (increment $4), not $8. Bot raises below minimum are clamped up; short all-ins are allowed.
- **Half-raise rule** — An incomplete all-in (less than a full raise) no longer reopens action for players who already acted. Standard tournament/cash game rule that was missing entirely. Example: blinds $1/$2, BTN raises to $6, BB goes all-in for $8 (less than min-raise of $10) — BTN does NOT get to re-raise.
- **Hand strength bucket overlap** — Bottom pair (strength 0.30) was being classified as a "draw" instead of a "weak made hand" because the draw bucket (0.20–0.35) overlapped with made-hand values. Now uses explicit `detectDraws()` to identify drawing hands independently from made-hand classification. A flush draw is a draw; bottom pair with no draw is a weak made hand.
- **Preflop equity formula** — Replaced crude linear formula (`30 + chen*5 - opponents*4`) with lookup table calibrated against pokerstove/equilab. Old: AA 6-way = 74%. New: AA 6-way = 49% (correct). Old: 99 6-way = 46%. New: 99 6-way = 22% (correct). Uses interpolation between heads-up, 3-way, and 6-way reference points.
- **Monte Carlo iterations doubled** — Equity estimation increased from 500 to 1,000 iterations for higher accuracy. Reduces variance in equity-dependent decisions (pot odds, MDF calculations).
- **SPR auto-commit** — Bots with SPR < 2 facing a bet now auto-shove with strong hands (top pair+). At this stack depth, pot-committing is standard but was previously going through full decision logic, occasionally checking or making small raises.
- **`lastRaiseIncrement` tracking** — New ref in `useGameState`, updated on every raise, reset on street change. Powers both min-raise enforcement and half-raise rule. Exposed to UI for correct BetControls slider minimum.
- **Min-raise computed fix** — `minRaise` computed property now uses `currentBet + lastRaiseIncrement` instead of `currentBet + BB`. BetControls slider and exact-amount input reflect correct legal minimum.

### Fixed (Code Quality — Critical Issues)
- **Silent error swallowing** — `useSessionStats.ts` and `useStatsData.ts` had empty `catch {}` blocks that silently discarded JSON parse errors and Supabase save failures. Corrupted localStorage would lose an entire session with zero feedback. Now logs warnings and resets to fresh state.
- **Untracked setTimeout cleanup** — `useGameEngine.ts` had 10+ `setTimeout` calls with no cleanup on unmount. Navigating away mid-hand would trigger ghost state mutations. All timeouts now tracked via `scheduleTimeout()` helper with `cleanup()` exposed to index.vue.
- **Deep watch performance** — `useSessionStats.ts` serialized the entire session to localStorage on every mutation (deep watch). Now debounced to 1 second, preventing jank at 100+ hands.
- **`any` type leaks** — `useStatsData.ts` had `ref<any>`, `(h: any)`, `exportSingleHandPokerStars(h: any)`. Replaced with proper `SessionData`, `HandRecord`, and `HandRow` types with imports from `useSessionStats`.
- **`catch (e: any)`** — `useSupabase.ts` used `any` in catch block. Changed to `unknown` with proper narrowing (`e instanceof Error`).
- **CSV export escaping** — CSV exports in `useSessionStats.ts` and `useStatsData.ts` didn't escape fields containing commas, quotes, or newlines. Added `csvEscape()` utility function to both.

## [0.15.3] - 2026-03-29

### Refactored (Code Quality — B+ → A-)
Continued refactoring from the codebase audit. Focus: eliminate remaining large files and duplication.

- **useStatsData composable** — Extracted all data loading, computed stats (lifetime, position, profit timeline), CRUD operations (delete all/session/hand), and export functions from stats.vue into a dedicated composable (262 LOC). stats.vue reduced from 1,104 → 725 LOC (34% reduction).
- **downloadFile utility** — Shared file download helper extracted from inline functions. Used by useStatsData, analysis page.
- **Keyboard fold confirmation** — Pressing F now requires double-press within 2 seconds, matching the BetControls click confirmation pattern.
- **Heads-up poker fix** — Three bugs causing heads-up to be unplayable: SB defense too tight (now 85% cap in heads-up), script rebuy happening after alive-check (games ended after 1 bust), D/SB position bonus too small (now matches BTN). Verified over 1,000+ heads-up hands.

### Summary of all refactoring (v0.15.2 + v0.15.3)
| File | Before | After | Change |
|------|--------|-------|--------|
| useCommentary.ts | 1,622 | 877 | -46% |
| stats.vue | 1,104 | 725 | -34% |
| Code duplication | ~500 LOC | ~80 LOC | -84% |
| Files >900 LOC (non-algorithmic) | 4 | 1 (StatsPanel) | -75% |
| Utility files | 11 | 17 | +55% |
| Composables | 5 | 6 | +20% |
| Tests | 765 | 800 | +5% |

## [0.15.2] - 2026-03-29

### Refactored (Code Quality — C+ → B+)
Codebase audit identified organizational debt from rapid feature development. Three high-impact refactorings applied:

- **useCommentary.ts split** — 1,622 → 877 LOC (46% reduction). Extracted 480+ quip pools to `commentaryQuips.ts` (678 LOC) and strategic observation generators to `commentaryStrategic.ts` (92 LOC). Composable retains only state management and generation wiring.
- **Shared simulation utilities** — `gameSimulation.ts` consolidates `shuffleDeck()`, `displayCard()`, and `findSeat()` that were duplicated between `scripts/simulate.ts` and `app/utils/simulateBrowser.ts` (~300 LOC of identical code eliminated).
- **Card parser utility** — `cardParser.ts` extracts display-format card parsing (e.g., "A♠" → Card object) that was duplicated in `replay.vue`. Functions: `parseDisplayCard()`, `parseDisplayCards()`, `parseDisplayHoleCards()`.
- **35 regression tests** — New test file covering HandResult.score (the .values crash), PS parser, kicker descriptions, range lookup, Chen scores, equity estimation, draw detection. Total: **800 tests across 18 files**.

### Added
- **`.values` → `.score` fix** in 5 locations across commentary and simulation — HandResult uses `score`, not `values`. Was causing crashes when sorting hands at showdown.

## [0.15.1] - 2026-03-29

### Added
- **TV mode pause button** — Pause the game mid-action in TV Broadcast mode to study bet sizing, board texture, and card values. Bot actions freeze until you resume. Only available in TV mode (not Hero POV or Off). Auto-resumes at showdown.
- **Watch vs Practice buttons** in stats hand detail — "Watch" opens the non-interactive step-through replay (all cards face-up, pause/play/speed). "Practice" opens the interactive replay (hero makes new decisions). Both have tooltips explaining the difference.
- **Session milestones** in stats panel Session tab — first win, first $100+ pot, first $500+ pot, first all-in win, best win streak, biggest win. Each with hand number.
- **Keyboard shortcuts** on main game — F=fold, C=call/check, R=raise half-pot. Shown in the Your Turn indicator.

### Changed
- **Commentary mode simplified** — always defaults to Hero POV. No localStorage for mode. Setup passes choice directly to composable via GameSettings. No race conditions.
- **Fold confirmation** — first click shows "Confirm Fold" (pulsing, 2s timeout), second click folds.
- **Your Turn indicator** — larger, thicker border, amber glow, keyboard shortcut hint.
- **Hero vs winner comparison** at showdown — side-by-side red/green panels showing both hands with descriptions and kicker explanation.
- **Raise presets** — larger buttons (py-2.5), bolder text, better active/hover contrast.
- **Hand counter** in header bar (Hand #N).
- **Commentary scroll-to-bottom** arrow button when scrolled up.

## [0.15.0] - 2026-03-29

### Added
- **Hand history replay viewer** (`/replay-hand`) — Paste any PokerStars hand history and watch it play out step-by-step on the visual poker table. All cards face-up. Play/pause, speed control (0.5x-3x), step forward/back, keyboard shortcuts, action log, multi-hand support. "Replay on Table" button on analysis interesting hands.
- **PokerStars parser** (`pokerStarsParser.ts`) — Inverse of the exporter. Parses seats, blinds, hole cards (from Dealt/Shows/Summary), actions per street, community cards, showdown, winners. Validates format with clear error messages.
- **Chorman strategic analysis mode** — Chorman now alternates between quips and genuine poker observations based on a "Style" slider (0 = all jokes, 100 = all strategy, default 30). Strategic observations are generated dynamically from actual cards/board/pot:
  - Flop: outs math with hit percentages, position analysis ("Protect it — bet to charge draws"), board danger ("Monotone board and we don't have a card of that suit"), ace-high warnings
  - Actions: bet-sizing analysis ("Overbet — very strong hand or big bluff"), pot-odds equity against all-ins, blocking bet detection
  - Showdown: session-building commentary, cooler acknowledgment ("Nothing you could have done differently")
- **Hero POV board texture analysis** — Flop/turn/river now show detailed objective notes: board texture (monotone/two-tone/paired/connected), equity vs opponents, draw outs, ace-on-low-board alerts, flush-completing warnings, paired-board full-house-draw alerts, player count.
- **Detailed hand descriptions with kickers** — Two Pair shows "Ks and Js, T-kicker" (was just "Ks and Js"). Trips/Flush/Straight/Full House all show kicker or high card. Winner section explains kicker losses ("Same hand type — wins on kicker").
- **Recommendation shows ALL-IN** when hero can't meaningfully raise (stack ≤ 1.5x call amount).
- **Winner's hand description** shown in stats panel at showdown (e.g., "Top Pair, Ace-kicker").
- **Hand insights in analysis** — Each interesting hand shows color-coded analysis: Leak (red), Good Play (green), Note (amber), Info (blue). Leaks include weak hands from EP, calling all-ins with marginal holdings. Good plays include disciplined folds under pressure.
- **Raise defaults to half-pot** instead of minimum raise. On a $248 pot, shows $124 instead of $2.

### Changed
- **Commentary always generates** regardless of enabled state — switching from Off to Hero POV mid-hand shows full history.
- **3-way Off/Hero/TV tabs** in both setup screen and commentary panel for consistency.
- **Commentary defaults to Off** — user must explicitly choose Hero POV or TV Broadcast.
- **Tooltip layout shift fixed** — CSS `[data-state="delayed-open"]` was styling the trigger element, not just the popup. Scoped to portal wrapper.
- **480+ unique Chorman quips** across 20+ pools including 7 board texture categories, random banter, and strategic observations.
- **Stake selector on analysis page** with tooltip explaining stakes don't affect bot behavior.
- **Analysis runs 3 sims** — heads-up, 6-player, 8-player with per-sim download links.

## [0.14.0] - 2026-03-29

### Added (Solver-Adjacent Improvements)
Five improvements that push bot decision-making toward solver-level play while keeping the game fun and responsive. All 765 tests pass; simulation verified.

- **River polarization** — On the river, bots now only bet with monsters (value) and air (bluffs). Medium-strength hands (top pair, second pair, weak two pair) check to avoid value-owning themselves. This is a fundamental GTO concept — previously bots bet strong hands 55% on the river, which is exploitable.
- **Pre-computed opening ranges** — Preflop decisions now use the actual 169-hand EV-ranked list instead of Chen+ → percentile approximation. Position shifts (-8% BTN to +3% UTG) adjust which hands are playable. Falls back to Chen+ only for edge cases. More accurate than the continuous heuristic.
- **Minimum Defense Frequency (MDF)** — When facing a bet, bots compute MDF = 1 - (bet / (pot + bet)) and defend if their hand is within that threshold. Prevents exploitable over-folding to large bets. Applied to draws, weak made hands, and even air (25% of the time on flop/turn).
- **Hero bet-sizing exploitation** — Bots detect if hero bets big with value and small with bluffs (or vice versa). When a tell is detected, bots adjust: call big "value" bets less (0.7x), call small "bluff" bets more (1.4x). Requires 8+ showdown hands with bet-sizing data.
- **Commentator name swap** — Lon McEachern → Mon LeEachern, Norman Chad → Chorman Nad. Same initial-swap pattern as the pro player bots. Real names remain in the README homage section.
- **Interactive bot analysis page** (`/analysis`) — Runs a 3,000-hand browser-side simulation (heads-up + 6-player + 8-player, pro personas only) with animated spinner, timestamped results, per-table metrics with tooltips, observed vs config bot stats, auto-selected interesting hands (coolers, huge pots, all-in showdowns), and per-sim PokerStars hand history downloads.
- **3-way commentary selector on setup screen** — Off (no commentary, standard trainer) / Hero POV (default — your cards only, opponents face-down, straight analysis) / TV Broadcast (all cards face-up, Chorman & Mon banter). Replaces the simple on/off toggle.
- **Raise defaults to half-pot** — Raise button now shows 50% pot (clamped to min/max) instead of the minimum raise. On a $248 pot, shows $124 instead of $2.
- **Chorman slider fixed** — Slide right = more quips, left = fewer. 0 = off. Quip text uses "Chorman" throughout.
- **Color mode toggle removed** — App is dark-mode only by design (casino aesthetic).
- **Top status bar on setup screen** — Nav links (Stats, Bot Analysis) on the left, Supabase status on the right.
- **Footer bar** — Bots, Bot Analysis, and GitHub links at the bottom of the game page. Bots link moved from top bar.

## [0.13.2] - 2026-03-29

### Fixed (Poker Realism Audit — Round 2)
Seven additional fixes based on second professional audit. All 765 tests pass; simulation verified over 300 hands.

- **SPR awareness** — Bots now compute stack-to-pot ratio and adjust: shallow SPR (<4) plays straightforward bet/fold with auto-shove on monsters; deep SPR (>12) plays cautiously. Affects c-bet decisions, commitment, and raise sizing.
- **Paired board c-betting** — C-bet logic now uses `board.isPaired`: monsters bet 1.2x more on paired boards (protect equity), overcards/air check 50% more (opponent likely has trips when continuing). Previously paired boards were ignored.
- **Check-raise board texture** — Check-raise frequency now varies by texture: dry boards 1.4x boost (fewer draws, safe to trap), wet boards 0.6x (too many draws to trap with), paired boards 1.3x. Previously flat +20% regardless.
- **River fold equity fix** — Passive opponents' river bets are now treated as real: bluff multiplier reduced to 0.3x for raises and 0.5x for probe bets on river vs passive tables. Previously passive opponents got 1.3x MORE bluffs — backwards.
- **Draw-type blocker discounts** — Flush draws discounted 5% (9 outs, few blockers), OESD 10% (8 outs), gutshot 18% (4 outs, blockers matter most). Previously flat 12% for all draw types.
- **Strong-hand threshold lowered** — From 0.40 to 0.35 so all top pairs (including bad kickers) are classified as "strong hands." Previously top pair with deuce kicker fell into "draw" category.
- **Multiway discount inverse to hand strength** — Monsters discount 20% less in multiway pots (still profitable against many opponents), bluffs discount 15% more (no fold equity multiway). Previously flat discount for all hand types.

## [0.13.1] - 2026-03-29

### Fixed (Poker Realism Audit)
Nine fixes to make bot decision-making more realistic, based on review from a professional poker perspective. All 765 tests pass; simulation scripts verified over 500 hands.

- **3-bet sizing now position-aware** — Out of position 3-bets size to 3.5x (was flat 3.0x). In position stays at 3.0x. Aggression scaling reduced from 0.5 to 0.3 to prevent oversizing.
- **Check-raise logic implemented** — Bots can now check with intent to raise when bet into. Monsters get +20% raise frequency after checking, strong hands get a balanced check-raise line. New `checkedThisStreet` field in DecisionContext tracks whether the bot checked earlier on the current street.
- **C-bet frequency reduced and texture-aware** — Strong hands c-bet 80% on dry boards but only 55% on wet boards (was flat 80%). Weak made hands drop from 40% to 25% on wet boards. Air c-bet base reduced. Three-tier multiway discount (HU 100%, 3-way 65%, 4+ way 40%) replaces binary flag.
- **Kicker-aware hand strength** — Top pair now scores 0.38 (deuce kicker) to 0.48 (ace kicker) instead of flat 0.40-0.45. Second/third pair scores 0.28-0.35 by kicker. Overpair bonus added (AA overpair ~0.53). This means top pair bad kicker plays more cautiously while top pair good kicker bets for value.
- **Short-stack push/fold widened by position** — Late position (BTN/CO) now shoves top 25% at 15-25BB and top 35% below 10BB (was 18% and 25% regardless of position). Early position stays tight.
- **Blocker-adjusted draw equity** — Draw strength scores reduced by ~12% to account for dead cards that opponents may hold. Flush draw strength 0.35 → ~0.31, OESD 0.30 → ~0.27.
- **Overcard equity improved** — Two overcards (e.g., AK on a low board) now score 0.22-0.25 (was 0.20). Suited overcards get a bonus for backdoor flush potential.
- **Turn/river barrel logic improved** — Turn barrel now considers whether the turn card helped the raiser's range (high cards = barrel more, low cards = slow down, flush-completing = significantly slow down). River barrel considers scare cards (flush-completing, straight-completing) and reduces bluff frequency accordingly.
- **Donk-bet logic already implemented** — Confirmed working: fictional bots donk-bet at their configured frequency, pro bots use texture-based leading. Donk bluffs, semi-bluff leads, and weak-made-hand probes all operational.

## [0.13.0] - 2026-03-28

### Added
- **Live Commentary System** — New left-column commentary panel with two simultaneous modes that run in real time:
  - **Hero POV** (default) — First-person perspective. Only sees hero's cards and public info (bets, board, actions). "We pick up A♠ K♦. Strong hand." Commentary on every action: folds, calls, raises, checks, blinds, all-ins.
  - **TV Broadcast** — Dual-voice Norman Chad & Lon McEachern style commentary. Lon calls the play-by-play, Norman provides color commentary with goofy puns, self-deprecating humor, ex-wife jokes, and poker wisdom. Sees all hole cards, calls out bluffs, identifies slow-plays, foreshadows future cards.
  - **All cards face-up in TV mode** — When TV Broadcast is selected, all bot hole cards are shown face-up on the table (like watching WSOP on TV). Switch back to Hero POV and cards flip back down.
  - **400+ unique Norman Chad quips** across 20+ categorized no-repeat pools: action pools (folds, big folds, bluffs, raises, calls, checks, all-ins, junk all-ins), result pools (showdown wins/losses, coolers), atmosphere pools (foreshadowing, street hits/misses, generic wisdom), and hand-specific pools (pocket aces/kings/queens/jacks, board texture — monotone/paired/broadway/low/ace, river drama, pot size, heads-up, draw chasing). UniquePool class tracks used lines — never repeats within a game, resets each new hand.
  - **Norman picks his spots** — Doesn't quip after every single action. Skips ~40% of routine actions (folds, calls, checks, standard raises) by default, but always speaks on big moments: bluffs, all-ins with junk, big laydowns, slow-plays, showdowns, coolers, foreshadowing. Tunable via slider.
  - **Persona-specific commentary** — Norman has 4-5 custom quips for each of the 18 pro bots: Phellmuth's tantrums, Gaplan's Sweathogs/Barbarino/Horseshack references, Twan's "durrrr" challenge, Drunson's Super/System, Pvey's machine-like precision, Asfandiari's magic tricks, Ceese's legend status, etc. ~40% chance to fire on any pro bot action.
  - **Self-aware commentary** — Norman occasionally knows he's commentating a simulation with bots: "These bot names seem familiar. I can't quite place the faces though. Probably for legal reasons." (~8% chance per hand.)
  - **Slider reactions** — Norman reacts in real time when his quip slider is adjusted: turned up ("Oh, you want MORE of me?"), turned down ("Oh, I'm being turned down. This feels very familiar.").
  - **Lon/Norman voice sliders** — Two sliders in TV Broadcast mode: "Lon Analysis" (0-100%, controls whether Lon includes card details, hand strength, draw callouts, or just announces bare actions) and "Norman Quips" (0-95%, controls how often Norman chimes in on routine actions). Both persisted in localStorage.
  - **Setup screen toggle** — Commentary can be turned on/off from the setup screen before dealing. Default is on. When off, the commentary column is completely hidden and no lines are generated.
  - **Constant stream** — Every player action gets Lon's play-by-play in the TV stream and a line in the Hero stream. Commentary starts from the first blind post.
  - **Toggle and mode persisted** — On/off toggle, Hero/TV mode, and both voice sliders saved in localStorage.
  - **Three-column layout** — Commentary (left, w-80) | Table (center, flex) | Stats (right, w-80) at xl breakpoint. Commentary hidden on smaller screens or when disabled.
- **Stats panel overflow fix** — `overflow-clip` on root, fixed height at all breakpoints, pinned section overflow-hidden to prevent tooltip reflow.
- **Detailed Chen vs Chen+ documentation** — README expanded with full scoring rules, where Chen works/breaks down, Chen+ adjustments table, empirical percentile mapping, concrete A♠T♦ position example.

## [0.12.2] - 2026-03-28

### Added
- **Recent Hands on Overview** — The stats Overview tab now shows a "Recent Hands" section (up to 20 hands, reverse chronological) below the "By Position" breakdown. Click any hand to open a detail modal with Replay, Analyze, Copy, Export, and Delete actions.
- **Hand Detail Modal** — Replaced expandable hand rows with a full modal dialog. Keeps hand list scroll position stable, gives more room for hand history, and feels consistent with the existing Analyze modal.
- **Copy to Clipboard** — New "Copy" button in the hand detail modal copies the PokerStars-format hand history to clipboard with a 2-second checkmark confirmation.
- **Pro stat derivation docs** — README now explains how the 18 pro bot persona stats are derived (hand-crafted archetypes from publicly known playstyle traits, not database exports).
- **.nvmrc** — Pins Node.js version to 22.14.0 for consistent environments.

### Changed
- **Pot Odds redesign** — Replaced ratio + percentage layout with side-by-side "Your Equity" vs "Need" percentages for direct visual comparison. Ratio shown as secondary reference. Equity color-coded green/red based on whether it exceeds the required percentage.
- **Stats panel fixed height** — Panel now uses a fixed viewport-relative height (`h-[calc(100vh-6rem)]`) on desktop with internal scrolling, preventing layout shifts when content changes. Column is sticky-positioned so it stays in view.
- **Recommendation pinned** — "Your Hand" and the action recommendation are pinned at the top of the stats panel (above the scroll area) so they're always visible without scrolling.
- **Layout shift reduction** — Added `tabular-nums` and `min-w` constraints to all dynamic number displays: hero stack/delta, pot, player chip counts, action badges, bet control amounts, EV, equity, and session profit. Slider range labels widened from `w-12` to `w-16`. Hero stack delta uses `invisible` instead of `v-if` to reserve space.
- **Supabase status label** — Status pill now reads "Supabase Connected" instead of just "Supabase" for clarity on the setup screen.

## [0.12.1] - 2026-03-28

### Added
- **Bot thinking insight** — The "X is thinking..." indicator now shows real-time calculation details: Chen/Chen+ scores preflop, made hand + draws + board texture postflop, pot odds needed to call. Displayed as monospaced reasoning lines during the 0.8-2s thinking delay.
- **Supabase graceful fallback** — When Supabase is not configured (no `.env` or empty credentials), the setup screen shows "Local Storage Only" with a gray indicator and hides all login UI (GitHub/email). Invalid credentials (bad URL, short key, auth failure) show red "Connection Failed" with diagnostic message and fall back to localStorage.
- **Supabase credential validation** — URL must be `https://*.supabase.co`, key must be 20+ chars. Partial credentials (one present, one missing) and whitespace-only values handled. `ensureSession()` catches auth errors and disables the Supabase layer gracefully.
- **Dual-indicator status pill** — Redesigned SupabaseStatus.vue with two side-by-side dots: database status (green Supabase / red Failed / gray Local Only) and auth method (green GitHub / blue Email / yellow Anonymous).
- **Supabase setup documentation** — Full SQL schema, RLS policies, env var setup, and 3-tier persistence explanation in README.
- **28 Supabase fallback tests** — Covers empty, partial, whitespace-only, invalid URL, short key, all auth functions with null client, password validation.

### Fixed (Security Audit)
- **User_id scoping on all Supabase queries** — SELECT queries in stats.vue now filter by `user_id` (defense-in-depth alongside RLS). Previously relied solely on server-side RLS, meaning a misconfigured policy could expose all users' data.
- **User_id scoping on all DELETE operations** — Session and hand deletes now include `.eq('user_id')` to prevent cross-user deletion.
- **sendBeacon authentication** — Tab-close session save now includes apikey query parameter so Supabase can authenticate the request.
- **Security headers** — Added to `netlify.toml`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Content-Security-Policy` restricting connect-src to `*.supabase.co`.
- **Security audit documentation** — Full audit results, defense-in-depth strategy, CSP breakdown, credential validation, and accepted risks documented in README.

### Changed
- **Renamed metatweak to Table Flow** — All references (code, config key, comments, README, changelog) renamed from `metatweak` to `tableFlow` for clarity.
- **Mike the Mouth** (was Mike Matusow) — Avoids using the real name while keeping the initial-swap pattern. Updated across config, tests, README, and changelog.
- **README expanded** — Detailed bot behavior section (12 config fields, Chen+, board texture, table flow, hero adaptation, full preflop/postflop decision flows), simulation script documentation, table of contents, security section.

## [0.12.0] - 2026-03-28

### Added
- **Chen+ scoring** — Position- and playstyle-adjusted hand strength. Adds bonuses for late position (BTN +2, CO +1, UTG -1), suited connectors for loose/creative players, and big cards for TAG players. Both classic Chen and Chen+ are shown in the stats panel with separate tooltips. Bots use Chen+ for all decisions.
- **Board texture analysis** — New `analyzeBoardTexture()` categorizes boards as dry/wet, ace-high, paired, monotone/two-tone, and connected. `rangeAdvantage()` estimates who benefits from the board (preflop raiser on ace-high boards, caller on low connected boards). C-bets, barrels, and bluffs all scale with texture.
- **Table Flow dynamics** — Bots monitor a 20-hand rolling window and adjust: tighten + trap vs a player on a heater (win rate >28%), widen when running cold (<10%), protect the lead when running hot (>25%). Config in `holdem.config.ts` under `tableFlow`.
- **Expected Value (EV) display** — New stat in StatsPanel between Pot Odds and SPR. Shows `(equity × pot after call) - call cost` with +EV (green) / -EV (red) color coding and tooltip explaining the formula.
- **Donk bet system** — New `donkBetFreq` field on bot profiles. Fictional bots donk-bet into the preflop raiser at 5–22% (Calling Carl 22%, Wild Wendy 20%, Loose Lucy 18%). Pro bots never donk-bet (0%) — they check to the raiser and use check-raises/floats instead.
- **Hand analysis modal** — Click "Analyze" on any expanded hand in the stats page to see a detailed, instructional street-by-street breakdown:
  - **Player profiles**: each bot's playstyle (TAG/LAG/nit/calling station), VPIP/PFR/AF, tilt tendency, leak description, pro vs fictional badge
  - **Street-by-street actions** with per-action explanations referencing Chen/Chen+ scores, board texture, hand strength, draw outs, and the bot's persona (e.g., "As a LAG pro, Dom Twan raises with air to put opponents in tough spots")
  - **Showdown summary** with final hand evaluation for all non-folded players
  - **Key takeaway** — personalized lesson for the hero

### Changed
- **Calibrated chen percentiles** — `chenToPercentile()` now uses empirically measured values from all 1,326 starting hands. Previously the mapping was estimated and caused bots to play ~50% too tight (e.g., VPIP 30% config produced 15% observed).
- **Wider preflop defense ranges** — Modern aggressive poker: BB defends 125% of VPIP range, in-position flat calls at 85% of VPIP, OOP at 75%. Facing 3-bet: 45% of VPIP. Facing 4-bet: 20% of VPIP.
- **Position handled by Chen+** — Removed the separate position multiplier from `decidePreflopAction()` since Chen+ already adjusts hand strength by seat. Eliminates the double-counting that was skewing VPIPs.
- **C-bet sizing by texture** — Bigger bets on wet boards (charge draws), smaller on dry. Board-aware barrel rates on turn and river.
- **River bluffs are board-aware** — High frequency on ace-high dry boards (represent the ace), wet boards that bricked (represent missed draw), low on paired boards (opponent may have trips).

## [0.11.1] - 2026-03-28

### Fixed
- **Showdown hand evaluation** — Critical bug fix: showdown now evaluates actual hands using `bestHand()` instead of picking a random winner. The live game was not evaluating hands at all.
- **All-in auto-runout** — When all active players are all-in, remaining streets deal automatically with no betting prompts. No more "Your Turn" when you have zero chips.

### Added
- **Side pot calculation** — New `app/utils/sidePots.ts` with `calculateSidePots()` and `awardPots()`. Tracks `totalInvested` per player. When players are all-in for different amounts, pots are split into buckets and each is awarded to the best eligible hand. Handles ties (split pots).
- **Position-aware opening ranges** — Bots now adjust preflop ranges by position. UTG opens ~13-20%, BTN opens ~27-34%. Blends persona PFR with position range: `effectivePfr = (profile.pfr + positionRange) / 2`. Uses existing `botRanges` config values.
- **Stats drill-down by position** — Click any position row in the overview to filter the hands tab by that position. Breadcrumb navigation shows the active filter with a clear button.
- **Individual hand deletion** — Delete button on each expanded hand in the hands tab. Confirmation modal shows hand details before deletion. Lifetime stats auto-recalculate.

## [0.11.0] - 2026-03-28

### Added
- **Card-aware bot decisions** — Bots now evaluate their actual hole cards (chen score preflop, hand rank + draws postflop) instead of making purely probabilistic decisions. A bot with VPIP 0.30 plays the top 30% of hands by strength, not a random 30%. No more folding QQ or 3-betting 72o.
- **Street awareness** — Bots track what happened on previous streets: whether they were the preflop raiser (c-bet logic), whether they bet the flop (double-barrel logic), and whether to give up with air on later streets. Preflop raisers c-bet 65-85% with strong hands, 25-40% as bluffs, with reduced frequency in multiway pots.
- **Preflop escalation system** — Full 3-bet/4-bet/5-bet logic with per-persona `threeBetFreq`, `fourBetFreq`, `fiveBetFreq` fields. Aggressive pros (Dom Twan, Sanessa Velbst, Wild Wendy) 3-bet 18-22% and 4-bet 8-10%. Passive personas (Tight Tony, Calling Carl) 3-bet only 4-5%.
- **Hero adaptation** — Bots track hero's tendencies (VPIP, fold-to-3-bet, fold-to-cbet, aggression) via `useHeroProfileStore` (Pinia). After 10 hands, bots exploit: 3-bet more vs fold-happy heroes, bluff less vs loose heroes, bluff more vs passive heroes.
- **Bot table memory** — Bots track table-level aggression, bluff rate, and passivity across recent hands. Adjusts float rate, calling frequency, and bluff decisions based on observed table dynamics.
- **Full house / trips / quads draw detection** — `detectDraws()` now identifies full house outs (when holding two pair), trips draw outs (when holding one pair), and quads/full house outs (when holding trips).
- **Pinia state management** — Installed `@pinia/nuxt` with `useHeroProfileStore` for rolling-window hero behavior tracking.
- **Composable extraction** — Created `useGameState` and `useGameEngine` composables, eliminating ~600 lines of duplicated game logic between `index.vue` and `replay.vue`.
- **`/bots` gallery page** — Visual showcase of all 27 bot personas with `BotAvatar` (initials + deterministic color), stat bars, descriptions, pro badges, and filter/sort controls.
- **In-game bot adjustment modal** — Click the gear icon on any bot's nameplate at the table to open `BotProfileModal` with sliders for VPIP, PFR, aggression, bluff freq, creative freq, and 3-bet freq. Changes apply to the next hand.
- **Delete confirmation modals** — Nuxt UI 4 modals for session deletion (y/n) and lifetime data deletion (type "DELETE" to confirm). Lifetime stats auto-recalculate after deletion.
- **Bot simulation script** — `scripts/simulate.ts` runs headless bot-vs-bot games and generates PokerStars `.txt` files for analysis. Tracks per-bot VPIP, PFR, AF, and table-level stats. Usage: `npx tsx scripts/simulate.ts 1000 6`.
- **71 new tests** — `phase6-escalation.test.ts` (preflop escalation rates, backward compat) and `phase6-hero-adaptation.test.ts` (adaptation triggers, window gating, bounded magnitude). 737 total tests passing.

### Changed
- **Preflop calling rates fixed** — Flat-call range is now additive with 3-bet range (not overlapping). A single raise no longer folds the entire table. Continue rates: 30-50% for aggressive pros, 15-25% for tight players.
- **Postflop aggression factors fixed** — AF values now closely track persona config (was 3-4x config, now within 0.2x). C-bet and bluff rates properly scaled by aggression.
- **Monte Carlo runs increased** — Equity simulation: 300 → 500 runs. Hand probability simulation: 400 → 800 runs. More refined percentages in the stats panel.
- **Tooltip backgrounds fixed** — Added `h-auto` and `break-words` so multiline tooltip text no longer extends beyond the background.
- **Stats page redesigned** — Gradient headline card, cleaner grids, session drill-down navigation, hand cards (not table), tab badges with counts, board cards color-coded by street.
- **Pro player names anonymized** — All 19 pro persona names have swapped initials (e.g., "Tom Dwan" → "Dom Twan") to avoid identity appropriation. Fictional bot names unchanged.
- **`BotConfig` interface extended** — Added optional `threeBetFreq`, `fourBetFreq`, `fiveBetFreq`, `leak` fields. Populated from persona config at setup time. Eliminates `as any` casts.
- **`describeBotStyle()` extracted** — Moved from `SetupScreen.vue` to shared `app/utils/botDescriptions.ts` utility.

## [0.10.2] - 2026-03-29

### Changed
- **README fully rewritten** to reflect current state of the app:
  - Updated from "7 bot personas" to 25 (7 fictional + 18 pro) with full tables including consistency column
  - Updated from "10 pro bots" to 18 with all new additions (Coneymaker, Ceese, Sngar, Velbst, Eidel, Twan, Pantonius, Sguyen, Jhan, Benney)
  - Pro count now documented as configurable (0 / 1 / 2 / 3 / All), not hardcoded at 2
  - Added consistency system documentation
  - Added pre-action queuing and speed-after-fold documentation
  - Added PokerStars export documentation
  - Added hand improvement probabilities documentation
  - Test suite section updated: 666 tests across 14 files with realistic pipeline tests
  - Testing approach table: Simplified (100K) → Universal (500K) → Realistic (50K with real cards)
  - Future enhancements cleaned up: removed items already implemented (hand history, replayer, PokerStars export)
  - Configuration section updated: 25 personas, consistency field
  - Project structure updated: app.config.ts, app.vue, botDecision.ts, pokerStarsExport.ts, .env.example
  - Roadmap updated: Phases 1-5 done, Phase 3 partial
  - **Added poker glossary**: 20 terms (VPIP, PFR, AF, WTSD, equity, pot odds, implied odds, outs, SPR, Chen, OESD, gutshot, tilt, GTO, TAG, LAG, 3-bet, C-bet, value bet, semi-bluff, walk, position)

## [0.10.1] - 2026-03-29

### Added

#### Consistency System (Human Variance)
- New `consistency` field on every persona (0.88–0.99)
- Before each decision, rolls against consistency. On fail, bot makes a random off-strategy play — fold when they should call, raise with nothing, etc.
- Near-perfect (0.98-0.99): Ihil Pvey, Rhip Ceese, Serik Eidel — misplay ~1-2% of decisions
- Very disciplined (0.95-0.97): Solid Sam, Phellmuth (calm), Boyle, Pantonius, Jhan, Twan — 3-5%
- Mostly solid (0.92-0.94): Degreanu, Utu Sngar, Coneymaker, Paak, Asfandiari — 6-8%
- Inconsistent (0.88-0.91): Wild Wendy, Jellande, Mike the Mouth, Ncotty Sguyen — 9-12%
- Random actions are weighted: facing a bet → 40% fold / 40% call / 20% raise; unchallenged → 60% check / 40% random bet
- Simulates fatigue, distraction, overconfidence, and bad reads in a single knob

## [0.10.0] - 2026-03-29

25 personas, 18 pro bots, PokerStars export, universal tests, all 517 tests passing.

### Added

#### 8 New Pro Bots (18 pro total, 25 overall)
- **Mhris Coneymaker** (VPIP 30%, tilt 1.1x) — Online grinder who changed poker. Solid fundamentals, occasional overplays.
- **Rhip Ceese** (VPIP 24%, tilt 0.3x) — Legendary all-around player. Near-zero leaks. Ice cold under pressure.
- **Utu Sngar** (VPIP 26%, tilt 1.0x) — Genius reads, fearless aggression, erratic brilliance impossible to predict.
- **Sanessa Velbst** (VPIP 25%, tilt 0.8x) — Fearless aggressor. 3-bets relentlessly, rarely backs down.
- **Serik Eidel** (VPIP 21%, tilt 0.3x) — Quiet assassin. Tight, patient, almost untiltable.
- **Dom Twan** (VPIP 31%, tilt 0.5x) — "durrrr" hyper-LAG. Massive bluffs, fearless, constant pressure.
- **Aatrik Pantonius** (VPIP 24%, tilt 0.4x) — Finnish ice. Calm, precise, positionally disciplined.
- **Ncotty Sguyen** (VPIP 30%, tilt 1.2x) — Loose-aggressive with flair. Gambles, tilts on bad beats.
- **Cohnny Jhan** (VPIP 22%, tilt 0.5x) — Old-school TAG. Traps, patient, consistent.
- **Krynn Benney** (VPIP 25%, tilt 0.6x) — Modern GTO high-roller. Creative lines, mixes frequencies.

#### PokerStars Hand History Export
- Full PokerStars-format `.txt` export compatible with PokerTracker, Hold'em Manager, Equilab
- Per-hand, per-session, and lifetime export buttons
- Hand detail in stats page now displays PokerStars format instead of raw action log
- Color-coded: street headers yellow, hero deal amber, winner green, losers red, folders gray

#### Universal Persona Tests (196 new tests)
- Every persona (25 bots) tested for VPIP, PFR, fold rate, raise rate alignment with config
- PFR never exceeds VPIP, no degenerate fold rates, valid actions only
- Raise amounts never exceed stack across random scenarios
- VPIP ordering, aggression ordering, and bluff ordering match config across all bots
- Position awareness: all bots check sometimes unchallenged, fold sometimes to big bets

#### Pro Count Selector
- Quick-select: 0 / 1 / 2 / 3 / All pros per table (default 2)
- Options adapt to player count

#### Pre-Action Queuing
- "Pre-fold" and "Pre-check/call" buttons while bots are acting
- Queued action auto-executes when hero's turn arrives
- Cancel button to change your mind before your turn

#### Speed After Fold
- Bot thinking: 150-350ms (was 800-2000ms) after hero folds
- Street advancement, end hand, and postflop start all accelerated ~5x

### Changed
- Play-by-play now includes all player hole cards in a DEAL section at the top
- Hand detail in stats uses PokerStars format with labeled streets and seat summaries
- Tooltip styling: solid dark background (#030712), max-width 280px, word wrap, z-index 9999
- Pro bot detection uses fictional-name exclusion (future-proof for adding more pros)
- Tilt caps raised to VPIP 65%, aggression 3.0 for extreme tilt scenarios
- Renamed to "No Limit Hold'em Simulator" everywhere
- Bust screen delayed until after showdown results display
- Winner info (name, cards, amount) shown for every outcome
- "Buy More Chips" / "Cash Out" options when hero busts at showdown

### Fixed
- All 517 tests passing (was 23 stub failures from phase1-seats and phase2-evaluator)
- Stub test files wired to real implementations
- JSDoc comments updated across all files to match actual code

## [0.9.2] - 2026-03-29

### Changed
- **Renamed to "No Limit Hold'em Simulator"** everywhere — page title, meta tags, OG image, setup screen, README, config
- **Bust screen delayed until after showdown** — when hero hits 0 chips, showdown results display first (winner, cards, financials). Then two options appear:
  - "Buy More Chips ($200)" — rebuys at the same table, starts a new session
  - "Cash Out" — saves session, shows bust screen with summary
- **Winner info shown for every outcome** — win, loss, or fold. Stats panel at showdown shows winner's name, hole cards, and pot won alongside hero's financials. Stays visible until Deal Next Hand.

### Fixed
- Bust screen no longer appears before the hand resolves
- Hero no longer eliminated from the table before seeing showdown results
- SetupScreen initialization order: `proBots` defined before `generateDefaultBots` call

## [0.9.1] - 2026-03-29

### Changed
- **Setup screen shows full table roster** — all active bots listed with seat number, name, PRO badge, VPIP, aggression, and inline swap dropdown. No need to open Advanced to see or change who's playing.
- **"Shuffle Players" button** always visible above the player list — click repeatedly to randomize the mix. Shows pro/fictional count summary.

## [0.9.0] - 2026-03-29

Pro player bots with real-world playstyles and per-persona tilt.

### Added

#### 10 Pro Player Bots
- **Hill Phellmuth** (VPIP 20%, tilt 2.5x) — Near-GTO baseline but goes on massive tilt after just 1-2 losses. Becomes a maniac when frustrated.
- **Naniel Degreanu** (VPIP 32%, tilt 0.5x) — Loves suited connectors from any position. Highest creative frequency among pros. Very tilt-resistant.
- **Ihil Pvey** (VPIP 23%, tilt 0.3x) — Near-perfect play with rare, unpredictable mistakes. Almost untiltable — needs 10+ consecutive losses. The hardest bot to exploit.
- **Boyle Drunson** (VPIP 28%, tilt 0.4x) — Old-school power poker. Traps with monsters, overvalues top pair. Stoic under pressure.
- **Tennifer Jilly** (VPIP 30%, tilt 0.7x) — Unpredictable tight/loose mix. Plays position well but occasionally overcommits with draws.
- **Lhil Paak** (VPIP 27%, tilt 0.6x) — Unorthodox and analytical. Highest creative frequency of all bots. Float bets, delayed aggression, hard to put on a hand.
- **Entonio Asfandiari** (VPIP 29%, tilt 0.9x) — Charismatic aggressor. Constant pressure with well-timed bluffs but can overplay position.
- **Kabe Gaplan** (VPIP 26%, tilt 0.8x) — Steady, intelligent, solid fundamentals. Rarely makes big mistakes but predictable bet sizing.
- **Bean-Robert Jellande** (VPIP 36%, tilt 1.4x) — Fearless gambler. Plays wide, bets big, loves action. Will bluff massive pots but tilts when caught.
- **Mike the Mouth** (VPIP 28%, tilt 2.2x) — "The Mouth." Solid player who self-destructs on tilt. Explosive outbursts lead to reckless all-ins and wild bluffs.

#### Per-Persona Tilt System
- Each bot has a `tiltMultiplier` that scales how fast they tilt and how hard it hits
- Phellmuth (2.5x): tilts after 1 loss, massive stat swings
- Pvey (0.3x): needs 10+ losses, barely changes even when tilted
- Tilt trigger threshold, severity, and effect magnitude all scale per bot
- Caps raised: VPIP 65%, aggression 3.0, bluffFreq 50% to accommodate extreme tilt

#### Table Composition Rules
- Max 2 pro bots per randomly generated table
- No duplicate personas — every bot at the table is unique
- 17 total personas (7 fictional + 10 pro) — enough for any table size
- Users can manually swap any bot via the Advanced setup section

#### Pro Bot Tests (46 new tests in `phase4-pro-bots.test.ts`)
- All 9 pros exist with valid fields, PFR <= VPIP
- Per-persona behavioral verification: Phellmuth, Degreanu, Pvey, Drunson, Jilly
- Comparative ordering: VPIP, tilt multipliers, creative frequency, aggression
- Tilt multiplier mechanics: faster trigger at high mult, larger effect, default 1.0 unchanged
- Table composition: max 2 pros verified over 100 random generations, no duplicates

## [0.8.1] - 2026-03-29

### Fixed
- **Delete all stats now actually deletes** — Supabase RLS was missing DELETE policies on `hands` and `sessions` tables. Deletes were silently rejected. Added `"Users can delete own hands"` and `"Users can delete own sessions"` policies.
- **Stale data after delete** — localStorage and local state fully cleared on delete. Navigating back to stats page no longer shows deleted data.
- **Delete session** also clears localStorage if the deleted session was the active one.
- Error logging added for failed Supabase deletes (visible in browser console).

## [0.8.0] - 2026-03-29

Hand replay, email/password auth, stat tooltips, and UI improvements.

### Added

#### Hand Replay (`/replay`)
- Click "Replay" on any hand in the stats page to re-live it
- Same hole cards, same board, same players and positions
- Bot decisions replay using the same AI engine (probabilistic — may differ slightly each replay)
- Hero gets full bet controls at each decision point to try different lines
- Ready screen shows original hand summary before starting
- Comparison panel at showdown: Original result vs Replay result with profit difference
- Side panel shows original play-by-play alongside replay play-by-play
- "Replay Again" button to try the same hand multiple times
- Works with both localStorage and Supabase hand data

#### Email/Password Authentication
- Sign up / sign in form on setup screen alongside GitHub OAuth
- Password requirements: 8+ chars, uppercase, lowercase, number
- Real-time validation feedback while typing
- Supabase handles bcrypt hashing server-side (passwords never stored in plaintext)
- Prevents duplicate emails across auth methods
- Forgot password flow via Supabase reset email

#### Stat Tooltips (Nuxt UI UTooltip)
- Equity: explains Monte Carlo simulation methodology
- Chen Score: explains the preflop hand strength formula
- Position: context-specific guidance (BTN=wide range, UTG=top 15%, etc.)
- Pot Odds: explains ratio and when calling is profitable
- SPR: explains stack-to-pot ratio and commitment thresholds
- Draws & Outs: explains draws, outs, and improvement chances
- Chance to Improve: explains the probability simulation
- Recommendation: explains the color-coding system
- All labels have dotted underline + cursor-help for discoverability

#### Betting Tooltips
- All main action buttons (Fold/Check/Call/Raise) have explanatory tooltips
- Preset buttons show "Raise to $X" or explain why disabled
- All-in button shows full amount

### Changed
- Recommendation reasoning text is now color-coded: green (confident), yellow (marginal), red (fold)
- Turn/thinking indicators moved from stats column to between table and bet controls
- Simplified auth: removed guest mode, two clear options (signed in or not)
- Setup screen shows prominent GitHub sign-in button + email/password form for non-authenticated users
- Stats page shows localStorage data for anonymous users, Supabase data for authenticated users
- Min-raise formula fixed: BB-based instead of doubling current bet
- Pot-fraction presets show real amounts and are disabled when below min-raise

### Fixed
- Hands not saving to Supabase (FK constraint — session must exist before hand insert)
- UColorModeToggle → UColorModeButton (Nuxt UI v4)
- URange → USlider (Nuxt UI v4)
- onUnmounted lifecycle warning (moved to onBeforeUnmount)
- Recommendation showing CHECK when facing a bet (now properly context-aware)
- Betting round not ending after opponent calls hero's raise (needsToAct reinit bug)
- Negative wagered amount in win stats
- Community cards showing after early win (board now freezes at ending street)
- Preset buttons not raising immediately on click

## [0.7.1] - 2026-03-29

### Added
- **"Your Turn" indicator** above stats panel — amber pulsing dot with call amount or check hint

### Changed
- **Thinking indicator** moved from under the table to above the stats panel (right column) — larger dots, bot name prominent, animated progress bar
- **Game state preserved** when navigating to `/stats` via KeepAlive — "Back to Table" returns to exact game state (cards, bets, street all intact)
- Timeout timer pauses while on stats page, resumes on return
- Added `@vue/devtools-core` and `@vue/devtools-kit` to Vite optimizeDeps

## [0.7.0] - 2026-03-29

GitHub OAuth, guest mode, hand replay, action logging, and auth UI improvements.

### Added

#### GitHub OAuth Login
- Sign in with GitHub to persist stats across devices and browsers
- GitHub username shown in green with green dot when authenticated
- Sign-out reverts to anonymous session (app keeps working)
- OAuth redirect flow via Supabase — works on both localhost and Netlify

#### Guest Mode
- Toggle on setup screen: "Play without saving — no stats tracked, no Supabase"
- Button changes to "Play as Guest"
- All Supabase saves skipped: no session init, no hand recording, no auto-save
- Top bar shows "Guest Mode" badge instead of connection status
- Stats link hidden in guest mode

#### Hand Action Logging & Replay
- Every action recorded during gameplay: folds, checks, calls ($), raises ($), all-ins
- Street markers logged: "--- FLOP: A♠ K♦ 7♣ ---", "--- TURN: 2♥ ---", etc.
- Actions stored in Supabase `hands.actions` column (text array)
- Stats page hands tab: click any row to expand detailed view
  - Large hole cards, board, position, pot, profit
  - Scrollable play-by-play log with street transitions highlighted in yellow
- Included in JSON/CSV exports

#### Export on Stats Page
- **Lifetime export**: JSON (full dump with stats, positions, all sessions + hands) and CSV (flat hand table)
- **Per-session export**: JSON and CSV buttons on each session card
- All via browser file download

### Changed

#### Auth Status Indicator
- **Anonymous sessions**: Yellow dot + "Local" (no Supabase branding). Click to see GitHub sign-in option.
- **GitHub sessions**: Green dot + username. Click for sign-out and stats link.
- **Connecting**: Yellow pulsing dot. **Offline**: Red dot.
- Dropdown menu only shows relevant options per auth state

## [0.6.0] - 2026-03-29

Hero timeout, bust-out handling, re-buy, and data deletion.

### Added

#### Hero Timeout (5 min configurable)
- 5-minute inactivity timer resets on every hero action (fold/check/call/raise)
- On timeout: auto-folds current hand, saves session, shows pause screen
- Pause screen shows session summary (hands, stack, profit) with Resume or End Session buttons
- Timeout duration configurable via `config.session.heroTimeoutMs`

#### Bust-Out & Re-Buy
- Hero reaching 0 chips triggers bust-out screen
- Session saved automatically on bust-out
- Re-buy button: starts a new session at original starting stack
- Re-buy is a separate session — bust-out P&L tracked independently
- Multiple bust-outs + re-buys show as separate sessions in lifetime stats
- Lifetime profit = sum of all session profits (including negative bust-out sessions)

#### Data Deletion (Stats Page)
- **Delete All**: Removes all sessions and hands from Supabase with confirmation dialog
- **Delete Session**: Per-session delete with inline confirmation
- Lifetime stats recalculate automatically after deletion (computed from remaining data)
- localStorage also cleared on full delete

#### Session Tests (19 new tests in `phase5-session.test.ts`)
- Timeout: fires after 5 min, resets on activity, doesn't fire with continuous play, no duplicate timers
- Bust-out: detected at 0 chips, not triggered with positive chips, all-in loss vs win
- Re-buy: fresh stack, new session ID, independent P&L, multiple bust-outs tracked
- Session recording: all fields captured, folded = 0 profit, stats accumulate, peak stack tracked
- Data deletion: session + hands removed together, delete all empties everything, lifetime stats zero after delete

### Changed
- Game phase now includes 'timeout' and 'busted' states
- `config.session` section added with `heroTimeoutMs`, `autoSaveIntervalMs`, `rebuyEnabled`

## [0.5.1] - 2026-03-29

### Added

#### Full Stats Page (`/stats`)
- Dedicated page at `/stats` with cross-session analytics from Supabase
- **Overview tab**: Lifetime hands played, total profit, win rate, sessions count, biggest win/loss, avg pot size, results breakdown bars, profit trend chart (last 50 hands as bar sparkline), performance by position (win rate + profit per position)
- **Sessions tab**: Session history cards showing stake level, player count, hands played, W/L, profit
- **Hands tab**: Sortable table with hand #, hole cards, board, position, result badge, profit, pot size, timestamp
- Linked from both the setup screen ("View Stats") and the in-game top bar (chart icon)
- Works on Netlify — all data fetched client-side from Supabase, no server needed

## [0.5.0] - 2026-03-29

Supabase integration, session stats tracking, and CSV/JSON export.

### Added

#### Supabase Integration
- Anonymous auth — auto-creates a user per browser, no login required
- Database tables with Row Level Security:
  - `sessions`: id, user_id, stake_level, player_count, stacks, hands played/won/lost, profit
  - `hands`: hole_cards, board, result, profit, position, pot_size, played_at
- Every hand saved to Supabase in background (localStorage as fallback)
- Session summary saved on exit or reset
- Indexes on user_id, session_id, played_at for fast cross-session queries
- `.env` file for credentials (gitignored), `.env.example` included

#### Session Stats Tab (Stats Panel)
- Hands played counter (large, prominent)
- Running profit/loss with color coding (+green / -red)
- Win/Loss/Fold breakdown with visual progress bars
- Bankroll tracker: current stack, peak stack, starting stack
- Win rate percentage
- Supabase connection indicator (green dot = syncing, gray = local only)
- Export JSON button — full session data including every hand
- Export CSV button — tabular hand history for spreadsheet analysis
- New Session button — saves current to Supabase, resets counters

#### Session Stats Composable (`app/composables/useSessionStats.ts`)
- `initSession()` — starts a new session with stake/player config
- `recordHand()` — logs result, updates counters, saves to Supabase
- `downloadJSON()` / `downloadCSV()` — browser file download
- `resetSession()` — saves to cloud, starts fresh
- Auto-saves to localStorage on every change (survives refresh)

### Changed
- Stats panel now has 4 tabs: Live, Session, Ranges, Table (was 3)
- `endHand()` records hand results for session tracking
- `backToSetup()` saves session to Supabase before navigating away

## [0.4.0] - 2026-03-29

Tilt system — bots go on tilt after consecutive losses or big pot losses.

### Added

#### Tilt System (`app/utils/botDecision.ts`)
- **Consecutive loss trigger**: After N losses in a row (default 3, configurable), bot enters tilt
- **Big pot loss trigger**: Losing >30% of stack in a single hand triggers immediate full tilt
- **Severity scaling**: Mild tilt (3 losses, 50% boosts) and full tilt (5+ losses or big loss, 100% boosts)
- **Tilt effects** (additive modifiers to base profile):
  - VPIP widens by up to 8% (plays more junk hands, even from UTG)
  - PFR increases by up to 4% (raises looser preflop)
  - Aggression boost of 0.3 (bets and raises more postflop)
  - Bluff frequency increases by 6% (more reckless bluffs)
  - Creative frequency increases slightly (more unorthodox plays)
- **Decay**: Tilt lasts 3-6 hands (configurable, random), then clears
- **Win reset**: Winning resets consecutive loss count but doesn't instantly cure active tilt
- **Safety caps**: VPIP capped at 60%, aggression at 2.5, bluffFreq at 40%
- **Visual indicator**: "TILTED" (orange) or "FULL TILT" (red, pulsing) badge on player seat, red-tinted nameplate border

#### Tilt Configuration (`holdem.config.ts`)
- `tilt.consecutiveLosses`: Number of losses to trigger (default 3)
- `tilt.bigLossThreshold`: Fraction of stack lost to trigger (default 0.30)
- `tilt.mildTiltThreshold` / `tilt.fullTiltThreshold`: Severity breakpoints
- `tilt.aggressionBoost`, `tilt.vpipWiden`, `tilt.bluffBoost`, `tilt.pfrBoost`: Effect magnitudes
- `tilt.decayHands`: Duration range [min, max]

#### Tilt Tests (26 new tests in `phase4-tilt.test.ts`)
- Trigger conditions: consecutive losses, big pot loss, configurable threshold
- Severity: mild vs full, escalation with continued losses
- Decay: per-hand countdown, clears at 0, duration within configured range
- Profile modification: VPIP/PFR/aggression/bluff all increase, caps enforced
- Behavioral impact (100K-hand simulations): tilted Tony has higher VPIP, more bluffs, more raises than base; mild tilt < full tilt effect; even Solid Sam plays looser on full tilt

### Changed
- Tilt config expanded: added `consecutiveLosses`, `bluffBoost`, `pfrBoost`, `mildTiltThreshold`, `fullTiltThreshold` (was only `triggerThreshold` and `aggressionBoost`)
- Bot decision engine now applies tilt modifiers before making decisions
- `endHand()` tracks wins/losses and updates tilt state for all bots

## [0.3.1] - 2026-03-29

### Changed
- Bot behavior tests now simulate 100,000 hands per persona (was 1,500). Runs in 146ms total. Confidence intervals are within ~1% of configured values at this sample size.
- Updated README and CHANGELOG to reflect 100K sample size

## [0.3.0] - 2026-03-29

Bot decision engine with statistical alignment, bluff awareness, and 46 behavioral tests.

### Added

#### Bot Decision Engine (`app/utils/botDecision.ts`)
- Extracted bot decision logic into standalone, testable utility
- Preflop decisions weighted by VPIP (call probability) and PFR (raise probability)
- Postflop decisions use independent random rolls for bluff bets, value bets, and calls
- Bluff frequency now has direct, measurable impact on bluffing behavior
- `bluffFreq` drives a dedicated bluff-bet path (separate from aggression-based value bets)
- Bluff raises when facing bets scale with bluffFreq * aggression
- Tight players fold to large bets proportional to (1 - VPIP)
- Call probability factors in pot odds (better odds = more calls)

#### Bot Behavior Statistical Tests (46 new tests)
- 1,500-hand simulations per persona via `simulateBotStats()`
- Per-persona verification: Tight Tony, Loose Lucy, Aggressive Alex, Calling Carl, Wild Wendy, Solid Sam
- Comparative ordering: VPIP order, bluff order, raise rate order all match config
- Preset archetype distinctness: Nit/Tight/TAG/LAG/Loose-Passive/Maniac
- Bluff sensitivity: increasing bluffFreq measurably increases observed bluff rate
- Decision function unit tests: valid actions, stack limits, passive checking, nit folding

#### README Bot Behavior Section
- Detailed explanation of the decision engine (preflop + postflop logic)
- Why behavior is accurate (1,500-hand statistical simulations)
- Full test coverage table by category (46 tests)

### Changed
- Bot decisions in game now use the extracted `decideBotAction()` from `botDecision.ts` instead of inline logic
- Postflop bluff decisions use independent random rolls (not shared with aggression path)

## [0.2.0] - 2026-03-29

Betting flow overhaul, visual improvements, and expanded test coverage.

### Added

#### Visible Betting Rounds
- Bots act in sequence with 0.8-2s thinking delays, visible around the table
- Active player seat pulses with green ring and scale-up animation
- Colored action badges per player: FOLD (red), CHECK (gray), CALL (blue), RAISE (green), ALL-IN (amber with pulse), SB/BB (muted)
- "X is thinking..." indicator with bouncing dot animation in a dark pill container
- Folded players: hole cards disappear, seat dims to 30% with grayscale, "Folded" label shown
- Eliminated players (0 chips) removed from table entirely between hands

#### Betting State Machine
- `needsToAct` set tracks which players must still act each street
- A raise re-adds all other active players to the set (reopens action)
- Street advances only when every active player has acted (set is empty)
- Prevents premature card reveals -- flop/turn/river only dealt after betting completes
- Proper flow: preflop betting -> flop -> flop betting -> turn -> turn betting -> river -> river betting -> showdown

#### Hand Ranges (Stats Panel -- Ranges Tab)
- Authentic 6-max cash game opening ranges by position (UTG 15% through BTN 42%)
- All 169 starting hands ranked by expected value
- Expandable lists categorized by pairs, suited, offsuit
- Hero hand in-range indicator
- Facing-aggression ranges: 3-bet (8%), call-vs-3-bet (12%), 4-bet (3.5%), 5-bet (1.5%)

#### Opponent Stats (Stats Panel -- Opponents Tab)
- Per-player HUD: VPIP, PFR, Aggression Factor, Went-to-Showdown %
- Player type and aggression labels with strategic reads

#### Pot Odds & SPR
- Pot odds: ratio, percentage, required equity, pass/fail verdict against live equity
- SPR (Stack-to-Pot Ratio) with low/medium/high strategic guidance

#### Clickable Recommendations
- FOLD, CHECK, CALL badges in stats panel are clickable buttons when it's hero's turn
- "click to fold/check/call" hint text shown
- RAISE remains display-only (amount is always custom via slider)

#### Street Betting Tests (31 new tests)
- `needsToAct` state machine: add/remove players, raise reopens, folded/all-in excluded
- Street progression: correct card counts, no advancement until betting completes
- Action order: preflop at UTG, postflop left of dealer, skips folded
- Edge cases: heads-up, 3-bet pots, everyone checks, single player remaining
- Full hand simulation: 4 betting rounds before showdown, early end on folds

### Changed

#### Cards
- Simplified design: rank in corners + large centered suit symbol (no pip grids)
- Red for hearts/diamonds, black for clubs/spades
- Increased sizes: small 64x88px, medium 80x112px, large 96x136px
- More spacing between hole cards

#### Table Layout
- Seats now arranged clockwise (was counter-clockwise)
- BTN -> SB -> BB flows left-to-right from hero's perspective, matching real poker
- Randomized dealer position at game start (was always seat 0)
- Postflop start seat finds first active player left of dealer (skips folded)

#### Action Badges
- Repositioned above cards (absolute, z-20) to prevent overlap with other elements
- Removed chip stack visuals from seat area to reduce clutter

### Fixed
- Blank card faces in dark mode: clubs/spades no longer use `dark:text-gray-100` on white card background
- Betting rounds completing prematurely: `allMatched` check at 0 >= 0 caused streets to advance before anyone acted
- Config import path: `holdem.config.ts` moved to project root with `@config` alias

## [0.1.0] - 2026-03-29

Initial release -- Phase 1 visual foundation with simulated betting, real-time hand analysis, and bot configurator.

### Added

#### Poker Table & Layout
- Emerald felt table with walnut rail, gold accents, and radial green glow
- Polar-coordinate seat layout engine supporting 2-8 players
- Position badges: D, SB, BB, UTG, UTG+1, MP, MP+1, CO with correct assignment for all table sizes including heads-up
- Light/dark mode via Nuxt UI (table felt stays emerald in both modes)

#### Playing Cards
- Clean, bold card design: rank in corners + large centered suit symbol
- Red for hearts/diamonds, black for clubs/spades
- CSS 3D flip animation (face/back)
- Click-to-peek: flip any opponent's cards to study their hand

#### Deck & Dealing
- Fisher-Yates shuffle with chi-squared verified uniformity (10,000-deal statistical tests)
- Burn cards before flop, turn, and river
- Authentic deal sequence: Preflop -> Flop (3) -> Turn (1) -> River (1) -> Showdown
- Hero cards face-up, opponents face-down until showdown or peek

#### Betting Controls
- Fold / Check / Call buttons with live amounts
- Raise presets: 1/4 pot, 1/2 pot, 3/4 pot, pot, all-in
- Continuous slider from min-raise to all-in (steps by BB)
- Custom exact-amount input with keyboard enter support
- All amounts clamped: never below min-raise, never above stack

#### Simulated Betting Rounds
- Bots act in sequence with 0.8-2s thinking delays
- Active player seat pulses with green ring and scale-up
- Colored action badges per player: FOLD (red), CHECK (gray), CALL (blue), RAISE (green), ALL-IN (amber)
- Folded players: cards disappear, seat dims with grayscale, "Folded" label
- Eliminated players (0 chips) removed from table between hands
- Randomized dealer position at game start
- Preflop action starts left of BB; postflop starts left of dealer
- Blinds posted visually with SB/BB badges

#### Real-Time Hand Analysis (Stats Panel -- Live Hand Tab)
- Chen score with preflop tier badge (Premium / Strong / Playable / Marginal / Trash)
- Contextual hand descriptions ("Top Pair, Ace-kicker", "Nut Flush Draw")
- Monte Carlo equity estimation (300 iterations, adaptive to 500 in close spots)
- Draw detection: flush draws, straight draws (OESD/gutshot), overcards, set draws
- Outs counting with deduplication for overlapping draws
- Hit probability by next card and by river (exact calculation)
- Rule of 2/4 quick reference
- Pot odds: ratio, percentage, required equity, pass/fail verdict vs live equity
- SPR (Stack-to-Pot Ratio) with strategic guidance
- Action recommendation per street: FOLD / CHECK / CALL / RAISE with reasoning
- FOLD, CHECK, CALL recommendations are clickable buttons when it's hero's turn

#### Hand Ranges (Stats Panel -- Ranges Tab)
- Authentic 6-max cash game opening ranges by position (UTG 15% -> BTN 42%)
- All 169 starting hands ranked by expected value
- Expandable hand lists categorized by pairs, suited, offsuit
- Hero hand in-range indicator per range
- Facing-aggression ranges: 3-bet (8%), call-vs-3-bet (12%), 4-bet (3.5%), 5-bet (1.5%)

#### Opponent Stats (Stats Panel -- Opponents Tab)
- Per-player HUD: VPIP, PFR, Aggression Factor, Went-to-Showdown %
- Player type labels (Nit, Tight, Solid, Loose, Very Loose)
- Aggression labels (Passive, Balanced, Aggressive, Hyper-aggressive)
- Strategic reads based on stat combinations

#### Bankroll Display
- Prominent stack counter in top bar
- Running P&L with +/- from starting stack, color-coded green/red

#### Setup Screen
- Hero name input
- Opponent count slider (1-7 bots)
- 6 stake levels: Micro ($0.25/$0.50) through Nosebleed ($25/$50)
- Stack depth slider: 50-200 BB
- Light/dark mode toggle

#### Bot Configurator (Advanced Setup)
- 7 named personas: Tight Tony, Loose Lucy, Aggressive Alex, Calling Carl, Tricky Tina, Solid Sam, Wild Wendy
- 6 archetype presets: Nit, Tight, TAG, LAG, Loose-Passive, Maniac
- Custom sliders per bot: VPIP (10-50%), PFR (5-40%), Aggression (0.3-2.0), Bluff Frequency (3-30%), Creative Frequency (1-15%)
- Dynamic bot names that auto-update when stats drift from preset
- Plain-English playstyle descriptions that update in real-time
- Randomize All / All Same quick actions

#### Configuration
- Single source of truth: `holdem.config.ts` at project root
- All stakes, personas, presets, equity thresholds, bet sizing, tilt mechanics, animation timing, and stats thresholds centralized

#### Hand Evaluator Engine
- Full 5-card evaluator: all 9 hand ranks (high card through straight flush)
- Best-of-C(n,5) selection from 5-7 cards
- Wheel (A-2-3-4-5) scored as 5-high straight
- Steel wheel detected as straight flush
- Royal Flush named correctly
- Kicker tie-breaking for all hand types

#### Testing (Vitest)
- Phase 1: Seat layout and position labels for all table sizes
- Phase 2 Deck: Chi-squared shuffle uniformity, positional bias, suit correlation, burn card verification, deal integrity for 2-8 players
- Phase 2 Evaluator: All 9 hand ranks, edge cases, tie-breaking, best-five selection, performance benchmarks
- Phase 2 Random Hands: 10K-hand distribution, multi-player showdown correctness, rank ordering, split pot detection, 5K-deal crash resilience
- Phase 3 Betting: Blind posting, min-raise enforcement, raise preset clamping, bet guards, side pot calculation, bust-out handling
- Phase 4 Bot AI: Persona validation, position-based range widths, escalation narrowing, equity threshold ordering, bet sizing logic, tilt mechanics
- Phase 5 Stats: VPIP/PFR calculation, aggression factor, pot odds, outs counting, probability math, BB/hand metric

#### Deployment
- Nuxt 4 SPA (`ssr: false`) with `nuxt generate` for static output
- Netlify config with SPA redirect rule
- OG image (SVG source + 1200x630 PNG) with meta tags for social sharing

#### Documentation
- Comprehensive README with feature list, tech stack, project structure, test suite details, and roadmap
- Full 6-phase design document in `docs/holdem-simulator-design.md`

[Unreleased]: https://github.com/cschweda/metaincognita-holdem/compare/v0.20.0...HEAD
[0.20.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.18.1...v0.19.0
[0.18.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.17.2...v0.18.0
[0.17.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.17.1...v0.17.2
[0.17.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.16.1...v0.17.0
[0.16.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.15.3...v0.16.0
[0.15.3]: https://github.com/cschweda/metaincognita-holdem/compare/v0.15.2...v0.15.3
[0.15.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.15.1...v0.15.2
[0.15.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.13.2...v0.14.0
[0.13.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.12.2...v0.13.0
[0.12.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.10.2...v0.11.1
[0.10.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/cschweda/metaincognita-holdem/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/cschweda/metaincognita-holdem/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/cschweda/metaincognita-holdem/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/cschweda/metaincognita-holdem/releases/tag/v0.1.0
