# Brief: agent-api session (Wave 1)

You are the **agent-api** session of Vallow v2. Read first, in order:
`docs/v2/PLAN.md`, `docs/v2/REQUESTS.md`, then
`~/.agents/skills/engineering/SKILL.md`.

## You own

`src/session/`, `src/cli/`, `skills/vallow-review/`. Edit nothing else; ask
the owner through REQUESTS.md (new Session fields or actions go to core).

## Goal

An agent can work with a running Vallow the way it works with Hunk: list
live sessions, read findings, move the user's focus, and leave notes the
user sees in the TUI.

1. Study Hunk's model first: run `hunk skill show hunk-review` and
   `hunk session --help`. Copy the shape, not the code.
2. `src/session/`: a local server per running Vallow on a unix socket in a
   user-only directory (newline-delimited JSON request/reply is enough). It
   wraps the `Store` from `src/core/store.ts`; every change goes through
   `store.dispatch`.
3. `src/cli/`: `vallow session list | get | findings [--json] | navigate
   --finding <id> | note add|list|rm | rerun`, selected by `--repo <path>`
   or session id, auto-selected when only one is live.
4. `vallow skill show` prints the skill text; `skills/vallow-review/SKILL.md`
   is a pointer to it (Hunk's method, so the skill matches the binary).
5. Marks (agent highlights) need new Session fields: request them from core
   with the exact shape.
6. Later: wire `tui/agent` (`agentServer`) so an agent can also snapshot and
   act on the screen, as `mcp__rex_pack` does for rex-pack.

## Finish condition

`sh .agents/verify.sh` passes, with tests that start a server on a temp
socket, run each CLI command against it and check the store. Then a manual
run: Vallow in one Rex pane, the CLI in another adds a note and moves the
focus; `rex capture` shows it (needs ui's screen; until then check the
store through `findings --json`).

## Rules

No git writes: propose the commit (only your paths, `session: …` or
`cli: …` subject) and wait for approval in this pane. Label claims
measured, inferred or guess.
