# One Pan Family Games — Who Is Who?

> Implementation brief for Claude Code
>
> Production URL: https://games.onepanfamily.com/who-is-who/

## 0. Revisions (2026-11-29)

Changes made to this brief when implementation started. The sections below are already updated.

| Area | Change | Why |
|---|---|---|
| Infrastructure (§3, §19, §20, §21, §23) | AWS resources are created **manually by the owner** from a command-by-command AWS CLI runbook (`infrastructure/RUNBOOK.md`). CDK is deferred. Claude never runs AWS commands. | Owner's decision: review and apply every change by hand. |
| Repository (§19) | This repository is the Who Is Who game, built and deployed on its own under `/who-is-who/`. Reusable code lives in `src/platform/` and moves to a shared package when a second game starts. | Keeps the first release simple; games deploy independently. |
| Portraits (§8) | Portraits are stylized 3D illustrations generated with the OpenAI Images API from each character's structured attributes, checked by hand, and shipped as local 512px WebP files. A simple SVG drawn from the same attributes is the fallback if an image fails to load. | Owner's decision (more realistic look). Generation is a local, one-off script; the game makes no AI calls. |
| Gender (§8) | `gender` (female / male) is a character attribute with its own guided questions. The collection is split 12 / 12. | Owner's request. |
| Protocol (§11) | State changes are published as one `GAME_STATE_UPDATE` snapshot per revision instead of one message type per event. Implemented messages are listed in §11. | The public state is a few hundred bytes; snapshots remove a whole class of sync bugs. |
| Phases (§12) | Rematch negotiation happens inside `ROUND_FINISHED` (two flags); there is no separate `REMATCH` phase. A guess is only allowed instead of a question, at the start of a turn. | Fewer states, same behaviour. |
| Guided answers (§7) | In guided mode the responding browser answers automatically. Auto-elimination is a per-player preference (on by default). | Easier for children; prevents wrong answers. |
| Sound (§18) | Effects are synthesized with the Web Audio API; no audio assets. | Original, tiny, nothing to license. |
| Testing (§22) | The default end-to-end suite links two tabs of one browser context through a dev-only BroadcastChannel transport. The separate real-WebRTC smoke test uses two independent contexts. | BroadcastChannel cannot cross browser contexts; this keeps the main suite deterministic and offline. |
| Local phone testing (§21) | `npm run dev:https` serves the dev server over a self-signed certificate. | Web Crypto (commitments) needs a secure context; plain `http://192.168.x.x` is not one. |
| Relay dependency (§14) | Documented: PeerJS's built-in defaults include Google STUN and PeerJS-operated TURN servers with public credentials. They are best-effort. | Required by §2: relay dependencies must be explicit. |
| Scope | Classic mode and private-room invitation tokens are not in this first build. | §7 puts Guided mode first; tokens are optional in §10. |

## 1. Project objective

Build a polished, responsive, peer-to-peer multiplayer character guessing game inspired by the classic Guess Who game.

The application must run entirely in the browser, with one player's browser acting as the authoritative game coordinator. This is the first game in a reusable family gaming platform. The architecture should accommodate additional independent games in the future.

## 2. Non-negotiable requirements

- No dedicated backend server.
- No EC2, Elastic Beanstalk, ECS, Lambda, API Gateway or DynamoDB.
- No database.
- No account registration or authentication.
- No subscriptions or advertisements.
- No mandatory application installation.
- Static website deployment using AWS S3, CloudFront and Route 53.
- Multiplayer communication using WebRTC Data Channels.
- One browser acts as the host.
- Players can join by scanning a QR code, opening an invitation URL or entering a room code.
- Support desktop computers, tablets and mobile phones.
- Support modern Chrome, Safari, Firefox and Edge.
- Prioritize simplicity, maintainability, accessibility and low infrastructure costs.

External public signaling infrastructure is acceptable, but must not require us to deploy or maintain a server. Direct WebRTC connectivity is not guaranteed on all networks; document any relay dependencies explicitly.

## 3. Technology stack

