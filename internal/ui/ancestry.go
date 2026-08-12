package ui

import (
	"context"
	"os"
	"path/filepath"
	"strings"

	sitter "github.com/smacker/go-tree-sitter"
	"github.com/smacker/go-tree-sitter/html"
	"github.com/smacker/go-tree-sitter/javascript"
	"github.com/smacker/go-tree-sitter/typescript/tsx"
	"github.com/smacker/go-tree-sitter/typescript/typescript"
)

// anc is one enclosing structure of a duplicated block: a function, class,
// component, or JSX/HTML element.
type anc struct {
	label string
	line  int
}

// maxAncestry keeps deep JSX nests readable: outermost + ⋯ + the innermost.
const maxAncestry = 5

// ancestryChain parses path and returns the structures enclosing the line
// range, outermost first. Empty when the language is unsupported, the file
// is unreadable, or nothing named encloses the range.
func ancestryChain(path string, startLine, endLine int) []anc {
	lang := languageFor(path)
	if lang == nil {
		return nil
	}
	src, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	p := sitter.NewParser()
	p.SetLanguage(lang)
	tree, err := p.ParseCtx(context.Background(), nil, src)
	if err != nil {
		return nil
	}
	defer tree.Close()
	node := tree.RootNode().NamedDescendantForPointRange(
		sitter.Point{Row: uint32(max(startLine-1, 0))},
		sitter.Point{Row: uint32(max(endLine-1, 0))},
	)
	var chain []anc
	for n := node; n != nil; n = n.Parent() {
		if label := nodeLabel(n, src); label != "" {
			chain = append(chain, anc{label: label, line: int(n.StartPoint().Row) + 1})
		}
	}
	for i, j := 0, len(chain)-1; i < j; i, j = i+1, j-1 {
		chain[i], chain[j] = chain[j], chain[i] // outermost first
	}
	if len(chain) > maxAncestry {
		out := append([]anc{}, chain[0], anc{label: "⋯", line: 0})
		chain = append(out, chain[len(chain)-(maxAncestry-2):]...)
	}
	return chain
}

func languageFor(path string) *sitter.Language {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".ts", ".mts", ".cts":
		return typescript.GetLanguage()
	case ".tsx":
		return tsx.GetLanguage()
	case ".js", ".mjs", ".cjs", ".jsx":
		return javascript.GetLanguage()
	case ".astro", ".html", ".vue", ".svelte":
		// template dialects: the HTML grammar is lenient enough to recover
		// the element ancestry even around frontmatter and directives
		return html.GetLanguage()
	}
	return nil
}

// nodeLabel names the structures worth showing; every other node is "".
func nodeLabel(n *sitter.Node, src []byte) string {
	switch n.Type() {
	case "function_declaration", "generator_function_declaration", "method_definition":
		if name := n.ChildByFieldName("name"); name != nil {
			return name.Content(src) + "()"
		}
	case "class_declaration":
		if name := n.ChildByFieldName("name"); name != nil {
			return "class " + name.Content(src)
		}
	case "variable_declarator":
		// const Foo = () => … reads as a function named Foo
		v := n.ChildByFieldName("value")
		if v != nil {
			switch v.Type() {
			case "arrow_function", "function_expression", "function":
				if name := n.ChildByFieldName("name"); name != nil {
					return name.Content(src) + "()"
				}
			}
		}
	case "jsx_element":
		if open := n.NamedChild(0); open != nil && open.Type() == "jsx_opening_element" {
			if name := open.ChildByFieldName("name"); name != nil {
				return "<" + name.Content(src) + ">"
			}
		}
	case "jsx_self_closing_element":
		if name := n.ChildByFieldName("name"); name != nil {
			return "<" + name.Content(src) + "/>"
		}
	case "element": // html grammar (astro/vue/svelte templates)
		if st := n.Child(0); st != nil {
			for i := 0; i < int(st.NamedChildCount()); i++ {
				if c := st.NamedChild(i); c != nil && c.Type() == "tag_name" {
					return "<" + c.Content(src) + ">"
				}
			}
		}
	}
	return ""
}
