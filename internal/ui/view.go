package ui

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/charmbracelet/lipgloss"
)

const previewContext = 9 // lines above/below the finding

func (m Model) View() string {
	if m.width == 0 {
		return "loading…"
	}
	return lipgloss.JoinVertical(lipgloss.Left,
		m.viewBody(),
		m.viewFooter(),
	)
}

// groupChips renders the group selector line inside the expanded panel,
// windowed so the active chip is always visible.
func (m Model) groupChips(avail int) string {
	gs := m.groups[m.active]
	if len(gs) == 0 {
		return sDim.Render(" no groups")
	}
	cur := min(m.gcursor[m.active], len(gs)-1)
	avail -= lipgloss.Width("  h/l")

	chips := make([]string, len(gs))
	for i, g := range gs {
		count := fmt.Sprintf("%d", len(g.children))
		if i == cur {
			chips[i] = sTabActive.Render(g.title + " " + count)
		} else {
			chips[i] = sTab.Render(g.title+" ") + groupSeverityStyle(g).Render(count) + " "
		}
	}
	start := 0
	widthFrom := func(s int) int {
		w := 0
		for i := s; i <= cur; i++ {
			w += lipgloss.Width(chips[i])
		}
		return w
	}
	for start < cur && widthFrom(start) > avail {
		start++
	}
	var b strings.Builder
	if start > 0 {
		b.WriteString(sDim.Render("… "))
	}
	for i := start; i < len(chips); i++ {
		if lipgloss.Width(b.String())+lipgloss.Width(chips[i]) > avail {
			b.WriteString(sDim.Render("…"))
			break
		}
		b.WriteString(chips[i])
	}
	b.WriteString("  " + sDim.Render("h/l"))
	return b.String()
}

func (m Model) healthBadge() string {
	if m.report == nil || m.report.Score == nil {
		return ""
	}
	s := m.report.Score
	style := sGood
	if s.Score < 80 {
		style = sWarn
	}
	if s.Score < 60 {
		style = sBad
	}
	return style.Render(fmt.Sprintf("● %d %s", s.Score, s.Grade))
}

// collapsedBar is a one-line stand-in for an unfocused area panel:
// ─ 2 Dupes ──────────────── 247 ─
func (m Model) collapsedBar(i tab, w int) string {
	total := 0
	for _, g := range m.groups[i] {
		total += len(g.children)
	}
	label := fmt.Sprintf("%d %s", i+1, tabNames[i])
	right := fmt.Sprintf("%d", total)
	if i == tabHealth {
		if badge := m.healthBadge(); badge != "" {
			right = badge
		}
	}
	fill := w - lipgloss.Width(label) - lipgloss.Width(right) - 6
	if fill < 1 {
		fill = 1
	}
	return sFaint.Render("─ ") + sDim.Render(label) + " " +
		sFaint.Render(strings.Repeat("─", fill)) + " " + right + sFaint.Render(" ─")
}

// viewBody stacks the three area panels lazygit-style: the active area is a
// full panel, the others collapse to one-line bars. Detail sits right.
func (m Model) viewBody() string {
	if m.showHelp {
		return m.viewHelp()
	}
	bodyH := m.height - 1 // footer
	expandedH := bodyH - (int(tabCount) - 1)

	// size the findings column to its content: widest row wins, clamped to
	// 30%..50% of the terminal. Detail takes the rest.
	need := 0
	for _, r := range m.visibleRows() {
		w := 5 + lipgloss.Width(r.title) + 2 + lipgloss.Width(r.note) + 3
		need = max(need, w)
	}
	listW := max(m.width*30/100, min(need, m.width*50/100))
	detailW := m.width - listW

	rows := m.visibleRows()
	pos := ""
	if len(rows) > 0 {
		pos = fmt.Sprintf("%d/%d", min(m.cursor[m.active], len(rows)-1)+1, len(rows))
	}
	title := fmt.Sprintf("%d %s", m.active+1, tabNames[m.active])
	if m.drillTitle != "" {
		title += " ▸ " + m.drillTitle
	}
	if m.query != "" {
		title += fmt.Sprintf(" /%s", m.query)
	}
	hint := ""
	if m.active == tabHealth {
		if badge := m.healthBadge(); badge != "" {
			hint = badge
		}
	}

	content := m.groupChips(listW-2) + "\n" + m.viewList(listW-2, expandedH-3)
	expanded := panel(title, hint, pos, content, listW, expandedH, true)

	var stack []string
	for i := tab(0); i < tabCount; i++ {
		if i == m.active {
			stack = append(stack, expanded)
		} else {
			stack = append(stack, m.collapsedBar(i, listW))
		}
	}
	left := lipgloss.JoinVertical(lipgloss.Left, stack...)
	detail := panel("Detail", "", m.previewFooter(), m.viewDetail(detailW-2, bodyH-2), detailW, bodyH, false)
	return lipgloss.JoinHorizontal(lipgloss.Top, left, detail)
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

	// one column width for the whole list — notes align as a real column
	noteW := 0
	for _, r := range rows {
		noteW = max(noteW, lipgloss.Width(r.note))
	}
	noteW = min(noteW, w/2)

	// color numeric notes by magnitude tier within this list
	maxScore := 0.0
	for _, r := range rows {
		if v, err := strconv.ParseFloat(r.note, 64); err == nil {
			if v > maxScore {
				maxScore = v
			}
		}
	}

	var b strings.Builder
	for i := start; i < end; i++ {
		b.WriteString(m.renderRow(rows[i], i == cur, w, noteW, maxScore))
		if i < end-1 {
			b.WriteString("\n")
		}
	}
	return b.String()
}