| Component | Technology |
|---|---|
| Framework | React |
| Language | TypeScript, strict mode |
| Build tool | Vite |
| Multiplayer | PeerJS / WebRTC |
| State management | Zustand or React reducers |
| Validation | Zod |
| Styling | CSS Modules and CSS variables |
| QR generation | qrcode |
| Localization | i18next |
| Unit testing | Vitest |
| Component testing | React Testing Library |
| End-to-end testing | Playwright |
| Infrastructure | AWS CLI runbook, executed manually by the owner (CDK deferred) |
| Hosting | S3, CloudFront, Route 53, ACM |

Use current stable, mutually compatible dependency versions. Avoid unnecessary dependencies and frameworks.

## 4. Platform architecture

The domain must support multiple games:

- https://games.onepanfamily.com/
- https://games.onepanfamily.com/who-is-who/
- https://games.onepanfamily.com/tic-tac-toe/
- https://games.onepanfamily.com/tetris/

Only implement Who Is Who in the initial release. Design reusable networking, room management, invitation and UI components so future games can reuse them. Do not overengineer a generic multiplayer game engine before implementing the first game.

```mermaid
flowchart TD
    DNS[Route 53: games.onepanfamily.com] --> CDN[CloudFront + HTTPS / ACM]
    CDN --> S3[Private S3 bucket via OAC]
    S3 -. Static application delivery via CloudFront .-> A[Player A browser: host]
    S3 -. Static application delivery via CloudFront .-> B[Player B browser: guest]
    A <-->|WebRTC Data Channel| B
    A -. Signaling .-> P[Public PeerJS signaling service]
    B -. Signaling .-> P
```

The signaling service establishes connections; it does not run the game. Game logic executes on the players' devices. A TURN relay may carry encrypted WebRTC traffic when direct connectivity fails.

## 5. User experience

### 5.1 Home screen

Display:

- Game logo and title.
- Create Game button.
- Join Game button.
- How to Play button.
- Language selector.
- Sound settings.

Use a playful, modern, family-friendly visual design suitable for children aged six and older, without making the game feel exclusively designed for children.

### 5.2 Creating a game

The host:

1. Enters a display name.
2. Selects a character collection.
3. Creates a room.
4. Receives an invitation link, QR code and room code.
5. Waits for the second player.

Display the connection status and show clear feedback while waiting. The host's browser owns the room lifecycle.

### 5.3 Joining a game

Support three joining methods:

- Scan a QR code using the phone's native camera.
- Open a shared invitation URL.
- Manually enter a room code.

Example invitation URL:

```text
https://games.onepanfamily.com/who-is-who/?room=K7X92B
```

The joining player enters a display name and connects directly to the host whenever possible. The host must approve the joining player before starting the game. Do not require camera permissions within the application for the MVP.

### 5.4 Lobby

Display:

- Host and guest names.
- Connection status.
- Selected character collection.
- Game settings.
- Start Game button, available to the host when both players are connected.

Only allow two active players per room. Reject additional players gracefully.

## 6. Game rules

Each player receives the same collection of 24 characters. Each character has a unique ID, display name, original illustrated portrait, structured visual attributes and translated attribute labels.

Both players independently select one secret character. Neither player should receive the opponent's secret character ID during normal gameplay.

Randomly select the starting player. Players alternate turns:

1. The active player asks a yes/no question about the opponent's secret character.
2. The opponent answers.
3. The active player eliminates characters based on the answer.
4. The active player ends their turn.
5. The other player takes their turn.

Players may restore accidentally eliminated characters before ending their turn or later when reviewing the board.

Instead of asking a question, a player may attempt to guess the opponent's character. A correct guess wins the game. An incorrect guess loses the round under the default rules.

Display the winning player and reveal both secret characters at the end of the round. Provide a rematch option without creating a new room.

## 7. Game modes

### Classic mode

Players ask questions verbally or enter their own questions. The opponent manually answers Yes or No. Players manually eliminate characters.

### Guided mode

Players select from predefined questions, for example:

- Does your character wear glasses?
- Does your character have brown hair?
- Is your character wearing a hat?
- Does your character have curly hair?
- Does your character have a beard?

