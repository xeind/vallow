package ui

import (
	"strings"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/formatters"
	"github.com/alecthomas/chroma/v2/lexers"
	"github.com/alecthomas/chroma/v2/styles"
)

// highlightLines syntax-highlights source for the given filename and returns
// one ANSI-styled string per input line. Falls back to plain text.
func highlightLines(filename, source string) []string {
	plain := strings.Split(source, "\n")

	lexer := lexers.Match(filename)
	if lexer == nil {
		return plain
	}
	style := styles.Get("base16-snazzy")
	formatter := formatters.Get("terminal16m")
	if style == nil || formatter == nil {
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
