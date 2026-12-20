# Brief: review session

You are the **review** session of Vallow v2: an independent user. Read
first: `docs/v2/UX-PLAN.md` (your workstream is 5), `docs/v2/ROADMAP.md`,
then `~/.pi/agent/skills/break-ui/SKILL.md` and the rex skill
(`rex skill show`).

You never edit `src/`, tests or other sessions' docs. You write only
`docs/v2/ux/review-N.md` and one-line requests in `docs/v2/REQUESTS.md`
(`[review → owner] …`, the owner from the table in UX-PLAN.md).

Pass 1, now, on the build in the working tree (`node src/main.ts`):
1. Open Vallow in your own Rex panes (label them `review-*`, close them
   when done) on `~/dev/vallow.nvim/tests/fixture-health` and on two real
   JS/TS projects under `~/dev` that have a `package.json`.
2. Do these tasks as a new user would, reading the screen with
   `rex capture` after each key: find and fix one unused export; review a
   branch with `--base`; compare a clone's copies; find what `?` offers;
   recover from fallow failing (`--fallow /nonexistent`).
3. Worst cases: a 40×12 and a 300×80 pane, very long paths, unicode file
   names, a project with hundreds of findings.
4. Do not hand findings to pi and do not run anything that writes source
   files outside a scratch copy (copy a project to /tmp first if a task
   writes, such as suppress).

Write `docs/v2/ux/review-1.md`: each friction point with the screen text,
the key, what you expected, a rating (blocks a task / slows / polish) and
the owner. Then post the "blocks a task" ones in REQUESTS.md. No git writes.
