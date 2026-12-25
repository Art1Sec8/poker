# Poker

[![CI](https://github.com/Art1Sec8/poker/actions/workflows/ci.yml/badge.svg)](https://github.com/Art1Sec8/poker/actions/workflows/ci.yml)

A Pot-Limit Omaha and Texas Hold'em trainer with a phone-first graphical table. Play against AI opponents or with family in a shared room, drill preflop ranges, quiz yourself on spots, and run equity calculations. Built with Next.js, React, and socket.io. The app opens on Omaha; the PLO / Hold'em toggle switches variant.

## Features

- **Play** (`/play`): heads-up or multiway against AI with a turn timer, hand history, and an optional AI coach that grades each decision. Opponents default to **Shark**, which plays by equity and pot odds, raises its strong hands, and bluffs in position; pick Regular or Fish for an easier table.
- **Range Academy** (`/ranges`): explore, drill, and learn preflop opening ranges by position on a hand matrix with a scorecard.
- **Coach** (on the Play table): grades every decision you make against the AI using equity and pot odds, with no API key needed. Each hand ends with a review, mistakes are saved to Hand History, and your leaks are totalled with a link to the drill that fixes them. Switch the Coach on for a live read before you act. With `ANTHROPIC_API_KEY` set, an AI coach adds written reasoning.
- **Pot odds at a glance**: whenever you face a bet, the table shows the price of the call and the equity you need to break even.
- **Family hands in history**: hands from the family table are saved to Hand History on your own phone, with the coach's private review.
- **iPhone app**: the same app in a native shell for TestFlight, with training and solo play working offline. See [docs/ios.md](docs/ios.md).
- **Session summary** (on the Play table): tap Exit to see the session in big blinds, how many decisions the coach graded, and a link to fix the mistakes it found.
- **Avatars, sound and haptics**: pick an avatar for the table (AI seats get their own). Optional table sounds and a vibration when it is your turn; the switch is on the setup and lobby screens.
- **Fix my mistakes** (on Drills): every decision the coach marks as a mistake is saved and comes back as a question. Answer it right and it leaves the list.
- **Results** (on Hand History): a running graph of big blinds won against the AI, with win rate per 100 hands.
- **How to play** (`/help`): the rules, the buttons, the Omaha two-card rule and hand rankings for anyone new at the table.
- **Solver Trainer** (`/solver`): turn and river spots, heads-up, solved on your device with a real game-theory solver (CFR+). Pick a play and see how often a perfect strategy takes each action with your exact hand, what each is worth in chips, and what your whole range does. PLO and Hold'em. Ranges are sampled and bets are half pot, pot and one raise (all-in, or pot-sized in PLO). Turn spots play out every river card, with one river bet size. Saved hands that were heads-up on the turn or river can be solved the same way from hand history.
- **Solve your own hands** (in Hand History): any saved hand that was heads-up on the turn or river has a "Solve the turn" or "Solve the river" button. It shows the solver's play with the hand you held, marks what you did, and says how many chips it gave up.
- **Omaha Drills** (`/train`): endless generated PLO spots graded with exact maths. Five drills: reading the nuts, counting nut outs, flop equity, pot odds from counted outs, and preflop hand strength. Accuracy is tracked per drill and mixed practice deals more of your weakest one.
- **Quiz** (`/quiz`): scenario-based decision quiz.
- **Equity** (`/equity`): Monte Carlo equity calculator for Hold'em and PLO.
- **History** (`/history`): replay past hands.
- **Multiplayer** (`/multiplayer`): room-based play over websockets. A phone that sleeps or reloads gets its seat and chips back (held for 15 minutes), busted players can rebuy, and a standings sheet shows everyone's net result. AI seats act one at a time, and a coach review of your own decisions is private to you. The room screen has an invite button that shares `/multiplayer?room=CODE`, which prefills the code for whoever opens it.
- **Table aids:** a four-colour deck, a live read of your hand (suitedness and shape preflop, made hand after the flop), and a glowing ring on the exact two hole cards and three board cards that make it.

## Running locally

```bash
npm install
npm run dev:server     # Next.js + socket.io on http://localhost:3000
```

`npm run dev` starts Next.js alone without the socket server (no multiplayer). `npm run dev:clean` is a self-healing start that clears the `.next` cache and restarts if the dev build corrupts.

## Environment

| Variable | Needed for |
| --- | --- |
| `ANTHROPIC_API_KEY` | The AI coach (`/api/coach`). Everything else works without it. |
| `PORT` | Server port, defaults to 3000. |
| `COACH_FEED_ENABLED` | Set to `1` to allow the local coaching feed (`/api/coach-feed`) in a production build. Off by default. |
| `HOST` | Addresses to listen on, comma-separated (for example `127.0.0.1,192.168.1.107`). Leave unset to listen on every address. Set it when another program already holds the port on one address, such as Tailscale serve on the tailnet address. |
| `USAGE_STATS` | Set to `1` to record private usage stats (page views, load times, feature use, errors) to `usage.jsonl` on the server, shown at `/stats`. Nothing leaves the server, and no names, cards or chat are recorded. Off by default. |

## Tests

```bash
npm test               # Vitest unit tests: evaluators, betting, game state, side pots, equity, RNG
npm run test:e2e       # Playwright: builds and serves on :3100, then runs the browser suite
npm run test:e2e:prod  # same browser suite against the live Railway deploy
```

The Playwright suite runs every test on a desktop and a mobile viewport. It covers:

- **Smoke:** every route renders, home cards and bottom nav navigate.
- **Play vs AI:** deterministic hands via `/play?seed=N`. Checking down to a known showdown, losing to a named hand, folding to a turn bet, replaying the same seed, and the coach panel with a mocked coach API.
- **Equity:** AA vs KK in Hold'em and AAKK double-suited vs JT98 in PLO, asserted as ranges because the calculator is Monte Carlo.
- **Range Academy:** explore detail sheet, mode switching, and grading a drill.
- **Multiplayer:** two browser contexts join a room by code, chat, and ready up.
- **API:** the dev-only coach feed is closed in production.

Each test fails on any uncaught page error. Locators are role and text based, with `data-testid` only where there is no accessible name. CI runs Vitest and Playwright on every push and pull request, and uploads the HTML report and traces when a test fails.

**Deterministic play.** `?seed=<int>` on `/play` swaps the engine's random source for a seeded generator, so the deck and AI decisions replay exactly. It only affects that browser tab. The multiplayer server never seeds, so real games keep a cryptographic shuffle.

**Known bug.** The equity calculator's Clear button leaves the previous results on screen. Its test is marked `test.fail` until that's fixed.

## Deploy

The repo includes a `Procfile` and `nixpacks.toml` for Railway. Any host that runs `npm run build` then `npm start` will work.
