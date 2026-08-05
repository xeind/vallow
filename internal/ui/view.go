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
	header := m.viewTabs()
	body := m.viewBody()
	footer := m.viewFooter()
	return lipgloss.JoinVertical(lipgloss.Left, header, body, footer)
}

func (m Model) viewTabs() string {
	var tabs []string
	for i := tab(0); i < tabCount; i++ {
		label := fmt.Sprintf("%s %s", tabNames[i], sFaint.Render(fmt.Sprintf("%d", len(m.rows[i]))))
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
		right = style.Render(fmt.Sprintf("health %d %s", s.Score, s.Grade))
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
	bodyH := m.height - 4 // tabs + footer + borders share the rest
	listW := m.width * 2 / 5
	detailW := m.width - listW - 4

	list := m.viewList(listW-2, bodyH-2)
	detail := m.viewDetail(detailW, bodyH-2)

	return lipgloss.JoinHorizontal(lipgloss.Top,
		sPaneBorderFocus.Width(listW).Height(bodyH-2).Render(list),
		sPaneBorder.Width(detailW+2).Height(bodyH-2).Render(detail),
	)
}

func (m Model) viewList(w, h int) string {
	rows := m.visibleRows()
	if len(rows) == 0 {
		if m.loading {
			return sDim.Render("running fallow…")
		}
		return sDim.Render("no findings ✓")
	}
	cur := min(m.cursor[m.active], len(rows)-1)
	start := min(m.offset[m.active], max(0, len(rows)-h))
	end := min(len(rows), start+h)

	var b strings.Builder
	for i := start; i < end; i++ {
		r := rows[i]
		title := truncate(r.title, w)
		sub := truncate("  "+r.sub, w)
		if i == cur {
			b.WriteString(sSelected.Width(w).Render(title))
		} else {
			b.WriteString(sTitle.Render(title))
		}
		b.WriteString("\n")
		b.WriteString(sDim.Render(sub))
		if i < end-1 {
			b.WriteString("\n")
		}
		// two lines per row: shrink window accordingly
		if (i-start+1)*2 >= h-1 {
			break
		}
	}
	return b.String()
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
	b.WriteString(m.preview(sel, w, h-4))
	return b.String()
}

func (m Model) preview(sel *row, w, h int) string {
	if sel.path == "" {
		return ""
	}
	data, err := os.ReadFile(sel.path)
	if err != nil {
		return sFaint.Render("cannot read " + filepath.Base(sel.path))
	}
	lines := strings.Split(string(data), "\n")
	center := max(sel.line, 1)
	ctx := min(previewContext, max(1, h/2))
	start := max(1, center-ctx)
	end := min(len(lines), center+ctx)

	var b strings.Builder
	for n := start; n <= end; n++ {
		num := fmt.Sprintf("%4d ", n)
		text := truncate(strings.ReplaceAll(lines[n-1], "\t", "    "), w-6)
		if n == center {
			b.WriteString(sHitLine.Render("▌" + num + text))
		} else {
			b.WriteString(sFaint.Render(" " + num))
			b.WriteString(lipgloss.NewStyle().Foreground(cText).Render(text))
		}
		if n < end {
			b.WriteString("\n")
		}
	}
	return b.String()
}

func (m Model) viewFooter() string {
	if m.filtering {
		return sAccent.Render("/") + sTitle.Render(m.query) + sDim.Render("▌  (enter keep · esc clear)")
	}
	status := m.status
	if m.query != "" {
		status = fmt.Sprintf("filter: %q  ", m.query) + status
	}
	keys := sKeyBar.Render("q quit · tab switch · j/k move · enter open · / filter · r refresh · ? help")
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
	return lipgloss.NewStyle().Padding(1, 2).Render(sTitle.Render(help))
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
