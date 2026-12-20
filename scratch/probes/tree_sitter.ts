// Probe: does web-tree-sitter (WASM) parse TSX and walk ancestors, under Node and native?
// Usage: tree_sitter <node_modules dir> <file.tsx> <line>
import { readFileSync } from "node:fs"
import { Language, Parser } from "web-tree-sitter"

const modules = process.argv[2] ?? "node_modules"
const file = process.argv[3] ?? ""
const line = Number(process.argv[4] ?? "1")

const t0 = Date.now()
await Parser.init({ locateFile: () => `${modules}/web-tree-sitter/web-tree-sitter.wasm` })
const lang = await Language.load(`${modules}/@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm`)
const parser = new Parser()
parser.setLanguage(lang)
const tree = parser.parse(readFileSync(file, "utf8"))
if (!tree) throw new Error("parse returned null")

const named = new Set(["function_declaration", "class_declaration", "method_definition", "arrow_function", "jsx_element"])
let node = tree.rootNode.descendantForPosition({ row: line - 1, column: 0 })
const chain: string[] = []
while (node) {
  if (named.has(node.type)) {
    const name = node.childForFieldName("name")?.text ?? node.child(0)?.text?.slice(0, 20) ?? ""
    chain.unshift(`${node.type}:${name}@${node.startPosition.row + 1}`)
  }
  node = node.parent
}
console.log(`ms=${Date.now() - t0}`)
console.log(chain.join(" > ") || "(no enclosing structure)")
