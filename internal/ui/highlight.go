package ui

import (
	"strings"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/formatters"
	"github.com/alecthomas/chroma/v2/lexers"
)

// vallowStyle maps chroma tokens onto the app palette (theme.go) so the code
// preview and the UI chrome share one theme.
var vallowStyle = chroma.MustNewStyle("vallow", chroma.StyleEntries{
	chroma.Text:              hexText,
	chroma.Error:             hexBad,
	chroma.Comment:           "italic " + hexDim,
	chroma.Keyword:           hexAccent,
	chroma.Operator:          hexDim,
	chroma.Punctuation:       hexDim,
	chroma.Name:              hexText,
	chroma.NameTag:           hexPrimary,
	chroma.NameAttribute:     hexWarn,
	chroma.NameFunction:      hexPrimary,
	chroma.NameClass:         hexWarn,
	chroma.NameBuiltin:       hexPrimary,
	chroma.NameConstant:      hexPrimary,
	chroma.LiteralString:     hexGood,
	chroma.LiteralNumber:     hexPrimary,
	chroma.GenericDeleted:    hexBad,
	chroma.GenericInserted:   hexGood,
	chroma.GenericSubheading: hexDim,
})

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
