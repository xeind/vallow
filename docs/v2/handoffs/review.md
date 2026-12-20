# Handoff: review session

Owned paths: docs/v2/ux/review-*.md; one-line requests in docs/v2/REQUESTS.md.
Never edit src/, tests or other sessions' docs. No git writes.

## Finished
- Pass 1 on be19226: docs/v2/ux/review-1.md (3 blocks, 10 slows, 8 polish).
- Blockers posted at the end of REQUESTS.md: B1 40x12 layout (ui), B2 help
  cannot scroll (ui + ux), B3 workspace_diagnostics dropped (engine, then ui).
- Rex review sessions closed. `sh .agents/verify.sh` passed at handoff.

## In progress
- Nothing. Scratch copies stay in /tmp/vallow-review (about 550 MB:
  fixture-health, pi-tatui, ai-job-search, worst, big-2000.json) for pass 2.
  Deleting them needs approval. Driver script: /tmp/vallow-review-tools/drive.sh
  (needs RS=<session id>; steps: key, text:STR, sleep:S, size:COLSxROWS).

## Next 3 steps
1. Wait for the next landed round (motion, look, layout, first minute).
2. Pass 2: rerun the five tasks and B1-B3, S1-S10 on the new HEAD in new
   `review-*` Rex sessions; use a fresh `rex new` session for resize tests
   (a pane owned by a client ignores resize). The shell there is nushell: use `;`.
3. Write docs/v2/ux/review-2.md; post any remaining "blocks a task" lines.

## Open requests waited on
- [review → ui] 40x12 layout (B1); [review → ui] help scroll (B2).
- [review → engine] keep workspace_diagnostics (B3); [review → ui] show them.
