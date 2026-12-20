// Probe: does Shiki with its JavaScript regex engine highlight TSX, under Node and native?
// Uses @shikijs/primitive: tokens only, no HTML output (@shikijs/core pulls in
// hast-util-to-html, which scriptc can only run through an embedded Node).
// Usage: shiki <file.tsx>
import { readFileSync } from "node:fs"
import { codeToTokensBase, createShikiPrimitive } from "@shikijs/primitive"
// Precompiled grammars + the raw engine: regexes were translated at publish time,
// so oniguruma-to-es (another Node-only module under scriptc) never loads.
import { createJavaScriptRawEngine } from "@shikijs/engine-javascript/raw"
import tsx from "@shikijs/langs-precompiled/tsx"
import githubDark from "@shikijs/themes/github-dark"

const file = process.argv[2] ?? ""
const t0 = Date.now()
const hl = createShikiPrimitive({
  themes: [githubDark],
  langs: [tsx],
  engine: createJavaScriptRawEngine(),
})
const t1 = Date.now()
const tokens = codeToTokensBase(hl, readFileSync(file, "utf8"), { lang: "tsx", theme: "github-dark" })
const t2 = Date.now()

let count = 0
for (const line of tokens) count += line.length
console.log(`init_ms=${t1 - t0} tokenize_ms=${t2 - t1} lines=${tokens.length} tokens=${count}`)
const first = tokens[6] ?? []
console.log(first.map((t) => `${t.content}|${t.color ?? "-"}`).join("  "))
