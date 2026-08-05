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
		label := fmt.Sprintf("[%d] %s %d", i+1, tabNames[i], len(m.rows[i]))
		if i == m.active {
			tabs = append(tabs, sTabActive.Render(label))
		} else {
			tabs = append(tabs, sTab.Render(label))
		}
	}
	left := lipgloss.JoinHorizontal(lipgloss.Top, tabs...)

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
	bodyH := m.height - 2 // tab bar + footer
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
	detail := panel("Preview", m.previewFooter(), m.viewDetail(detailW-2, bodyH-2), detailW, bodyH, false)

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
	perRow := 2
	visible := max(1, h/perRow)
	start := min(m.offset[m.active], max(0, len(rows)-visible))
	if cur < start {
		start = cur
	}
	if cur >= start+visible {
		start = cur - visible + 1
	}
	end := min(len(rows), start+visible)

	var b strings.Builder
	for i := start; i < end; i++ {
		r := rows[i]
		dot := severityStyle(severityOf(r.sub)).Render("●")
		title := truncate(r.title, w-2)
		sub := truncate(r.sub, w-4)
		if i == cur {
			b.WriteString(sSelected.Width(w).Render("▌" + dot + " " + title))
		} else {
			b.WriteString(" " + dot + " " + sTitle.Render(title))
		}
		b.WriteString("\n")
		b.WriteString(sDim.Render("    " + sub))
		if i < end-1 {
			b.WriteString("\n")
		}
	}
	return b.String()
}

// severityOf sniffs a severity word out of the row annotation for the dot color.
func severityOf(sub string) string {
	for _, sev := range []string{"critical", "high", "severe", "moderate", "medium"} {
		if strings.Contains(sub, sev) {
			return sev
		}
	}
	return ""
}

func (m Model) viewDetail(w, h int) string {
	sel := m.selected()
	if sel == nil {
		return sDim.Render("nothing selected")
	}
	var b strings.Builder
	b.WriteString(sAccent.Render(relPath(m.root, sel.path)))
	if sel.line > 0 {
		b.WriteString(sDim.Render(fmt.Sprintf(":%d", sel.line)))
	}
	b.WriteString("\n")
	b.WriteString(sDim.Render(truncate(sel.sub, w)))
	b.WriteString("\n\n")
	b.WriteString(m.preview(sel, w, h-3))
	return b.String()
}

func (m Model) previewFooter() string {
	sel := m.selected()
	if sel == nil || sel.path == "" {
		return ""
	}
	return filepath.Base(sel.path)
}

func (m Model) preview(sel *row, w, h int) string {
	if sel.path == "" {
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
	ctx := min(previewContext, max(1, h/2))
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
	keys := sKeyBar.Render(" 1-3 tabs · j/k move · enter open · / filter · r refresh · ? help · q quit")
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

  1 / 2 / 3      jump to Dead Code / Dupes / Health
  tab, h/l       cycle tabs
  j/k, ↑/↓       move    ctrl+d/u  half page    g/G  top/bottom
  enter          open finding in $EDITOR at line
  /              filter findings    esc  clear filter
  r              re-run fallow
  ?              toggle this help
  q              quit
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