Generate questions from the selected character collection's structured attributes. In guided mode, the responding player's browser calculates the answer locally using its own secret character. Offer optional automatic elimination of characters that do not match the answer.

### MVP priority

Implement Guided mode first because it is easier for children and simpler to play remotely. Add Classic mode once the core multiplayer flow is stable.

## 8. Character system

Create an original collection of 24 illustrated characters. Portraits are consistent stylized 3D illustrations, generated from each character's structured attributes with `scripts/generate-portraits.mjs` (OpenAI Images API, key in `.env`), optimized to local WebP with `scripts/optimize-portraits.mjs` and served from `public/portraits/`. `scripts/portrait-sheet.mjs` builds labelled contact sheets for the manual check. Do not copy characters, logos or visual assets from commercial Guess Who products.

Character attributes may include:

- Gender.
- Hair color.
- Hair length.
- Hair style.
- Eye color.
- Glasses.
- Hat.
- Facial hair.
- Freckles.
- Earrings.
- Clothing color.

Ensure the characters are visually diverse and easy to distinguish on small screens. Balance the attributes so that no single character is excessively easy to identify.

Create a validation script that ensures:

- Every character has a unique ID.
- Every character has a unique combination of attributes.
- Every character name is unique.
- No single question identifies exactly one character.
- Every character has a portrait file.
- Every predefined question produces both positive and negative matches.

Manually verify that every attribute is represented visually and matches the portrait (automated schema validation alone cannot ensure this).

Keep the character system extensible. Future collections may include animals, robots, dinosaurs, monsters and fantasy characters.

## 9. Multiplayer architecture

Use PeerJS with WebRTC Data Channels. Use the public PeerJS signaling service for the initial implementation. The signaling service establishes connections but does not execute game logic. Abstract the transport layer behind a TypeScript interface so the signaling provider can be replaced later.

### Host responsibilities

The host coordinates:

- Room membership.
- Player readiness.
- Game phase.
- Turn order.
- Question and answer exchange.
- Guess attempts.
- Round results.
- Rematch negotiation.
- Connection recovery.
- Public game state synchronization.

### Client responsibilities

Each browser manages:

- Its own secret character.
- Its own elimination board.
- Local preferences.
- Rendering.
- User interaction.
- Sending game commands.
- Processing game state updates.

The host must not receive unnecessary private information from the guest. Use an event-driven game model. Do not implement continuous simulation loops or frequent state broadcasts for this turn-based game. Web Workers are not necessary for the MVP.

## 10. Room management

Generate room codes using a cryptographically secure random generator. Use at least eight characters from an unambiguous alphabet for actual room codes. The shorter example URL above is illustrative only. Exclude easily confused characters such as O, 0, I and 1.

Use a stable application-specific prefix for PeerJS peer IDs. Handle room ID collisions by generating a new code and retrying.

A room must have a lifecycle:

- Creating
- Waiting for player
- Player connected
- Ready
- In progress
- Round completed
- Disconnected
- Closed

The room code identifies a session but must not be treated as strong authentication. Use host approval to prevent unexpected players from joining. Optionally include a stronger invitation token in shared links for private rooms. Do not store room information in an external database.

## 11. Networking protocol

Define a versioned, strongly typed application protocol using discriminated TypeScript unions and runtime schema validation.

Implemented messages:

```text
Guest → host:  JOIN_REQUEST, RESUME_SESSION, STATE_SYNC_REQUEST, LEAVE,
               CHARACTER_COMMITMENT, ASK_QUESTION, ANSWER_QUESTION, END_TURN,
               MAKE_GUESS, GUESS_RESULT, REVEAL_CHARACTER, REQUEST_REMATCH
Host → guest:  JOIN_ACCEPTED, JOIN_REJECTED, GAME_STATE_UPDATE, ROOM_CLOSED, ERROR
Both:          PING, PONG
```

The host player issues the same in-game commands locally. Starting the game, round completion and the start of a rematch are not separate messages: the guest sees them as phase changes in the next `GAME_STATE_UPDATE`, which always carries the full public state and its revision.

