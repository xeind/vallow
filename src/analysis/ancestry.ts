// The structures that enclose a duplicated block: functions, classes,
// components and JSX/HTML elements, outermost first. Port of Go v1
// internal/ui/ancestry.go. Runs on Node only: web-tree-sitter does not
// build native (docs/v2/PROBES.md).
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, extname, join } from "node:path"
import Parser from "web-tree-sitter"

export interface Ancestor {
  label: string
  /** 1-based; 0 for the "⋯" that stands for skipped levels. */
  line: number
}

/** Deep JSX nests stay readable: the outermost, "⋯", then the innermost. */
export const MAX_ANCESTRY = 5

type Grammar = "typescript" | "tsx" | "javascript" | "html"

function grammarFor(path: string): Grammar | undefined {
  switch (extname(path).toLowerCase()) {
    case ".ts":
    case ".mts":
    case ".cts":
      return "typescript"
    case ".tsx":
      return "tsx"
    case ".js":
    case ".mjs":
    case ".cjs":
    case ".jsx":
      return "javascript"
    case ".astro":
    case ".html":
    case ".vue":
    case ".svelte":
      // Template dialects: the HTML grammar recovers the element nesting
      // even around frontmatter and directives.
      return "html"
  }
  return undefined
}

let ready: Promise<void> | undefined
const languages = new Map<Grammar, Promise<Parser.Language>>()

function language(g: Grammar): Promise<Parser.Language> {
  ready ??= Parser.init()
  let lang = languages.get(g)
  if (!lang) {
    const dir = join(dirname(createRequire(import.meta.url).resolve("tree-sitter-wasms/package.json")), "out")
    lang = ready.then(() => Parser.Language.load(join(dir, `tree-sitter-${g}.wasm`)))
    languages.set(g, lang)
  }
  return lang
}

function label(n: Parser.SyntaxNode): string {
  switch (n.type) {
    case "function_declaration":
    case "generator_function_declaration":
    case "method_definition": {
      const name = n.childForFieldName("name")
      return name ? `${name.text}()` : ""
    }
    case "class_declaration": {
      const name = n.childForFieldName("name")
      return name ? `class ${name.text}` : ""
    }
    case "variable_declarator": {
      // const Foo = () => … reads as a function named Foo
      const value = n.childForFieldName("value")?.type
      const name = n.childForFieldName("name")
      return name && (value === "arrow_function" || value === "function_expression" || value === "function") ? `${name.text}()` : ""
    }
    case "jsx_element": {
      const open = n.namedChild(0)
      const name = open?.type === "jsx_opening_element" ? open.childForFieldName("name") : null
      return name ? `<${name.text}>` : ""
    }
    case "jsx_self_closing_element": {
      const name = n.childForFieldName("name")
      return name ? `<${name.text}/>` : ""
    }
    case "element": {
      const tag = n.child(0)?.namedChildren.find((c) => c.type === "tag_name")
      return tag ? `<${tag.text}>` : ""
    }
  }
  return ""
}

/**
 * The structures enclosing lines startLine..endLine of path. Empty when the
 * language is unsupported, the file is unreadable, or nothing named
 * encloses the range.
 */
export async function ancestryChain(path: string, startLine: number, endLine: number): Promise<Ancestor[]> {
  const g = grammarFor(path)
  if (!g) return []
  let src: string
  try {
    src = await readFile(path, "utf8")
  } catch {
    return []
  }
  const lang = await language(g) // also waits for Parser.init()
  const parser = new Parser()
  parser.setLanguage(lang)
  const tree = parser.parse(src)
  try {
    const start = { row: Math.max(startLine - 1, 0), column: 0 }
    const end = { row: Math.max(endLine - 1, 0), column: 0 }
    const chain: Ancestor[] = []
    for (let n: Parser.SyntaxNode | null = tree.rootNode.namedDescendantForPosition(start, end); n; n = n.parent) {
      const l = label(n)
      if (l) chain.unshift({ label: l, line: n.startPosition.row + 1 })
    }
    const outermost = chain[0]
    if (!outermost || chain.length <= MAX_ANCESTRY) return chain
    return [outermost, { label: "⋯", line: 0 }, ...chain.slice(chain.length - (MAX_ANCESTRY - 2))]
  } finally {
    tree.delete()
    parser.delete()
  }
}
