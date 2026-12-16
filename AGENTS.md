# AGENTS.md — Interview Trainer PWA

## Mission and source of truth

Build and maintain a local-first, browser-only interview practice PWA. Read `spec.md` before changing code; it defines product requirements, data contracts, scoring, privacy and acceptance criteria. This file defines repository-wide engineering rules. `CODEX_PROMPT.md` is an initial implementation task, not a replacement for the specification. If existing code conflicts with a MUST requirement, resolve the conflict explicitly and document the decision. Do not silently relax privacy or correctness guarantees.

The app UI, user-visible errors and sample interview questions are Polish (`pl-PL`). Code, identifiers, commit messages and technical names are English. Documentation may be Polish or English; keep existing conventions. Do not add a cloud service or a paid dependency to solve a local runtime limitation.

## Non-negotiable constraints

- No application backend, API keys, cloud AI, remote STT, user accounts, telemetry, analytics, tracking or data upload. Model/runtime downloads are static public assets only, initiated explicitly by the user. Never send interview data, prompts, CSV content, audio, transcript or assessments off-device.
- Do not use browser SpeechRecognition as a fallback; it can send audio remotely. TTS must use a voice with `localService === true` or display the question without speech. No unknown or remote voice fallback.
- Production AI assessments must come from real local inference. Test mocks are explicitly test-only. Never simulate an AI result, fabricate a progress percentage or claim that a test passed without executing it.
- No WebGPU, failed inference or incompatible device => honest text/manual self-assessment fallback. Never silently change to a lower-quality model or use cloud inference.
- Do not commit model weights, user recordings, private transcripts, API keys, build outputs or node_modules. Preserve user changes and do not run destructive git operations.
- No unrequested publishing/deployments, external account actions, licenses or changes to remote repositories.

## Development workflow

1. Inspect repo state, existing package manager/lockfile, source and tests; preserve existing user work. If empty, scaffold React + TypeScript + Vite using npm. Choose a supported Node LTS and document it.
2. Read `spec.md`, create/update `docs/implementation-status.md` with milestones M0–M5, decisions, test results and blockers. For significant work write a short execution plan before coding and update it as the work progresses. Implement rather than returning a plan only.
3. Verify model IDs against the installed WebLLM model registry and exact APIs against the installed versions. Pin runtime/model revisions, commit lockfile. Do not guess API signatures or model files; consult installed typings or official docs. If access is blocked, record the missing verification.
4. Make small coherent changes; prefer vertical slices and pure-domain tests first. Run focused tests during each milestone and all applicable checks at the end. Use real adapters in production and dependency injection for tests.
5. At completion report what changed, actual command results, remaining risks, and manual tests that were not possible. Do not claim mobile/GPU/offline support unless tested. Update README and status documents. Do not ask for routine design approval; stop only for a material blocker or a decision that would violate constraints.

## Architecture and coding standards

- React + TypeScript strict, Vite, vite-plugin-pwa, Dexie, Papa Parse, Zod, WebLLM, Transformers.js. Avoid new dependencies unless necessary and justified. Keep heavyweight AI libraries lazy-loaded and outside domain/UI modules.
- Domain code is pure: scoring, schemas, scheduling and session transitions have no browser globals. Infrastructure adapters implement ports. UI calls application services, not model APIs directly.
- Keep components focused; use semantic HTML, accessible controls, responsive CSS, no hard-coded desktop widths. Prefer existing styling conventions. All visible strings should be Polish, including errors and empty states.
- Use `unknown` and validation at boundaries. Avoid `any`, unsafe casts, non-null assertions and `@ts-ignore`; justify unavoidable exceptions. No eval, unsafe HTML, automatic execution of CSV contents or arbitrary model output.
- Async operations have request IDs, explicit state, cancellation and cleanup. Prevent stale worker messages, duplicate recording under StrictMode, overlapping inference and late writes. Release workers, MediaStream tracks, timers and object URLs.
- Never suppress real failures with broad catches. Errors must lead to a usable next action. Use typed error codes and Polish messages; do not log sensitive data.
- IndexedDB writes involving related records are transactional. Preserve question snapshots, versions and historical scores. Schema migrations must be nondestructive; backups validate before writing. Audio retention defaults to off.
- Treat imported data and model output as untrusted. Strict JSON schema and Zod checks, ID membership and evidence quotes. Retry invalid model output at most once; no score if validation fails. Do not extract arbitrary JSON from prose. Scoring is a pure integer-weight function; critical cap 4 only for validated critical findings; no double penalties. See §8 of spec.
- Runtime caches belong to inference libraries; service worker caches app shell. Do not bundle weights into build or precache. Track cache readiness separately from loaded engine; cache may be evicted. No false offline guarantees. Test static base paths and app updates without deleting user data.

## Required scripts

Keep equivalent scripts if an existing repository uses other names; document mappings. On a new repo provide:

```sh
npm ci                 # after lockfile exists; npm install for initial setup only
npm run dev
npm run lint
npm run typecheck
npm run test           # non-interactive unit/integration tests
npm run test:e2e       # Playwright; production build when testing SW
npm run build
npm run preview
```

Formatting checks should be exposed as `npm run format:check` if configured. Never fake successful test output. If dependencies/browser binaries cannot be installed, report exactly which checks are blocked. No model downloads in routine CI; GPU tests and calibration are separate opt-in runs. Do not make GPU mandatory for unit tests. Test fixtures must be synthetic or consented and sanitized.

## Acceptance and verification

- Implement and map T01–T13 from spec to actual tests. Important cases: Polish CSV, invalid rows, duplicates, snapshot revisions, score rounding, critical errors/negation, invented quotes, prompt injection boundaries, missing GPU, denied microphone, interrupted session, cancellation, stale worker results, storage failure, privacy, reload and offline app shell.
- Exercise actual WebLLM and Whisper with real model assets when hardware allows. Verify offline cold restart after the initial model download, not only a still-running page. Test actual Polish TTS voices and Android separately. Measure quality according to spec §8.5; targets are not pre-established results.
- `docs/model-matrix.md`: exact package/model versions, device/browser capabilities, tested profiles, limitations. `docs/evaluation.md`: dataset description, scoring metrics and actual results or not-run status. `docs/manual-test-report.md`: hardware tests passed/failed/not run. `docs/implementation-status.md`: milestone and acceptance status.
- The final completion report must distinguish verified build, verified mock-based flows, and verified real AI/device flows. If no GPU is available, mark real inference and offline model restart as pending hardware validation, not passed. A usable codebase may be delivered with this limitation; do not mark full MVP as production-ready.

## Scope control

Prefer the simplest robust solution that satisfies spec. No RAG, vector database, server-side inference, social features, auth, monetization, unnecessary framework migrations or unrelated refactors. Optional features come after MVP. If a library changes, keep the same privacy and domain contracts; document replacement rationale. Changes to scoring/rubric require a new version and tests; never silently reinterpret historical attempts.
