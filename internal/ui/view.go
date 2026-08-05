package ui

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/charmbracelet/lipgloss"
)

const previewContext = 9 // lines above/below the finding

func (m Model) View() string {
	if m.width == 0 {
		return "loading…"
	}
	return lipgloss.JoinVertical(lipgloss.Left,
		m.viewTabs(),
		m.viewBody(),
		m.viewFooter(),
	)
}

func (m Model) viewTabs() string {
	var tabs []string
	for i := tab(0); i < tabCount; i++ {
		total := 0
		for _, g := range m.groups[i] {
			total += len(g.children)
		}
		label := fmt.Sprintf("%s %d", tabNames[i], total)
		if i == m.active {
			tabs = append(tabs, sTabActive.Render(label))
		} else {
			tabs = append(tabs, sTab.Render(label))
		}
	}
	left := " " + lipgloss.JoinHorizontal(lipgloss.Top, tabs...)

	right := ""
	if m.report != nil && m.report.Score != nil {
		s := m.report.Score
		style := sGood
		if s.Score < 80 {
			style = sWarn
		}
		if s.Score < 60 {
			style = sBad
		}
		right = style.Render(fmt.Sprintf("● health %d %s", s.Score, s.Grade))
	}
	gap := m.width - lipgloss.Width(left) - lipgloss.Width(right) - 1
	if gap < 1 {
		gap = 1
	}
	return left + strings.Repeat(" ", gap) + right
}

func (m Model) viewBody() string {
	if m.showHelp {
		return m.viewHelp()
	}
	bodyH := m.height - 2
	listW := m.width * 2 / 5
	detailW := m.width - listW

	rows := m.visibleRows()
	pos := ""
	if len(rows) > 0 {
		pos = fmt.Sprintf("%d/%d", min(m.cursor[m.active], len(rows)-1)+1, len(rows))
	}
	listTitle := tabNames[m.active]
	if m.query != "" {
		listTitle += fmt.Sprintf(" /%s", m.query)
	}

	list := panel(listTitle, pos, m.viewList(listW-2, bodyH-2), listW, bodyH, true)
	detail := panel("Detail", m.previewFooter(), m.viewDetail(detailW-2, bodyH-2), detailW, bodyH, false)

	return lipgloss.JoinHorizontal(lipgloss.Top, list, detail)
}

func (m Model) viewList(w, h int) string {
	rows := m.visibleRows()
	if len(rows) == 0 {
		if m.loading {
			return sDim.Render("running fallow…")
		}
		if m.query != "" {
			return sDim.Render("no matches")
		}
		return sGood.Render("✓ no findings")
	}
	cur := min(m.cursor[m.active], len(rows)-1)
	start := min(m.offset[m.active], max(0, len(rows)-h))
	if cur < start {
		start = cur
	}
	if cur >= start+h {
		start = cur - h + 1
	}
	end := min(len(rows), start+h)

	var b strings.Builder
	for i := start; i < end; i++ {
		b.WriteString(m.renderRow(rows[i], i == cur, w))
		if i < end-1 {
			b.WriteString("\n")
		}
	}
	return b.String()
}

func (m Model) renderRow(r row, selected bool, w int) string {
	if r.header {
		chev := "▾"
		if m.collapsed[m.key(r.groupID)] {
			chev = "▸"
		}
		text := fmt.Sprintf("%s %s (%s)", chev, r.title, r.note)
		if selected {
			return sSelectedHdr.Width(w).Render(truncate(" "+text, w))
		}
		return sHeader.Render(truncate(" "+text, w))
	}

	dot := severityStyle(r.severity).Render("●")
	title := r.title
	note := r.note
	// layout: "   ● title  note" with note right-dimmed, both truncated
	avail := w - 5
	if lipgloss.Width(title) > avail {
		title = truncate(title, avail)
		note = ""
	} else if note != "" {
		rest := avail - lipgloss.Width(title) - 2
		note = truncate(note, rest)
	}
	if selected {
		line := "   " + title
		if note != "" {
			line += "  " + note
		}
		return sSelected.Width(w).Render(truncate(line, w))
	}
	out := "   " + dot + " " + sTitle.Render(title)
	if note != "" {
		out += "  " + sDim.Render(note)
	}
	return out
}

