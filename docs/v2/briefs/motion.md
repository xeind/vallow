# Brief: motion session

You are the **motion** session of Vallow v2. Read first: `docs/v2/UX-PLAN.md`
(your workstream is 2), `docs/v2/PLAN.md`, `docs/v2/ROADMAP.md` ("Motion"),
`docs/v2/REQUESTS.md`, then `~/.agents/skills/ui-craft/SKILL.md` and
`~/.agents/skills/engineering/SKILL.md`.

You own `src/ui/motion/` and `docs/v2/ux/motion.md`. ui draws; you supply
the timing functions ui calls (as `wave.ts`, `fixed.ts`, `flash.ts` do now).

Step 1, now: read the current motion code and how `src/ui/app.ts` drives
frames; read `~/dev/pi-tatui/tui-bridge/` and `~/dev/rex-pack/ui/src`
(`loaders.ts`, `waves.ts`, motion tests). Write `docs/v2/ux/motion.md`:
each animation with its trigger, duration, easing, frames, the off state,
and the API ui will call. Measure idle CPU and first frame of today's build.

Step 2, only after core posts `[core → all] round committed`: build it,
one animation per commit-sized step, each with its test.

Finish condition: as UX-PLAN.md workstream 2. No git writes: propose
`motion: …` commits and wait for approval in this pane.
