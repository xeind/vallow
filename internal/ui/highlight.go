package ui

import (
	"os"
	"strings"
	"time"

	"github.com/alecthomas/chroma/v2"
	"github.com/alecthomas/chroma/v2/formatters"
	"github.com/alecthomas/chroma/v2/lexers"
)

// fileCache memoizes the loaded + highlighted preview per file. View() runs
// on every keystroke; without this, each j/k press re-reads the file and
// re-tokenizes it whole.
type fileEntry struct {
	mtime  time.Time
	plain  []string
	styled []string
}

var fileCache = map[string]*fileEntry{}

// loadFile returns normalized plain and syntax-highlighted lines for path,
// cached until the file's mtime changes.
func loadFile(path string) (plain, styled []string, err error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, nil, err
	}
	if e, ok := fileCache[path]; ok && e.mtime.Equal(info.ModTime()) {
		return e.plain, e.styled, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, err
	}
	// normalize CRLF: a stray \r written into a panel row resets the terminal
	// cursor and the padding overwrites the border
	src := strings.ReplaceAll(string(data), "\r\n", "\n")
	src = strings.ReplaceAll(src, "\r", "")
	src = strings.ReplaceAll(src, "\t", "    ")
	e := &fileEntry{
		mtime:  info.ModTime(),
		plain:  strings.Split(src, "\n"),
		styled: highlightLines(path, src),
	}
	fileCache[path] = e
	return e.plain, e.styled, nil
}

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
