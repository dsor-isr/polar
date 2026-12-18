# Polar

Polar is a marine robotics ground control station replacing legacy Ponte.
Read `docs/design/project.md` for requirements, architecture decisions, and open questions. User documentation is in `docs/` (see `README.md` for the index).

## Coding standards

- Prioritize code that is simple to understand and maintain. Prefer straightforward control flow and explicit logic over clever or overly compact solutions.
- Introduce abstractions only when they simplify a concrete, existing need. Avoid speculative generalization, extra layers, and wrappers that merely forward calls. A little duplication is preferable to a confusing abstraction.
- Keep code organized by responsibility. Group related code together, use clear file and folder names, and keep functions and components focused. Split files when it improves readability, not just to create more modules.
- Use TypeScript with strict checking. Avoid `any`; use `unknown` and narrow it at external data boundaries.
- Define explicit types for shared data and public interfaces. Validate external input at runtime; type assertions are not validation.
- Use descriptive names. Include units in numeric field names when ambiguity is possible, and document coordinate frames at conversion boundaries.
- Write React function components and hooks. Keep components focused; move reusable non-UI logic into plain functions or modules.
- Keep state updates immutable and avoid storing values that can be derived from existing state.
- Clean up subscriptions, timers, and event listeners. Handle asynchronous failures explicitly; do not silently swallow errors.
- Use semantic HTML, labeled controls, and keyboard-accessible interactions.
- Follow the repository formatter and lint configuration once established. Avoid unrelated formatting changes.
- Comment on intent, assumptions, and non-obvious behavior; avoid comments that repeat the code.

## Change discipline

- Keep changes focused. Avoid speculative abstractions, unnecessary dependencies, and unrelated refactors.
- Add dependencies only for a concrete need; prefer existing utilities when suitable.
- Keep credentials out of source code and logs.
- Record requirements and architecture decisions in `docs/design/project.md`; keep this file about working conventions.
- When user-facing behaviour, setup, configuration, or ROS interfaces change, update the matching guide in `docs/`. Keep `README.md` a short overview; keep the guides concise and task-focused, with implementation detail in `docs/design/project.md`.

## Legacy reference

- Legacy Ponte lives in `../ponte`. Leave it intact.
- Read targeted files; avoid scanning the entire legacy tree or dumping large configuration/history files.

## Verification and commands

- From the Polar root: `npm install`, `npm run dev`, `npm run build`, `npm test`, `npm run test:e2e`, and `npm run test:gcs` (launcher). No lint command is configured yet.
- Browser tests use system Chromium (`/usr/bin/chromium`); set `CHROMIUM_PATH` for another installation. Imagery checks require internet access.
- Run the checks relevant to each change. Test meaningful behavior, especially data conversion, freshness, and command handling; avoid tests that merely mirror implementation.
- For UI changes, inspect the running interface when browser tooling is available. Report what was verified and any remaining limitations.
- Never describe mock-data checks as live ROS validation.