Message envelopes should include:

- Protocol version.
- Room ID.
- Round ID.
- Unique message ID.
- Message type.
- Sequence number or state revision.
- Payload.

Validate message contents before processing them. Associate sender identities with established connections rather than trusting player IDs supplied inside messages. Reject duplicate, invalid, oversized, unauthorized and out-of-order commands where appropriate. The host assigns authoritative state revisions.

## 12. Game state and privacy

Separate state into public and private models.

Public state contains:

- Room ID.
- Players.
- Game settings.
- Current round.
- Current turn.
- Current phase.
- Question and answer history.
- Round result.
- State revision.

Private state contains:

- Secret character ID.
- Eliminated character IDs.
- Local UI preferences.

Never transmit the full private state to the opponent. Implement a deterministic game state reducer with a clear state machine.

Suggested round phases:

```text
LOBBY → CHARACTER_SELECTION → PLAYING → ROUND_FINISHED → (both request a rematch) → CHARACTER_SELECTION
```

Within PLAYING, use explicit turn phases such as waiting for question, waiting for answer, eliminating characters and waiting for guess result. Prevent invalid transitions and actions outside the current player's turn.

The responding player evaluates a guess locally, returns the result and reveals the committed character only when the round finishes. Both browsers verify the revealed result.

## 13. Fair play

Use a lightweight cryptographic commitment scheme to discourage players from changing their selected character after the round starts.

When a character is selected:

1. Generate a cryptographically secure random nonce.
2. Hash an unambiguous encoding of the round ID, character ID and nonce using SHA-256.
3. Exchange only the commitment hash.
4. Keep the character ID and nonce private.

When the game finishes, reveal the character ID and nonce. Both players can verify that the revealed character matches the original commitment. Verify recorded answers against the revealed character where the question is structured and machine-readable.

Use the browser's Web Crypto API. This mechanism discourages character switching but does not make a browser-hosted game fully cheat-proof. Do not introduce complex competitive anti-cheat infrastructure.

## 14. Connection recovery

Handle:

- Connection establishment timeouts.
- Temporary internet interruptions.
- Host or guest page refresh.
- Signaling service errors.
- Mobile browser suspension.
- WebRTC connection failures.
- Player leaving intentionally.

Use bounded reconnection attempts with exponential backoff. Store the minimum necessary session recovery information in sessionStorage, including a secure resume token, local secret and commitment nonce, and the latest authoritative state for host recovery. On reconnect, validate the session identity and synchronize the latest public state. Expire locally stored sessions after a configurable period.

Display connection messages such as:

- Connecting to opponent...
- Connection lost. Reconnecting...
- Waiting for the host...
- The host has left the game.
- Unable to establish a direct connection.

Do not implement automatic host migration in the MVP. This is a two-player game, and the added complexity offers limited value. Provide an understandable recovery or restart flow if the host cannot be recovered.

Do not embed private TURN credentials in the frontend. Keep ICE server configuration replaceable (`VITE_ICE_SERVERS`, `VITE_PEER_*`).

Relay dependencies of the default configuration (PeerJS 1.5 built-in defaults): signaling at `0.peerjs.com`, STUN at `stun.l.google.com:19302`, and TURN at `eu-0.turn.peerjs.com` / `us-0.turn.peerjs.com` using credentials that are public in the PeerJS source. All are free, shared, best-effort services with no availability guarantee. Document that some restrictive networks may require a TURN relay and that the public signaling service has availability limitations. Recovery after a full tab closure is not guaranteed.

## 15. QR code and invitation system

Generate QR codes locally in the browser. The QR code must contain the complete HTTPS invitation URL.

Provide:

- Large scannable QR code.
- Copy invitation link.
- Share invitation using the Web Share API when available.
- Room code displayed in large text.
- Clipboard fallback.

Do not use external QR generation services. Construct URLs using the browser URL API to correctly handle paths and query parameters.

## 16. UI and responsive design

Use a modern, colorful, polished visual style.

Game screen layout:

