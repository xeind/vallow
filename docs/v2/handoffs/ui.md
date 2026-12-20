# ui handoff (owns src/ui/draw, src/ui/app.ts, src/main.ts)

Finished (uncommitted until core lands /tmp/vallow-commit-ui.txt): wave3 loop, ui's draw part.
- draw/thread.ts: threads (root, replies indented with ↳, resolved dim with ✓ and "· resolved", selected note with ▌ in thread mode). Detail and the notes column use it; Detail shows "✎ N comments · t reads the thread" when the thread has no room beside the code.
- Row badges: ✎N = the user's open threads, ◆N = agent notes on unresolved threads (list.ts noteCounts). Status line "✎ N open" never drops. app.ts toasts "agent replied on <finding> · ]n" for new agent replies.
- Composer (chooser.ts drawComposer) over the bottom of Detail; a reply quotes the note it answers. Agent picker via drawChooser, title "Send N open comments to".
- themes.pinned from config.theme (ux's request) replaces ui's own themePinned.

Wired: main.ts passes server.agents to the TUI as ctx.agents (A), and keepNotes(store, notesPath(root)) runs before the TUI starts. loop_stub.ts is gone; draw/ reads ux's state.ts.

Next 3 steps:
1. Draw ux's "ignore" overlay if ux asks (the confirm diff for ignore in .fallowrc).
2. Live loop in Rex with agent-api's `note reply` / `note resolve`: reply toast, ◆ pulse, ✓ resolved.
3. Mode badges for "composer" and "agents" come from ux's modeOf; check they read well in the status line.

Waiting on: ux's state.ts and keys (m, t, r, x, R, A); agent-api's note reply/resolve CLI for the live check.
