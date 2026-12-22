// Brings back a project's view at start and saves it on quit.
import { loadState, updateState, type ProjectState } from "../../config/state.ts"
import { initialView, type ViewState } from "../state.ts"

/**
 * The view Vallow starts with in `root`: the remembered panel, folds,
 * filter, compare choice and unsent comments. The first start on a machine also shows the
 * hint line, and marks it seen at once, so it shows once even after a crash.
 */
export function startView(root: string, path: string): ViewState {
  const state = loadState(path)
  const p = state.projects[root]
  const view = initialView()
  if (!state.hintSeen) updateState(path, (s) => ({ ...s, hintSeen: true }))
  return {
    ...view,
    firstRunHint: !state.hintSeen,
    ...(p
      ? {
          panel: p.panel,
          expanded: p.expanded,
          filter: { text: p.filter, editing: false },
          ...(p.compare ? { compare: p.compare } : {}),
          ...(p.drafts ? { drafts: p.drafts } : {}),
        }
      : {}),
  }
}

export function rememberView(root: string, path: string, v: ViewState): void {
  const p: ProjectState = {
    panel: v.panel,
    expanded: [...v.expanded],
    filter: v.filter.text,
    ...(v.compare ? { compare: v.compare } : {}),
    ...(Object.keys(v.drafts).length ? { drafts: { ...v.drafts } } : {}),
  }
  updateState(path, (s) => ({ ...s, projects: { ...s.projects, [root]: p } }))
}
