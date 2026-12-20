// The vallow-review skill, printed by `vallow skill show`. It ships inside
// the binary so the instructions always match the commands it has.
// skills/vallow-review/SKILL.md only points here.

export const SKILL_TEXT = `---
name: vallow-review
description: Works with a running Vallow (dead code, duplicates and health findings from fallow) through the vallow session CLI. Lists live sessions, reads findings, moves the user's focus to a finding, leaves notes the user sees in the TUI, and re-runs the analysis. Use when the user has Vallow open or asks you to walk them through its findings.
---

# Vallow Review

Vallow is a terminal UI that shows a repo's dead code, duplicate blocks and
health findings. The TUI is for the user: do NOT start \`vallow\` yourself.
Use the \`vallow session\` commands to read and drive a running Vallow.

If no session is live, ask the user to start \`vallow\` in their repo.

## Workflow

\`\`\`text
1. vallow session list                          # find live sessions
2. vallow session findings --repo . --json      # read what the last run found
3. vallow session navigate --repo . --finding <id>   # move the user's focus
4. vallow session note add --repo . --finding <id> --body "<text>"
5. (the user or you fixes code)
6. vallow session rerun --repo .                # run the engine again
7. vallow session get --repo . --json           # "fixed" counts against the first run
\`\`\`

## Session selection

Every command but \`list\` takes one of:

- \`--repo <path>\`: the session whose repo root is that path (most common)
- \`<session-id>\`: the exact id from \`list\`, when two sessions share a repo
- nothing: chosen for you when exactly one session is live

## Commands

\`\`\`bash
vallow session list [--json]
vallow session get [<session-id> | --repo <path>] [--json]
vallow session findings [<session-id> | --repo <path>] [--introduced] [--json]
vallow session navigate [<session-id> | --repo <path>] --finding <id> [--json]
vallow session note add [<session-id> | --repo <path>] --finding <id> --body <text> [--json]
vallow session note list [<session-id> | --repo <path>] [--json]
vallow session note rm [<session-id> | --repo <path>] <note-id> [--json]
vallow session mark add [<session-id> | --repo <path>] --finding <id> [--tone <tone>] [--label <text>] [--focus] [--json]
vallow session mark clear [<session-id> | --repo <path>] [--finding <id>] [--json]
vallow session compare [<session-id> | --repo <path>] --finding <clone-id> [--left <n>] [--right <n>] [--json]
vallow session delegate [<session-id> | --repo <path>] --finding <id> [--finding <id> ...] [--json]
vallow session rerun [<session-id> | --repo <path>] [--delegation <id>] [--json]
\`\`\`

- \`findings --json\` returns \`{ run, focus, fixed, audit, findings, notes,
  marks, delegations }\`. A delegation is \`{ id, findingIds, agent, pane,
  startedAt, outcome? }\`; \`outcome\` holds \`fixed\` and \`remaining\` once
  settled. Each finding has an \`id\`, a \`type\` (\`dead-code\`, \`clone\`, \`complexity\`,
  \`hotspot\`, \`target\`), a \`panel\` (\`dead-code\`, \`dupes\`, \`health\`),
  a \`rule\` and \`at: { path, line }\`, plus fields of its type.
- A finding id stays the same across re-runs while the finding exists, so
  notes stay on it after edits above it.
- \`fixed\` lists ids from the first run that the latest run no longer reports.
- When the user started \`vallow --base <ref>\` (branch review), \`audit\` is
  \`{ base, verdict, changedFiles, introduced }\` and each finding has
  \`introduced: true|false\`. \`findings --introduced\` lists only what the
  branch added: start there when asked "what did my branch add?". Outside
  an audit run, \`audit\` is null.
- \`navigate\` and \`note add\` accept only ids from the last run.
- Agent notes get ids \`agent-1\`, \`agent-2\`, …; \`note rm\` takes that id.
- \`rerun\` waits for the run to finish and prints the new counts. If a run
  is already going, it says so and returns.
- Quote \`--body\` and \`--label\` defensively in the shell.

### Comparing duplicate copies

\`compare\` diffs two copies of a duplicated block (a \`clone\` finding):
instances 1 and 2 by default, \`--left\`/\`--right\` pick others (1-based, as
listed in the finding's \`instances\`). Text rows start with two spaces (same),
\`~\` (changed, the right side follows on a \`→\` line), \`-\` (left only) or \`+\`
(right only). \`--json\` returns \`{ left, right, differs, rows }\`; each row has
\`kind\` and \`left\`/\`right\` as \`{ line, text }\`. Read it before you suggest
extracting the copies into one function: what differs becomes its parameters.

### Delegated findings

The user can hand findings to an agent (\`p\` in Vallow, or \`vallow session
delegate\`). That agent starts with a prompt naming the session id and a
delegation id such as \`d-1\`. If you are that agent:

- Fix only the findings named, then leave one note per finding saying what
  you changed.
- Finish with \`vallow session rerun <session-id> --delegation <id>\`. It runs
  the engine, waits for it, and prints which findings are fixed and which
  remain. The user sees the same result on the rows. A plain \`rerun\` does
  not settle the delegation.
- A failed run leaves the delegation open; fix the cause and run it again.

### Marks

Marks light up the rows you are talking about while you explain them.

- Tones: \`info\` (default), \`warning\`, \`error\`, \`dim\`. \`--label\` adds a
  short tag the user sees with the mark.
- \`--focus\` also moves the user's focus to the marked finding.
- Marks get ids \`mark-1\`, \`mark-2\`, …. \`mark clear --finding <id>\` clears
  one finding's marks; \`mark clear\` clears them all.
- A re-run drops the marks of findings it no longer reports.
- Marks are visual only. Leave a note when the explanation should stay.

## Guiding a review

Start with \`findings --json\` to see what there is. Move the focus to a
finding before you talk about it, so the user looks at the same row; \`mark
add --focus\` does both. Clear your marks when you move on. Leave a note when
the explanation should stay with the finding. Re-run after a fix
and report what moved to \`fixed\`.`
