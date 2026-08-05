package ui

import (
	"strings"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/formatters"
	"github.com/alecthomas/chroma/v2/lexers"
)

// vallowStyle maps chroma tokens onto the active theme (set by theme.apply)
// so the code preview and the UI chrome always match.
var vallowStyle *chroma.Style

func buildChromaStyle(t Theme) *chroma.Style {
	return chroma.MustNewStyle("vallow", chroma.StyleEntries{
		chroma.Text:              t.Text,
		chroma.Error:             t.Bad,
		chroma.Comment:           "italic " + t.Dim,
		chroma.Keyword:           t.Keyword,
		chroma.Operator:          t.Keyword,
		chroma.Punctuation:       t.Text,
		chroma.Name:              t.Text,
		chroma.NameTag:           t.Tag,
		chroma.NameAttribute:     t.Const,
		chroma.NameFunction:      t.Func,
		chroma.NameClass:         t.Func,
		chroma.NameBuiltin:       t.Const,
		chroma.NameConstant:      t.Const,
		chroma.LiteralString:     t.String,
		chroma.LiteralNumber:     t.Const,
		chroma.GenericDeleted:    t.Bad,
		chroma.GenericInserted:   t.Good,
		chroma.GenericSubheading: t.Dim,
	})
}

// highlightLines syntax-highlights source for the given filename and returns
// one ANSI-styled string per input line. Falls back to plain text.
func highlightLines(filename, source string) []string {
	plain := strings.Split(source, "\n")

	lexer := lexers.Match(filename)
	if lexer == nil {
		return plain
	}
	style := vallowStyle
	formatter := formatters.Get("terminal16m")
	if formatter == nil {
		return plain
	}

	it, err := chroma.Coalesce(lexer).Tokenise(nil, source)
	if err != nil {
		return plain
	}
	var b strings.Builder
	if err := formatter.Format(&b, style, it); err != nil {
		return plain
	}
	out := strings.Split(b.String(), "\n")
	if len(out) != len(plain) {
		return plain // highlighting changed line structure; don't trust it
	}
	return out
}
