# Brief: ux session (Wave 1)

You are the **ux** session of Vallow v2. Read first, in order:
`docs/v2/PLAN.md`, `docs/v2/REQUESTS.md`, `docs/v2/PROBES.md`, then
`~/.agents/skills/engineering/SKILL.md`.

## You own

`src/ui/state.ts`, `src/ui/commands.ts`, `src/ui/keys.ts`, `src/ui/flows/`,
`src/config/`. Edit nothing else; ask the owner through REQUESTS.md.

## Goal

Every key Go v1 has works in v2 through one command table, and help and
footer hints come from that table.

1. **First, within your first hour:** `src/ui/state.ts` with `ViewState`
   and `initialView()` (focused panel, selection per panel, scroll, filter,
   open overlay, toasts). Post `[ux → ui] state.ts ready` in REQUESTS.md.
   ui draws against it.
2. `src/ui/commands.ts`: `Command = { id, keys, label, group, enabled(ctx),
   run(ctx) }` with stable ids like `panel.next`, `finding.open`. One
   `handleKey(key, ctx)` that ui's `app.ts` calls.
3. Port Go v1's keys (README "Keys" table): panels 1/2/3 and tab, h/l
   groups, j/k/ctrl+d/ctrl+u/g/G, enter to open in `$EDITOR` (the method that
   passed in `scratch/probes/editor_handoff.ts`; re-run fallow on return),
   space to fold clones, [ ] preview scroll, a action menu, s suppress,
   y copy, / filter, r re-run, ? help, q quit.
4. Then the Go v1 backlog: watch mode, undo-suppress, a config file with
   user keybindings (a user key replaces the default for that command id).

## Look at

Go v1 `internal/ui/model.go` and `hints.go`; Hunk's command and key routing
in `~/dev/rex-pack/research/01-hunk.md` ("Keys, focus, mouse, resize");
rex-pack `ui/src/keys.ts`, `hints.ts`.

## Finish condition

`sh .agents/verify.sh` passes, with tests that press keys through
`createTestApp` or call `handleKey` and check `ViewState` and the store.
One test proves help lists exactly the enabled commands.

## Rules

No git writes: propose the commit (only your paths, `ux: …` subject) and
wait for approval in this pane. Label claims measured, inferred or guess.