- Opponent name and connection status.
- Current player turn.
- Own secret character.
- Character elimination grid.
- Remaining character count.
- Question and answer area.
- Guess button.
- End Turn button.
- Question history.

Character grid layouts:

- Desktop: approximately 6 columns.
- Tablet: 4–6 columns.
- Mobile portrait: 4 columns.
- Mobile landscape: adapt to available height.

Tapping a character toggles its eliminated state. Use a clear animation, dimming and a visible elimination symbol. Do not rely solely on color. Prevent accidental final guesses through a confirmation dialog.

Provide subtle animations for player joining, character elimination, turn changes, correct guesses and round completion.

Prioritize a smooth experience on mobile devices. Support reduced-motion preferences and keyboard navigation. Use accessible names, semantic controls, visible focus states and appropriate contrast.

## 17. Localization

Support the following languages:

- English.
- Traditional Chinese using Taiwanese terminology.
- Dutch.
- Spanish.

English is the default language. Each player can independently select their preferred language.

Do not transmit translated UI text as game logic. Transmit language-independent character IDs, attribute IDs and question IDs, then translate locally. Free-text questions in Classic mode remain in the language entered by the player. Store language preferences locally.

## 18. Sound

Add optional sound effects for button interaction, player connection, character elimination, turn changes, correct guesses and winning a round.

Synthesize the effects with the Web Audio API (original, no audio files). Respect browser autoplay restrictions. Provide a persistent mute setting. No background music is required for the initial release.

## 19. Project structure

Use a structure similar to:

The repository root is the Who Is Who game itself:

```text
who-is-who/
  src/
    platform/
      networking/
        transport.ts
        peerjs-transport.ts
        local-transport.ts      (dev/e2e only)
        memory-transport.ts     (unit tests)
        protocol.ts
        room-manager.ts
        reconnection.ts
      invitations/
        qr-code.ts
        invitation-url.ts
      components/
      localization/
      settings/
    games/
      who-is-who/
        components/
        screens/
        engine/
          reducer.ts
          rules.ts
          state-machine.ts
          types.ts
          validation.ts
          commitment.ts
        networking/
          host-controller.ts
          client-controller.ts
          local-player.ts       (private state: secret, board, auto-answers)
          messages.ts
        characters/
          classic.json
          questions.ts
        hooks/
        styles/
        tests/
    App.tsx
    main.tsx
  public/
  infrastructure/
    RUNBOOK.md
    cloudfront-function.js
    response-headers-policy.json
    distribution-config.template.json
    bucket-policy.template.json
  scripts/
  e2e/
  vite.config.ts
  package.json
  README.md
```

Keep the game engine independent of React, PeerJS and browser UI APIs wherever practical. Use dependency injection for networking and randomness where it improves testing.

## 20. AWS infrastructure

Infrastructure is created manually by the owner, one AWS CLI command at a time, following `infrastructure/RUNBOOK.md`. Claude provides the commands and never runs them. Codifying the result in AWS CDK is deferred until the setup is stable. Before creating resources, inspect existing AWS infrastructure and determine whether the domain, hosted zone, certificates, bucket or distribution can be reused. Do not assume resource IDs or create duplicate infrastructure unnecessarily.

### S3

- Create or reuse a dedicated games hosting bucket.
- Keep the bucket private.
- Enable Block Public Access.
- Use the standard S3 REST origin, not the public website endpoint.
- Enable encryption.
- Consider versioning and an appropriate lifecycle policy.
- Deploy game files under the `who-is-who/` prefix.

### CloudFront

- Create or reuse a distribution for `games.onepanfamily.com`.
- Use Origin Access Control (OAC).
- Restrict S3 access to the authorized distribution.
- Redirect HTTP to HTTPS.
- Enable compression.
- Support HTTP/2 and HTTP/3.
- Configure appropriate cache policies.
- Add suitable security response headers.

Configure CloudFront Functions to rewrite `/who-is-who` and `/who-is-who/` to the appropriate `/who-is-who/index.html` object. If client-side routing is introduced, rewrite only recognized application routes. Do not globally redirect missing JavaScript, CSS or image assets to index.html. Preserve query parameters in the browser URL. Use a scoped routing strategy so other games can be deployed independently.

