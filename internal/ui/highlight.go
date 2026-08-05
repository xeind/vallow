package ui

import (
	"strings"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/formatters"
	"github.com/alecthomas/chroma/v2/lexers"
)

// vallowStyle maps chroma tokens onto the active theme (set by theme.apply)
// so the code preview and the UI chrome always match.
var (
	vallowStyle         *chroma.Style
	vallowFormatterName = "terminal16m"
)

func buildChromaStyle(t Theme) *chroma.Style {
	text, dim, bad, good := t.Text, t.Dim, t.Bad, t.Good
	if t.ANSI {
		// chroma needs hex; these primaries map onto the right ANSI slots
		// through the terminal16 formatter
		text, dim, bad, good = "#c0c0c0", "#808080", "#800000", "#008000"
	}
	return chroma.MustNewStyle("vallow", chroma.StyleEntries{
		chroma.Text:              text,
		chroma.Error:             bad,
		chroma.Comment:           "italic " + dim,
		chroma.Keyword:           t.Keyword,
		chroma.Operator:          t.Keyword,
		chroma.Punctuation:       text,
		chroma.Name:              text,
		chroma.NameTag:           t.Tag,
		chroma.NameAttribute:     t.Const,
		chroma.NameFunction:      t.Func,
		chroma.NameClass:         t.Func,
		chroma.NameBuiltin:       t.Const,
		chroma.NameConstant:      t.Const,
		chroma.LiteralString:     t.String,
		chroma.LiteralNumber:     t.Const,
		chroma.GenericDeleted:    bad,
		chroma.GenericInserted:   good,
		chroma.GenericSubheading: dim,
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
	formatter := formatters.Get(vallowFormatterName)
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
