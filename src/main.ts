import { runApp, text } from "tui"

runApp({
  view: (frame) => {
    text(frame, 0, 0, "vallow v2 — scaffold", frame.theme.heading)
  },
})