### ACM

Request or reuse a valid certificate for `games.onepanfamily.com`. The CloudFront certificate must be located in `us-east-1`. Use DNS validation.

### Route 53

Reuse the existing `onepanfamily.com` public hosted zone if available. Create an A alias record for `games.onepanfamily.com` pointing to CloudFront. Create an AAAA alias record if IPv6 is enabled.

### Security headers

Configure:

- Content-Security-Policy.
- Strict-Transport-Security.
- X-Content-Type-Options.
- Referrer-Policy.
- Permissions-Policy.
- Frame restrictions.

The CSP must permit the actual required HTTPS and WSS signaling endpoints used by PeerJS. Derive and test the required endpoint allowlist from the installed library configuration and official documentation. Do not use unrestricted wildcard policies merely to make WebRTC work.

## 21. Build and deployment

Configure Vite to generate asset URLs compatible with `/who-is-who/`. Ensure production assets do not incorrectly resolve from the domain root.

Provide commands for:

```bash
npm install
npm run dev
npm run lint
npm run typecheck
npm run test
npm run test:e2e
npm run build
npm run deploy
```

Deployment configuration (profile, bucket, distribution ID) lives in a git-ignored `.env` file; see `.env.example`. The owner runs the script; it asks for confirmation before uploading.

Create a deployment script that:

1. Runs quality checks.
2. Generates the production build.
3. Uploads versioned assets to the correct S3 prefix.
4. Uploads index.html after assets are available.
5. Invalidates only necessary CloudFront paths.
6. Verifies the deployed application URL.

Use long immutable caching for content-hashed assets. Use short caching or revalidation for HTML entry points. Keep previous versioned assets available long enough to avoid breaking clients with cached HTML. Never delete files belonging to other games in the shared S3 bucket.

Do not hardcode AWS account IDs, bucket names or distribution IDs in application code. Support AWS profiles and deployment configuration. If using CI/CD, use short-lived AWS credentials through OIDC rather than permanent access keys.

Do not deploy or modify live AWS resources without reviewing the infrastructure diff and obtaining explicit approval.

## 22. Testing strategy

### Unit tests

Test:

- Room code generation.
- Character collection validation.
- Game state transitions.
- Turn validation.
- Question matching.
- Character elimination.
- Guess results.
- Character commitment verification.
- Protocol validation.
- Duplicate message handling.
- Reconnection logic.

### Component tests

Test:

- Create and join game forms.
- Lobby.
- Character selection.
- Character elimination.
- Question selection.
- Guess confirmation.
- Winning screen.
- Language selection.
- Error states.

### End-to-end tests

Use Playwright with two independent browser contexts.

Test:

1. Player A creates a room.
2. Player B joins through an invitation URL.
3. Player A approves Player B.
4. Both players select characters.
5. Both players exchange questions and answers.
6. One player eliminates characters.
7. One player makes a correct guess.
8. Both receive the correct result.
9. Both accept a rematch.
10. A new round starts without a new room.

Also test:

- Invalid room codes.
- Third-player rejection.
- Incorrect guesses.
- Unexpected disconnects.
- Browser refresh and recovery.
- Mobile viewport layouts.
- Localization.
- Production subpath routing.

Use mocked transports for deterministic automated tests: an in-memory transport for unit and component tests, and a dev-only BroadcastChannel transport (`?transport=local`, two tabs in one browser context) for the default Playwright suite. Provide a separate real-WebRTC smoke test using PeerJS and two independent browser contexts (`npm run test:e2e:webrtc`). Manually verify cross-device connections over the same Wi-Fi network and across different networks, including mobile data.

## 23. Implementation phases

### Phase 1 — Foundation

- [x] Initialize React and TypeScript.
- [x] Configure Vite, linting and testing.
- [x] Create the platform and game directory structure.
- [x] Implement the home screen and basic design system.

### Phase 2 — Game engine

