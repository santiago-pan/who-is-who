<div align="center">

<img src="docs/board.webp" alt="Who Is Who? board during a game, with eliminated characters flipped down" width="720">

# Who Is Who?

**A two-player character guessing game that runs entirely in the browser.**
Pick a secret character, ask yes-or-no questions, guess theirs before they guess yours.

[**Play it**](https://games.onepanfamily.com/who-is-who/) · [How it works](#how-it-works) · [Run it locally](#run-it-locally)

![React 19](https://img.shields.io/badge/React-19-149eca)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Vite](https://img.shields.io/badge/Vite-8-9135ff)
![WebRTC](https://img.shields.io/badge/WebRTC-peer--to--peer-e8590c)
![No backend](https://img.shields.io/badge/backend-none-2f9e44)

</div>

One player's browser hosts the game; the other joins by QR code, link or room code.
The two browsers then talk directly to each other. There is no game server, no
database and no accounts.

Who Is Who? is the first of the One Pan Family Games. The second,
[Sea Battle](https://github.com/santiago-pan/battleship), is built on the same
architecture.

## Screenshots

| Home | Choose your secret character |
|---|---|
| ![Home screen](docs/home.webp) | ![Character selection](docs/choose.webp) |

## Features

- **Peer-to-peer.** A WebRTC data channel carries the game. A public signaling service
  only introduces the two browsers.
- **24 original characters** with portraits that match the attributes the questions
  are built from.
- **Guided questions.** Pick from a list grouped by gender, hair, eyes, glasses, hats
  and more. The answer is computed from the character data, so it is always right.
- **Fair play without a server.** Your secret character never leaves your browser
  during a round. Both players commit to their choice by hash, and each browser checks
  the other's at the end.
- **Survives bad connections.** Dropped links reconnect with backoff, and a page
  refresh restores the game.
- **Four languages.** English, Traditional Chinese, Dutch and Spanish.

## How to play

1. One player creates a game and shares the QR code, link or room code.
2. The other asks to join, and the host lets them in.
3. Each player secretly picks one of the 24 characters.
4. On your turn, ask a question or make a guess. After a question, the characters
   that do not match are flipped down.
5. Guess the other player's character to win. A wrong guess loses the round.

## Run it locally

Requires Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Then open `http://localhost:5173/who-is-who/`. To play against yourself, open
`http://localhost:5173/who-is-who/?transport=local` in two tabs. That transport links
tabs directly and exists in dev builds only.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on port 5173 |
| `npm run dev:https` | HTTPS on your LAN, for testing with a phone |
| `npm run check` | Lint, typecheck, character validation, unit and component tests |
| `npm run test:e2e` | Playwright with the deterministic local transport |
| `npm run test:e2e:webrtc` | Playwright over real PeerJS/WebRTC (needs internet) |
| `npm run build` | Production build in `dist/` |
| `npm run deploy` | Uploads to S3 and invalidates CloudFront; asks first, needs `.env` |

First time only, for the end-to-end tests: `npx playwright install chromium`.

**Testing with a phone.** Commitments use Web Crypto, which browsers allow only on
HTTPS or `localhost`. Run `npm run dev:https`, open the `https://<your-ip>:5173/who-is-who/`
address it prints, accept the self-signed certificate on both devices, then scan the
QR code.

## How it works

```
src/
  platform/            Reusable by other games
    networking/        Transport interface, PeerJS transport, protocol channel,
                       room codes, reconnection backoff
    invitations/       Invitation URLs, local QR rendering
    components/        Button, Dialog, header, design tokens
    localization/      i18next setup; en, zh-TW, nl, es
    settings/          Preferences, storage helpers, sound
  games/who-is-who/
    engine/            Pure game logic: reducer, state machine, commitments, schemas
    characters/        The 24 characters (JSON) and question generation
    networking/        Host controller, guest controller, local player, messages
    components/ screens/ hooks/ styles/ tests/
e2e/                   Playwright tests
infrastructure/        AWS CLI runbook and CloudFront/S3 configuration files
scripts/               Character validation, portrait generation, deploy
```

| Decision | Rationale |
|---|---|
| Host-authoritative reducer | The host validates every command against a state machine, assigns the revision and publishes the full public state. The guest mirrors it. |
| Public and private state | Public state (players, turn, history, result) is the only game state on the wire. Each browser keeps its secret character, nonce and elimination board to itself. |
| The responder answers | The browser that owns the secret computes the yes/no answer and judges guesses. The host never learns the guest's character before the reveal. |
| Commit, then reveal | On selection each player sends `SHA-256([roundId, characterId, nonce])`. At the end both reveal, and each browser checks the other's commitment and every recorded answer. |
| State snapshots, not event streams | The public state is tiny, so every change ships the whole state with a revision. A reconnecting or refreshed client needs one message to catch up. |
| Transport behind an interface | PeerJS sits behind `Transport`/`Connection`. Unit tests use an in-memory transport, end-to-end tests use BroadcastChannel, production uses WebRTC. |
| Identity is the connection | Messages never say who sent them; the host attributes a command to the connection it arrived on. Envelopes carry version, room, round, message ID and sequence number, and duplicates, stale rounds, oversized and malformed messages are rejected. |
| Host approval, two seats | A room code only identifies a session. The host approves each join, and a third player is turned away. |
| No host migration | If the host tab is closed for good, the game ends and the guest is told. A host refresh is recovered from `sessionStorage`. |

The original brief, with the revisions made while building, is in
[who-is-who-implementation-plan.md](who-is-who-implementation-plan.md).

### Connection recovery

- **Dropped link:** bounded retries with exponential backoff, then a rejoin with a
  resume token. Heartbeats detect silent losses, and returning to a suspended mobile
  tab triggers a check.
- **Page refresh:** the session is restored from `sessionStorage`. Saved sessions
  expire after two hours.
- **Closed tab:** the session is discarded. That is by design.

### Character portraits

The portraits were generated once with the OpenAI Images API from the same attributes
the questions use, then checked by eye. The game ships plain WebP files and makes no
AI calls. A drawn SVG is the fallback if an image fails to load.

```bash
npm run portraits:generate -- --all --reference art/portraits/classic/ada.webp
```

```bash
npm run portraits:optimize
```

Generation needs `OPENAI_API_KEY` in a local `.env` and costs money on that account.
After changing a character's attributes, regenerate that portrait and check it: the
answers come from the data, so a picture that disagrees with it makes the game unfair.

### Deployment

The game is a static site: an S3 bucket behind CloudFront, served under `/who-is-who/`.
[infrastructure/RUNBOOK.md](infrastructure/RUNBOOK.md) lists the AWS steps. Copy
`.env.example` to `.env` and fill in your own bucket and distribution before running
`npm run deploy`. `.env` is git-ignored.

## Known limits

- **No relay server.** Signaling uses the free public PeerJS service
  (`0.peerjs.com`), which is best-effort and can be slow. There is no TURN relay, so
  two devices that cannot reach each other directly, which can happen on some shared
  Wi-Fi networks, fail to connect and are told to try another network.
- The signaling host and ICE servers can be replaced without code changes
  (`VITE_PEER_*` and `VITE_ICE_SERVERS` in `.env`). Never put private TURN credentials
  in `VITE_` variables: they are compiled into the public bundle.
- Two players only.
- A browser game cannot be cheat-proof. The commit–reveal check detects a changed
  character or a false answer after the round; it does not prevent them.

## Author

[santiago-pan](https://github.com/santiago-pan)
