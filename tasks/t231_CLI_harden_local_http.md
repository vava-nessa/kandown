---
id: t231
title: Harden the local HTTP API (body size limit, config shape validation)
status: Review
assignee: claude
priority: P2
tags: [cli, daemon, security]
ownerType: agent
created: 2026-07-25
order: 4
updated: 2026-12-28T09:20:00Z
category: CLI
---

# Harden the local HTTP API

## Context

The per-project daemon already binds to `127.0.0.1` and requires a random API
token on every route except the read-only identity check — the main hardening pass
is done. Two smaller holes from `FABLE_CODEQUALITY` §Serveur HTTP remain open in
`src/cli/lib/server.ts`:

- **No request body size limit.** `readBody` accumulates without a cap, so a large
  or malicious PUT can exhaust memory. There is no `413` path anywhere in the file.
- **`PUT /api/config` validates "is it JSON", not "is it a config".** Writing `[]`
  overwrites `kandown.json`; `loadConfig` then silently falls back to defaults, and
  the user's columns, theme and settings are gone with no error shown.

## Subtasks

- [x] Cap `readBody` at ~10 MB and respond `413` past it
- [x] Validate the minimal config shape on `PUT /api/config`: object, `board.columns`
- [x] Validate on `PUT /api/tasks/:id` that the body parses as a task file
- [x] Cover all three with integration tests once [[t227]] lands

      an array of non-empty strings: reject with `400` and a reason otherwise
      (frontmatter delimiters present, non-empty) before writing

## Notes

Path traversal from the same audit is already fixed — `findTaskPath`
(`src/cli/lib/board-reader.ts`) rejects any id that is not `^[a-zA-Z0-9_-]+$`.

## Report

- **Body limit.** `handleApi` now reads the body once, right after the token check,
  and answers `413` past 10 MB. Every route is covered, including `/api/board` and
  `/api/config`, which had their own uncapped readers. Bytes are counted, so a
  chunked upload without `Content-Length` is stopped too.
- **Payload checks.** `src/lib/api-validation.ts` holds both checks. The daemon, the
  Vite dev backend and the demo backend share it. A refused write answers `400` with
  a reason and leaves the file untouched.
- **Empty `board.columns` stays accepted.** Deleting the last column from the board
  sends exactly that, after its tasks are already deleted.
- **Tests.** `daemon-http-hardening.spec.ts` (21 tests, real server) and
  `api-validation.spec.ts` (16 tests). 15 of the 21 fail on the previous server.

### Not covered, on purpose

- `POST /api/tasks/:id/archive` and `/unarchive` still write the body unchecked.
- The size cap is not mirrored in `vite.config.ts` (development only).