func (m Model) viewDetail(w, h int) string {
	sel := m.selected()
	if sel == nil {
		return sDim.Render("nothing selected")
	}
	if sel.header {
		return sDim.Render("group — enter/space to toggle, l/h expand/collapse")
	}
	var b strings.Builder
	b.WriteString(sAccent.Render(relPath(m.root, sel.path)))
	if sel.line > 0 {
		b.WriteString(sDim.Render(fmt.Sprintf(":%d", sel.line)))
	}
	b.WriteString("\n\n")
	tbl := m.viewStats(sel, w)
	b.WriteString(tbl)
	b.WriteString("\n\n")
	used := 3 + strings.Count(tbl, "\n") + 1
	b.WriteString(m.preview(sel, w, h-used))
	return b.String()
}

// viewStats renders the finding's metadata as an aligned key/value table on a
// raised surface.
func (m Model) viewStats(sel *row, w int) string {
	if len(sel.stats) == 0 {
		return ""
	}
	var lines []string
	maxW := 0
	for _, p := range sel.stats {
		val := p.v
		style := sTableVal
		if p.k == "Severity" || p.k == "Exceeded" {
			style = severityStyle(strings.ToLower(val)).Bold(true).Background(cSurface)
		}
		line := sTableKey.Render(p.k) + style.Render(truncate(val, w-16))
		maxW = max(maxW, lipgloss.Width(line))
		lines = append(lines, line)
	}
	// fixed width so the surface bg forms a clean rectangle, not a ragged edge
	return sTableBox.Width(min(w, maxW+2)).Render(strings.Join(lines, "\n"))
}

func (m Model) previewFooter() string {
	sel := m.selected()
	if sel == nil || sel.path == "" {
		return ""
	}
	return filepath.Base(sel.path)
}

func (m Model) preview(sel *row, w, h int) string {
	if sel.path == "" || h < 3 {
		return ""
	}
	data, err := os.ReadFile(sel.path)
	if err != nil {
		return sFaint.Render("cannot read " + filepath.Base(sel.path))
	}
	src := strings.ReplaceAll(string(data), "\t", "    ")
	styled := highlightLines(sel.path, src)
	plain := strings.Split(src, "\n")

	center := max(sel.line, 1)
	ctx := min(previewContext, max(1, (h-1)/2))
	start := max(1, center-ctx)
	end := min(len(plain), center+ctx)

	var b strings.Builder
	for n := start; n <= end; n++ {
		text := styled[n-1]
		if lipgloss.Width(text) > w-7 {
			text = truncate(plain[n-1], w-7) // drop ANSI rather than slice mid-escape
		}
		if n == center {
			b.WriteString(sHitLine.Render(fmt.Sprintf("▌%4d ", n)))
			b.WriteString(sHitLine.Render(truncate(plain[n-1], w-7)))
		} else {
			b.WriteString(sFaint.Render(fmt.Sprintf(" %4d ", n)))
			b.WriteString(text)
		}
		if n < end {
			b.WriteString("\n")
		}
	}
	return b.String()
}

func (m Model) viewFooter() string {
	if m.filtering {
		return sAccent.Render(" /") + sTitle.Render(m.query) + sDim.Render("▌  enter keep · esc clear")
	}
	binds := [][2]string{
		{"tab", "switch"}, {"j/k", "move"}, {"h/l", "fold"},
		{"↵", "open"}, {"/", "filter"}, {"r", "refresh"}, {"?", "help"}, {"q", "quit"},
	}
	var parts []string
	for _, kb := range binds {
		parts = append(parts, sKeycap.Render(kb[0])+" "+sKeyDesc.Render(kb[1]))
	}
	keys := " " + strings.Join(parts, sFaint.Render(" · "))
	status := m.status
	gap := m.width - lipgloss.Width(keys) - lipgloss.Width(status) - 1
	if gap < 1 {
		gap = 1
	}
	return keys + strings.Repeat(" ", gap) + sDim.Render(status)
}

func (m Model) viewHelp() string {
	help := `
  vallow — fallow findings TUI

  1 / 2 / 3       jump to Dead Code / Dupes / Health
  tab / shift+tab cycle tabs
  j/k, ↑/↓        move    ctrl+d/u  half page    g/G  top/bottom
  h / l, space    collapse / expand group (enter on a header toggles too)
  enter           open finding in $EDITOR at line
  /               filter findings    esc  clear filter
  r               re-run fallow
  ?               toggle this help
  q               quit
`
	return panel("Help", "", sTitle.Render(help), m.width, m.height-2, true)
}

func truncate(s string, w int) string {
	if w <= 0 {
		return ""
	}
	r := []rune(s)
	if len(r) <= w {
		return s
	}
	if w <= 1 {
		return "…"
	}
	return string(r[:w-1]) + "…"
}
