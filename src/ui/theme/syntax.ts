// The code preview's TextMate theme, built from the palette's syntax roles so
// code colours change with the theme instead of coming from a Shiki theme.
import { palette } from "./roles.ts"

export const SYNTAX_THEME_NAME = "vallow"

export const syntaxTheme = {
  name: SYNTAX_THEME_NAME,
  type: "dark" as const,
  colors: { "editor.foreground": palette.text, "editor.background": "#000000" },
  tokenColors: [
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: palette.comment, fontStyle: "italic" } },
    { scope: ["keyword", "storage", "storage.type", "storage.modifier", "keyword.operator.new", "keyword.control"], settings: { foreground: palette.keyword } },
    { scope: ["string", "punctuation.definition.string", "string.template"], settings: { foreground: palette.string } },
    { scope: ["entity.name.function", "support.function", "meta.function-call entity.name.function"], settings: { foreground: palette.func } },
    { scope: ["entity.name.tag", "support.class.component", "entity.name.type", "support.type", "entity.other.attribute-name"], settings: { foreground: palette.tag } },
    { scope: ["constant", "constant.numeric", "constant.language", "variable.other.constant", "support.constant"], settings: { foreground: palette.constant } },
    { scope: ["punctuation", "meta.brace", "keyword.operator"], settings: { foreground: palette.dim } },
    { scope: ["support.type.property-name.json"], settings: { foreground: palette.func } },
  ],
}
