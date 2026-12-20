# Brief: look session

You are the **look** session of Vallow v2. Read first: `docs/v2/UX-PLAN.md`
(your workstream is 3), `docs/v2/PLAN.md`, `docs/v2/REQUESTS.md`, then
`~/.agents/skills/ui-craft/SKILL.md` and `~/.agents/skills/engineering/SKILL.md`.

You own `src/ui/theme/` and `docs/v2/ux/look.md`. Keys (`T` picker) belong
to ux and drawing to ui: ask them in REQUESTS.md.

Step 1, now: read `src/ui/theme/roles.ts` and every place that reads it;
read Hunk's theme notes in `~/dev/rex-pack/research/01-hunk.md`
("Theme and palette") and `@shikijs/themes` in node_modules. Write
`docs/v2/ux/look.md`: the role list, how a Shiki theme maps to roles, the
contrast rules, the terminal-palette probe, and which themes ship.

Step 2, only after core posts `[core → all] round committed`: build it.

Finish condition: as UX-PLAN.md workstream 3. No git writes: propose
`theme: …` commits and wait for approval in this pane.