- [x] Create the character collection.
- [x] Implement the game rules.
- [x] Implement the state machine.
- [x] Build the character grid.
- [x] Test the game engine without networking.

### Phase 3 — Multiplayer proof of concept

- [x] Integrate PeerJS.
- [x] Establish browser-to-browser communication.
- [x] Create and join rooms.
- [x] Generate QR codes and invitation URLs.
- [ ] Verify connectivity between two physical devices.

Complete this phase before investing heavily in visual polish.

### Phase 4 — Multiplayer gameplay

- [x] Implement private character selection.
- [x] Implement questions and answers.
- [x] Synchronize turns.
- [x] Implement elimination and guessing.
- [x] Implement cryptographic commitments.
- [x] Implement round completion and rematches.

### Phase 5 — Reliability and polish

- [x] Implement reconnect and recovery flows.
- [x] Add responsive layouts.
- [x] Add original character illustrations.
- [x] Add localization.
- [x] Add sounds and animations.
- [ ] Complete accessibility improvements.

### Phase 6 — AWS deployment

- [x] Inspect existing AWS resources.
- [x] Follow the CLI runbook step by step (S3, ACM, CloudFront, Route 53).
- [x] Review infrastructure changes.
- [x] Deploy after approval.
- [ ] Test the production URL and QR invitation flow.

## 24. Definition of done

The MVP is complete when:

- [ ] Two players can open the website on separate devices.
- [ ] One player can create a game.
- [ ] The second player can join by scanning a QR code.
- [ ] Both can play a complete game without our own backend.
- [ ] Secret characters remain private until the round ends.
- [ ] Both browsers remain synchronized.
- [ ] Players can play multiple rounds in the same room.
- [ ] Connection errors are handled gracefully.
- [ ] The game works on mobile and desktop.
- [ ] Automated tests pass.
- [ ] The application is deployed at https://games.onepanfamily.com/who-is-who/.
- [ ] No dedicated AWS compute or database resources are required.

## 25. Instructions for Claude Code

Before implementing:

1. Inspect the existing repository and project configuration.
2. Identify any reusable components and infrastructure.
3. Create an implementation checklist.
4. Record architectural decisions in the README.
5. Identify critical technical risks, especially WebRTC connectivity and private game state.
6. Implement incrementally, validating each phase.
7. Run tests after meaningful changes.
8. Do not implement unnecessary features outside the agreed scope.
9. Do not modify unrelated projects or production infrastructure.
10. Keep the solution simple, maintainable and ready for future games.

Prioritize a fully functional multiplayer game over decorative features. Do not leave mock networking or placeholder game logic in the production implementation.

## Architectural decisions and constraints

| Decision | Rationale |
|---|---|
| PeerJS instead of custom WebRTC | Less development and maintenance; replaceable transport |
| Event-driven game engine | No continuous simulation loop is needed for a turn-based game |
| Private character state | Even the host does not automatically know the opponent's character |
| No host migration in MVP | Avoid unnecessary complexity for a two-player game |
| Shared static gaming platform | Future games reuse hosting and invitation infrastructure |
| Manual AWS CLI runbook first, CDK later | Owner reviews and applies every infrastructure change by hand |
| Public signaling initially | No dedicated signaling server to maintain; external service remains a dependency |

The first technical milestone is to create a room on a computer and join from a phone via QR code, testing both Wi-Fi and mobile data. Cross-network connectivity cannot be guaranteed without a suitable TURN fallback. Do not silently introduce paid relay infrastructure or a dedicated backend.

Future game candidates: Tic Tac Toe, multiplayer falling-block puzzles, Memory Match and Family Quiz, each served from its own prefix on the same static hosting platform.

## Technical references

- [PeerJS documentation](https://peerjs.com/docs/)
- [MDN WebRTC API](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API)
- [CloudFront: restrict access to an Amazon S3 origin](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)
- [CloudFront: requirements for SSL/TLS certificates](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)
- [Route 53: routing traffic to CloudFront](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-cloudfront-distribution.html)
- [Vite: static deployment](https://vite.dev/guide/static-deploy.html)
