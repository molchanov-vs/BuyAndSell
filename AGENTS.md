# AGENTS.md

This repository is a classroom multiplayer web game. Build and maintain it as a practical teaching tool first, not as a generic web platform.

## Project Shape

- Backend: Node.js with ES modules.
- HTTP server: Express.
- Realtime layer: Socket.IO.
- Frontend: React with Vite.
- State storage: in memory on the server process.
- Target environment: one teacher laptop and many student tablets/phones on the same local network.
- Teacher route: `/teacher`.
- Student route: `/`.

The server is authoritative. Clients may request actions, but scoring, phase transitions, grouping, timers, and session resets must be decided on the server.

## Product Priorities

- The first screen must be usable, not a landing page.
- The teacher panel is an operational dashboard for running a class.
- The student UI must be touch-first and readable on tablets.
- Keep Russian interface text clear, short, and classroom-friendly.
- Build a modern, polished game UI that still feels simple and safe for children.
- Treat children as the primary student audience: use clear visual hierarchy, friendly feedback, large targets, and avoid dense controls or adult productivity-dashboard patterns in the player flow.
- Prefer predictable flows over clever UI.
- Avoid heavy animations and effects that may perform poorly on older iPads.

## Architecture Rules

- Keep the app as a simple full-stack JavaScript project unless the user explicitly asks otherwise.
- Do not introduce a database unless persistence across server restarts is a stated requirement.
- Do not add authentication systems beyond the simple teacher password unless requested.
- Keep one active classroom session per server process unless multi-room support is explicitly requested.
- Keep scenario selection inside the teacher panel; switching scenarios is a lobby-time operation, not a separate room system.
- Use JSON files for editable lesson content, hints, names, scenarios, or project labels.
- Treat `/Users/molchanov/Documents/MindLab/scripts` as the authoritative source for game scripts/scenarios; local `./docs` files are template or support materials unless the user says otherwise.
- Keep the Socket.IO event contract small and explicit.

Expected common Socket.IO events:

- `join_game`
- `reconnect_player`
- `join_as_teacher`
- `teacher_start`
- `teacher_toggle_pause`
- `teacher_next_round`
- `teacher_reset`
- `offer_price`
- `accept_offer`
- `reject_offer`
- `state`
- `join_ack`
- `reconnect_ack`
- `join_error`
- `teacher_auth_error`
- `session_reset`

Every server mutation that changes visible game state should broadcast a fresh `state`.

## Server Guidance

- Put the HTTP and Socket.IO bootstrap in `server/index.js`.
- Put game-specific state and handlers in `server/games/<game-id>/`.
- Keep platform-level helpers in `server/platform/`.
- Use ES module imports and exports consistently.
- Prefer plain objects and small pure helper functions for game calculations.
- Add focused `node:test` coverage for non-trivial grouping, scoring, and phase-transition logic.
- Do not trust client-submitted scores or phases.
- Personalize player state before emitting it to a student socket.
- Emit richer aggregate state to teachers than to students.

## Frontend Guidance

- Put the React entry in `client/src/main.jsx`.
- Keep the teacher/player split near the top of the app, usually in `App.jsx`.
- Use `window.location.pathname === '/teacher'` for teacher mode unless routing requirements change.
- Keep player reconnect identity in `localStorage`.
- Keep teacher unlock state in `sessionStorage` if using a simple password gate.
- Use `socket.io-client` for realtime updates.
- Render UI from the latest server `state`; avoid duplicating game authority in React state.
- Components should be simple screens: lobby, waiting, decision, result, game over, teacher dashboard.

## Styling

- Inline style objects are acceptable and preferred for this small app.
- Add CSS files only when they make a visual component easier to maintain.
- Keep controls large enough for touch.
- Avoid nested cards and decorative layout noise.
- Use restrained colors and strong contrast.
- A useful default palette:
  - Background: `#070f1a`
  - Panel/card: `#0d2137`
  - Accent: `#4dd8e8`
  - Muted text: `#7eb8c9`
  - Success: `#4ade80`
  - Warning: `#facc15`
  - Danger: `#f87171`

## Local Network

- Always run the classroom server on port `3000`. If port `3000` is occupied by a stale Node dev server, restart/stop that process and keep port `3000`; do not switch to a different port for normal handoff.
- Keep `/api/info` or equivalent so the teacher panel can show a usable join URL or QR code.
- If using `bonjour-service`, treat mDNS as a convenience, not the only connection method.
- Always support direct IP access as a fallback.

## Implementation Discipline

- Match the existing file structure and naming style before adding abstractions.
- Keep changes scoped to the requested behavior.
- Do not copy content from another project unless the user explicitly owns it and asks for that.
- When generating a new project from a blueprint, create original names, scenarios, hints, assets, and copy.
- Keep generated lesson content editable by non-programmers.
- Update README when setup, routes, commands, or classroom flow changes.

## Verification

Before handing off meaningful changes:

- Run the relevant server tests.
- Run the client build.
- If a dev server is needed to verify UI behavior, start it and report the URL.
- Manually sanity-check the classroom flow: teacher opens panel, students join, teacher starts, students submit, results appear, reset works.

## Commands

Common commands should remain simple:

```bash
npm install
npm run build
npm run dev
```

If the project has separate client dependencies, the root `build` script should install/build the client or clearly document the required steps.