func (m Model) renderRow(r row, selected bool, w, noteW int, maxScore float64) string {
	note := truncate(r.note, noteW)
	note = strings.Repeat(" ", noteW-lipgloss.Width(note)) + note // right-align in column
	avail := w - 5 - noteW - 2
	title := truncate(r.title, max(1, avail))
	gap := w - 5 - lipgloss.Width(title) - noteW
	if gap < 1 {
		gap = 1
	}
	// a dot is a signal — rows without warn/bad severity get none
	dot := " "
	if severityRank(r.severity) > 0 {
		dot = severityStyle(r.severity).Render("●")
	}
	if selected {
		if dot != " " {
			dot = severityStyle(r.severity).Background(cSel).Render("●")
		} else {
			dot = sSelected.Render(" ")
		}
		return sSelected.Render("   ") + dot +
			sSelected.Width(w-4).Render(" "+title+strings.Repeat(" ", gap)+note)
	}
	return "   " + dot + " " + sTitle.Render(title) +
		strings.Repeat(" ", gap) + noteStyle(r.note, maxScore).Render(note)
}

// groupSeverityStyle rolls up the worst severity in the group: any bad-tier
// child → bad, any warn-tier → warn, none → healthy green.
func groupSeverityStyle(g group) lipgloss.Style {
	worst := severityRank(g.severity)
	for _, r := range g.children {
		if rank := severityRank(r.severity); rank > worst {
			worst = rank
		}
	}
	switch worst {
	case 2:
		return sBad
	case 1:
		return sWarn
	default:
		// dim, not green: a group of findings is never "healthy"
		return sDim
	}
}

// noteStyle colors numeric annotations by tier within the visible list.
func noteStyle(note string, maxScore float64) lipgloss.Style {
	v, err := strconv.ParseFloat(note, 64)
	if err != nil || maxScore == 0 {
		return sDim
	}
	switch {
	case v >= maxScore*2/3:
		return sBad
	case v >= maxScore/3:
		return sWarn
	default:
		return sDim
	}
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
	b.WriteString("\n\n")
	tbl := m.viewStats(sel, w)
	b.WriteString(tbl)
	b.WriteString("\n\n")
	used := 3 + strings.Count(tbl, "\n") + 1
	b.WriteString(m.preview(sel, w, h-used))
	return b.String()
}

// viewStats renders the finding's metadata as an aligned, colorized key/value
// table on a raised surface.
func (m Model) viewStats(sel *row, w int) string {
	if len(sel.stats) == 0 {
		return ""
	}
	var lines []string
	maxW := 0
	for _, p := range sel.stats {
		val := truncate(p.v, w-16)
		line := sTableKey.Render(p.k) + statValueStyle(p.k, val).Render(val)
		maxW = max(maxW, lipgloss.Width(line))
		lines = append(lines, line)
	}
	// fixed width so the surface bg forms a clean rectangle, not a ragged edge
	return sTableBox.Width(min(w, maxW+2)).Render(strings.Join(lines, "\n"))
}

// statValueStyle colors stat values by what they mean. Thresholds follow
// fallow defaults (cyclomatic 20, cognitive 15).
func statValueStyle(key, val string) lipgloss.Style {
	surface := func(s lipgloss.Style) lipgloss.Style { return s.Background(cSurface) }
	switch key {
	case "File", "Clone":
		return surface(sAccent)
	case "Severity", "Exceeded", "Priority", "Effort":
		return surface(severityStyle(strings.ToLower(val)).Bold(true))
	case "Trend":
		if strings.EqualFold(val, "accelerating") {
			return surface(sWarn)
		}
		return surface(sTableVal)
	case "Cyclomatic":
		return surface(tierStyle(val, 20, 40))
	case "Cognitive":
		return surface(tierStyle(val, 15, 30))
	case "Score":
		return surface(tierStyle(val, 10, 30))
	case "Lines", "Tokens", "Instances", "Commits":
		return surface(sTableVal)
	default:
		return surface(sTableVal)
	}
}

// tierStyle colors a numeric string: neutral below warn, warn, bad above.
// No green — "under threshold" is not an achievement.
func tierStyle(val string, warn, bad float64) lipgloss.Style {
	v, err := strconv.ParseFloat(val, 64)
	if err != nil {
		return sTableVal
	}
	switch {
	case v >= bad:
		return sBad.Bold(true)
	case v >= warn:
		return sWarn
	default:
		return sTableVal
	}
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

	hit := max(sel.line, 1)
	center := hit + m.previewOff
	if center < 1 {
		center = 1
	}
	if center > len(plain) {
		center = len(plain)
	}
	ctx := min(previewContext, max(1, (h-1)/2))
	start := max(1, center-ctx)
	end := min(len(plain), center+ctx)

	var b strings.Builder
	for n := start; n <= end; n++ {
		text := styled[n-1]
		if lipgloss.Width(text) > w-7 {
			text = truncate(plain[n-1], w-7) // drop ANSI rather than slice mid-escape
		}
		if n == hit {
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
		return sAccent.Render(" /") + sTitle.Render(m.query) + sDim.Render("▌  ") +
			renderHints(m.hints(), m.width/2)
	}
	status := m.status
	keys := " " + renderHints(m.hints(), m.width-lipgloss.Width(status)-3)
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
  h / l, ←/→      previous / next group (J/K also work)
  j/k, ↑/↓        move findings    ctrl+d/u  half page    g/G  top/bottom
  enter           open finding in $EDITOR at line
  L / H           enter / leave a clone's locations (enter and esc work too)
  [ / ]           scroll the code preview
  y               copy path:line to clipboard
  /               filter findings in the active group    esc  clear
  r               re-run fallow
  ?               toggle this help
  q               quit
`
	return panel("Help", "", "", sTitle.Render(help), m.width, m.height-1, true)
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
