You are the implementation agent responsible for building **Asystent Rozmowy kwalifikacyjnej**, an offline-first, browser-only interview practice application for Polish-speaking users. Implement the working application in this repository, not just a design, scaffold, or description. Aplikacja po polsku. Hostowana na Github Pages.

### Read first

- Read `AGENTS.md` and the complete `spec.md` from the repository root. They are the authoritative instructions and product specification. Follow all MUST requirements and the stated priorities.
- Inspect the repository, existing code and git status. Preserve existing user changes. If this is an empty repository, initialize the project here; do not create an unnecessary nested project.
- Create or update `docs/implementation-status.md` with a concise milestone plan M0–M5, current status, assumptions, acceptance-test mapping and actual verification results. Maintain it throughout implementation.

### Core product requirements

Implement a Polish-language responsive React + TypeScript + Vite PWA. No application server, API keys, paid tokens, cloud inference, remote speech recognition, telemetry or external data uploads. Static HTTPS hosting only. Model files may be downloaded explicitly, cached locally and used offline. Do not rely on cloud fallbacks.

A user must be able to import a UTF-8 CSV bank of interview questions and reference answers, configure a practice session, see and locally hear a question, prepare and record a timed spoken answer, transcribe it with a real multilingual Whisper model running in a worker, review/edit the transcript, and evaluate it with a real WebLLM model running locally using WebGPU. Display a score from 1 to 10 and Polish constructive feedback. Persist history in IndexedDB and support backup export/import, question editing, repeat practice and a text/self-assessment fallback. Do not make audio retention the default.

Default model candidates: Qwen3-4B-q4f16_1-MLC via WebLLM and onnx-community/whisper-small via Transformers.js. Verify exact model IDs, revision, runtime compatibility, dtype, worker API, cache APIs and structured-output options against the chosen dependency versions. Pin and document those versions; if a profile is unavailable, choose a verified local equivalent and explain the decision. Add a smaller local profile where supported; never silently downgrade. TTS uses only voices with `localService === true`; otherwise text-only question delivery. Do not use SpeechRecognition. If WebGPU or local model initialization fails, provide an honest text/manual self-assessment fallback, never a fake AI score.

### Execute in milestones

1. Inspect the repo, bootstrap the toolchain if needed, build the responsive app shell, PWA configuration, static routing and test setup. Do a small compatibility spike for real model runtime APIs early; do not download gigabytes of weights automatically.
2. Implement pure domain types, Zod schemas, CSV import/preview/conflict handling, Dexie repository/migrations, sample Polish dataset and CRUD bank.
3. Implement session state machine, text practice flow, deterministic scoring, strict assessment validation, history and practice scheduling. Use explicit injected test adapters to test the full flow without a GPU; mock results must never appear in production as real AI.
4. Implement secure microphone capture, timed recording and cleanup, audio decoding to 16 kHz mono Float32 PCM, local TTS and real Whisper worker integration. Allow transcript review and correction. Handle cancellation, visibility changes, permission errors and empty audio.
5. Implement real WebLLM worker adapter, model registry, capabilities, download progress, model cache lifecycle and strict JSON output with at most one retry. Compute weighted score in pure application code (40/30/15/10/5); cap at 4 only for validated critical findings. Enforce IDs and verbatim evidence checks as specified. Keep model version and rubric version with each result. Serialise GPU jobs and release resources under memory pressure.
6. Finish installable PWA/offline behavior, storage persistence UX, cache management, backup, privacy, accessibility and errors. Add CI and full documentation. Test cold restart offline after model preparation on real hardware if available, not only service-worker shell caching. Calibrate evaluation quality on the Polish fixture dataset and record real metrics, or clearly mark them not run.

Continue through the milestones without waiting for routine approval. Adapt the ordering to resolve technical blockers early. If environment restrictions prevent a real model run, still implement the real adapter, test the rest with controlled fixtures, and document exactly what needs physical hardware verification. Do not replace real integration with stubs. If a dependency cannot be installed, avoid inventing a working API; preserve useful completed work and report the blocker.

### Engineering and verification

- Use TypeScript strict, typed errors, clean module boundaries, lazy inference imports, workers, AbortSignal/request IDs, safe cleanup and testable pure-domain logic. No unsafe HTML or execution of imported text. No private data in logs or network requests.
- Run all applicable tests after each milestone; at the end run `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, `npm run test:e2e` (and formatting check if provided). Install dependencies and Playwright browsers where the environment permits. Test production build for PWA, base path and offline shell. Do not download models in default CI. Do not invent test results.
- Map test cases T01–T13 from spec to tests and include a minimal working sample CSV. Explicitly test prompt injection boundaries, invalid JSON, fabricated quotes, critical cap, no false assessments, failed model init, stale worker responses, reload, CSV conflicts, local backups and network privacy.
- Create README with exact install/run/build/preview commands, CSV schema/example, local model setup, offline limitations, recovery and browser/device requirements. Add `docs/model-matrix.md`, `docs/evaluation.md`, `docs/manual-test-report.md` and `docs/implementation-status.md`. Distinguish automatic tests from real inference/manual tests and record exact versions.
- Do not push commits, publish the PWA or deploy externally unless separately authorized. Do not change the specification just to hide a failure. Record any justified implementation deviations and their impact.

### Deliverable

A complete usable source tree with real local model adapters, all core screens, tests, lockfile, PWA manifest/service worker, sample data, README and verification reports. It should build and run with the documented commands. The final response must be concise and include: implemented features; key decisions/deviations; test commands and actual pass/fail results; GPU/mobile/offline/model-quality tests that were not run; concrete remaining steps, if any. Do not label the full MVP production-ready unless the definition of done in spec is actually satisfied. Start by inspecting the repository and then implement the application.
