# Who Is Who? — One Pan Family Games

A two-player character guessing game that runs entirely in the browser. One player's
browser hosts the game; the other joins by QR code, link or room code. There is no
backend, no database and no accounts.

Production URL: https://games.onepanfamily.com/who-is-who/
Full brief: [who-is-who-implementation-plan.md](who-is-who-implementation-plan.md)

## Commands

```bash
npm install
npm run dev              # http://localhost:5173/who-is-who/
npm run dev:https        # HTTPS on your LAN, for testing with a phone
npm run lint
npm run typecheck
npm run test             # unit + component tests (Vitest)
npm run test:e2e         # Playwright, deterministic local transport
npm run test:e2e:webrtc  # Playwright, real PeerJS/WebRTC (needs internet)
npm run validate:characters
npm run check            # lint + typecheck + validate + test
npm run build
npm run deploy           # asks before uploading; needs .env (see .env.example)
```

First time only, for the end-to-end tests: `npx playwright install chromium`.

### Character portraits

```bash
npm run portraits:generate -- --all --reference art/portraits/classic/ada.webp
npm run portraits:generate -- gus --force --reference art/portraits/classic/ada.webp
node scripts/portrait-sheet.mjs     # labelled contact sheets in art/sheets/
npm run portraits:optimize          # art/portraits (1024px) -> public/portraits (512px)
```

Generation uses the OpenAI Images API and costs money on the key in `.env`
(`OPENAI_API_KEY`). After changing a character's attributes, regenerate that portrait
and check it against the contact sheet: the game's answers come from the data, so a
picture that disagrees with it makes the game unfair.

### Testing with a phone

Commitments use Web Crypto, which browsers only allow on HTTPS or `localhost`. To join
from a phone on your Wi-Fi, run `npm run dev:https`, open the `https://<your-ip>:5173/who-is-who/`
address it prints on the computer, accept the self-signed certificate on both devices,
then scan the QR code.

### Playing against yourself

Open `http://localhost:5173/who-is-who/?transport=local` in two tabs. This dev-only
transport links tabs directly, with no signaling server. It does not exist in
production builds.

## How it works

```
src/
  platform/            Reusable by future games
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
scripts/               Character validation, deploy
```

### Architectural decisions

| Decision | Rationale |
|---|---|
| Host-authoritative reducer | The host validates every command against a state machine, assigns the revision and publishes the full public state. The guest mirrors it. |
| Public vs private state | Public state (players, turn, history, result) is the only game state on the wire. Each browser keeps its secret character, nonce and elimination board to itself. |
| The responder answers | In guided mode the browser that owns the secret computes the yes/no answer and judges guesses. The host never learns the guest's character before the reveal. |
| Commit–reveal | On selection each player sends `SHA-256(JSON([roundId, characterId, nonce]))`. At the end both reveal, and each browser checks the other's commitment and every recorded answer. This discourages cheating; a browser game cannot be cheat-proof. |
| State snapshots, not event streams | The public state is tiny, so every change ships the whole state with a revision. A reconnecting or refreshed client needs one message to catch up. |
| Generated portraits, checked by hand | Portraits are generated once, locally, from the same attributes the questions use, then verified by eye. The game ships plain WebP files and never calls an AI service. A drawn SVG is the fallback if an image fails to load. |
| Transport behind an interface | `Transport`/`Connection` hide PeerJS. Tests use an in-memory transport; e2e uses BroadcastChannel; production uses WebRTC. |
| Identity is the connection | Messages never say who sent them. The host attributes a command to the connection it arrived on. Envelopes carry version, room, round, message ID and sequence number; duplicates, stale rounds, oversized and malformed messages are rejected. |
| Host approval, two seats | A room code only identifies a session. The host approves each join; a third player is turned away. |
| No host migration | If the host tab is closed for good, the game ends and the guest is told. A host *refresh* is recovered from sessionStorage. |
| Manual AWS setup | The owner applies infrastructure by hand from [infrastructure/RUNBOOK.md](infrastructure/RUNBOOK.md). CDK is deferred. |

### Connection recovery

- Guest link drops: bounded retries with exponential backoff, then rejoin with a resume
  token. Heartbeats detect silent losses; returning to a suspended mobile tab triggers
  a check.
- Page refresh (either player): the session is restored from `sessionStorage`
  (resume token, own secret and nonce, and for the host the latest authoritative state).
  Saved sessions expire after two hours.
- Closing the tab discards the session. That is by design.

## External dependencies and known risks

The game needs these third-party services, none of which we operate:

| Service | Used for | Risk |
|---|---|---|
| `0.peerjs.com` (PeerJS cloud) | Signaling: introducing the two browsers | Free, shared, best-effort. During development it was intermittently slow enough that joins timed out, then recovered. An in-progress game is unaffected; new joins and reconnects are. |
| `stun.l.google.com` | Discovering public addresses | Usually reliable. |
| `eu-0/us-0.turn.peerjs.com` | Relay when no direct path exists | PeerJS's public TURN, with credentials that are public in the PeerJS source. Do not count on it. |

Consequences:

- **Cross-network play is not guaranteed.** Same-Wi-Fi play normally connects
  directly. Mobile data or strict/corporate networks may need a TURN relay. If the
  free one is unavailable, the guest sees "Unable to establish a direct connection".
- The signaling host and ICE servers are replaceable without code changes
  (`VITE_PEER_*`, `VITE_ICE_SERVERS` in `.env`). A dependable fix is a paid TURN
  service with short-lived credentials, which needs a small credential endpoint and is
  therefore out of scope for a backend-free MVP. Never put private TURN credentials in
  `VITE_` variables: they are compiled into the public bundle.
- If the signaling host changes, update `connect-src` in
  `infrastructure/response-headers-policy.json`.

## Status

Done: guided mode, lobby with QR/link/code, host approval, private selection with
commitments, questions, elimination, guessing, results with verification, rematch,
reconnect and refresh recovery, four languages, sounds, responsive layout, tests.

Not done yet:

- AWS infrastructure and first deployment (follow the runbook).
- Manual verification on two physical devices, same Wi-Fi and across networks.
- Classic mode (free-text questions, manual answers).
- Optional invitation tokens for private rooms.
