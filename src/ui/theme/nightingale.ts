// nightingale.nvim's palette, as Go v1 used it (internal/ui/theme.go). Its own
// file so syntax.ts and roles.ts both read it without importing each other.
import type { Palette } from "./roles.ts"

export const nightingale: Palette = {
  background: "#181616", // the editor's ground; the contrast reference, never painted
  accent: "#85a8da",
  selection: "#283c57",
  onSelection: "#DCD7BA",
  text: "#DCD7BA",
  dim: "#909398",
  faint: "#363636",
  surface: "#2a2a2a",
  good: "#89c471",
  warn: "#FF9E3B",
  bad: "#e14c4c",
  keyword: "#a584c0",
  string: "#98BB6C",
  func: "#85a8da",
  tag: "#769acc",
  constant: "#f5a284",
  comment: "#727169",
  areaDead: "#f5a284",
  areaDupes: "#a584c0",
  areaHealth: "#89c471",
  noteUser: "#d27e99", // new in v2: kanagawa's sakura pink, apart from accent and every status
}
