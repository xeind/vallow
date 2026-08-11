package ui

import (
	"fmt"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/charmbracelet/lipgloss"
)

const previewContext = 9 // lines above/below the finding

func (m Model) View() string {
	if m.width == 0 {
		return "" // no size yet — first WindowSizeMsg is instants away
	}
	return lipgloss.JoinVertical(lipgloss.Left,
		m.viewBody(),
		m.viewFooter(),
	)
}

// groupChipsFor renders a panel's group selector line, windowed so the
// active chip is always visible. Rendered in every panel — content must not
// shift when focus moves.
func (m Model) groupChipsFor(t tab, avail int, focused bool) string {
	gs := m.groups[t]
	if len(gs) == 0 {
		return "" // the list below says "✓ no findings" — one voice is enough
	}
	cur := min(m.gcursor[t], len(gs)-1)
	if focused {
		avail -= lipgloss.Width("  h/l")
	}

	activeStyle := sTabActive
	activeBg := cSel
	if !focused {
		activeStyle = sSelectedHdr.Padding(0, 1)
		activeBg = cSurface
	}
	chips := make([]string, len(gs))
	for i, g := range gs {
		n := 0
		for _, r := range g.children {
			if r.depth == 0 { // a clone counts once, not per location
				n++
			}
		}
		count := fmt.Sprintf("%d", n)
		if i == cur {
			// keep the severity signal on the count even when selected
			ns := activeStyle.UnsetPadding()
			cntStyle := ns
			if r := groupWorstRank(g); r > 0 {
				cntStyle = severityRankStyle(r).Background(activeBg).Bold(true)
			}
			chips[i] = ns.Render(" "+g.title+" ") + cntStyle.Render(count) + ns.Render(" ")
		} else {
			chips[i] = sTab.Render(g.title+" ") + groupSeverityStyle(g).Render(count) + " "
		}
	}
	// a lone over-wide active chip must still show — truncated, not hidden
	if lipgloss.Width(chips[cur]) > avail {
		return activeStyle.Render(truncate(gs[cur].title, max(3, avail-2)))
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
	if focused {
		b.WriteString("  " + sDim.Render("h/l"))
	}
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

// viewBody lays out the app like lazygit: three area panels stacked on the
// left, all showing content, the focused one enlarged; Detail is the big
// main panel on the right.
func (m Model) viewBody() string {
	if m.showHelp {
		return m.viewHelp()
	}
	bodyH := m.height - 1 // footer
	if m.width < 40 || bodyH < 12 {
		return lipgloss.Place(m.width, max(1, bodyH), lipgloss.Center, lipgloss.Center,
			sDim.Render("terminal too small — need at least 40×13"))
	}

	// even split: area panels left, Detail right
	listW := m.width / 2
	detailW := m.width - listW

	// equal thirds, independent of focus — panels never resize on switch,
	// they just scroll. Remainder rows go to the first panels.
	h := bodyH / int(tabCount)
	rem := bodyH % int(tabCount)

	var stack []string
	for i := tab(0); i < tabCount; i++ {
		hi := h
		if int(i) < rem {
			hi++
		}
		stack = append(stack, m.areaPanel(i, listW, hi))
	}
	left := lipgloss.JoinVertical(lipgloss.Left, stack...)
	detail := panel(sDim.Render("Detail"), "", m.previewFooter(),
		m.viewDetail(detailW-2, bodyH-2), detailW, bodyH, sFaint)
	return lipgloss.JoinHorizontal(lipgloss.Top, left, detail)
}

// areaPanel renders one stacked side panel. The focused one carries the
// group chips and the cursor; unfocused ones still show their content.
func (m Model) areaPanel(i tab, w, h int) string {
	focused := i == m.active
	total := 0
	for _, g := range m.groups[i] {
		for _, r := range g.children {
			if r.depth == 0 { // a clone counts once, not per location
				total++
			}
		}
	}

	// area identity color on the title; bold when focused
	areaStyle := lipgloss.NewStyle().Foreground(cAreas[i]).Bold(focused)
	title := areaStyle.Render(fmt.Sprintf("%d─%s", i+1, tabNames[i]))
	if focused && m.query != "" {
		title += sDim.Render(fmt.Sprintf(" /%s", m.query))
	}
	// count always shows; Health's score badge is additional, not a replacement
	hint := fmt.Sprintf("%d", total)
	if i == tabHealth {
		if badge := m.healthBadge(); badge != "" {
			hint += " " + badge
		}
	}

	pos := ""
	rows := m.visibleRowsFor(i)
	if focused && len(rows) > 0 {
		pos = fmt.Sprintf("%d of %d", min(m.cursor[i], len(rows)-1)+1, len(rows))
	}

	// chips render in every panel so content never shifts on focus change
	content := m.groupChipsFor(i, w-2, focused) + "\n" + m.viewListFor(i, w-2, h-3)
	border := sFaint
	if focused {
		border = lipgloss.NewStyle().Foreground(cAreas[i])
	}
	return panel(title, hint, pos, content, w, h, border)
}

func (m Model) viewListFor(t tab, w, h int) string {
	rows := m.visibleRowsFor(t)
	focused := t == m.active
	if len(rows) == 0 {
		if m.loading {
			return sDim.Render("running fallow…")
		}
		if focused && m.query != "" {
			return sDim.Render("no matches")
		}
		return sGood.Render("✓ no findings")
	}
	cur := min(m.cursor[t], len(rows)-1)
	start := min(m.offset[t], max(0, len(rows)-h))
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

	// ordinals count findings only — tree children get glyphs, not numbers,
	// so clone numbers stay stable whatever is expanded
	parents := 0
	ordinal := make([]int, len(rows))
	for i, r := range rows {
		if r.depth == 0 {
			parents++
		}
		ordinal[i] = parents
	}
	numW := len(fmt.Sprint(max(parents, 1)))
	var b strings.Builder
	for i := start; i < end; i++ {
		ord := strings.Repeat(" ", numW)
		if rows[i].depth == 0 {
			ord = fmt.Sprintf("%*d", numW, ordinal[i])
		}
		b.WriteString(m.renderRow(rows[i], ord, i == cur, focused, w, noteW, maxScore))
		if i < end-1 {
			b.WriteString("\n")
		}
	}
	return b.String()
}

func (m Model) renderRow(r row, ord string, selected, focused bool, w, noteW int, maxScore float64) string {
	note := truncate(r.note, noteW)
	note = strings.Repeat(" ", max(0, noteW-lipgloss.Width(note))) + note // right-align in column
	// tree marker in the clone's identity color: fold arrow on parents,
	// branch glyph on locations
	marker := ""
	switch {
	case r.depth > 0:
		if r.last {
			marker = "└─ "
		} else {
			marker = "├─ "
		}
	case r.kids > 0:
		if m.expanded[r.fp] {
			marker = "▾ "
		} else {
			marker = "▸ "
		}
	}
	pre := lipgloss.Width(ord) + 4 + lipgloss.Width(marker) // " ord ● marker"
	avail := w - pre - noteW - 2
	title := truncate(r.title, max(1, avail))
	gap := w - pre - lipgloss.Width(title) - noteW
	if gap < 1 {
		gap = 1
	}
	// a dot is a signal — rows without warn/bad severity get none; the
	// parent carries the clone's dot, so locations stay clean
	dot := " "
	if r.depth == 0 && severityRank(r.severity) > 0 {
		dot = severityStyle(r.severity).Render("●")
	}
	if selected {
		// lazygit shows every panel's selection; only the focused one glows
		sel := sSelected
		if !focused {
			sel = sSelectedHdr
		}
		bg := cSel
		if !focused {
			bg = cSurface
		}
		if dot != " " {
			dot = severityStyle(r.severity).Background(bg).Render("●")
		} else {
			dot = sel.Render(" ")
		}
		return sel.Render(" "+ord+" ") + dot + sel.Render(" ") +
			identityStyle(r.ident).Background(bg).Bold(true).Render(marker) +
			sel.Width(w-pre).Render(title+strings.Repeat(" ", gap)+note)
	}
	titleStyle := sTitle
	if r.kids > 0 {
		titleStyle = identityStyle(r.ident) // clone name reads as one unit with its tree
	}
	return " " + sFaint.Render(ord) + " " + dot + " " + identityStyle(r.ident).Render(marker) +
		titleStyle.Render(title) + strings.Repeat(" ", gap) + noteStyle(r.note, maxScore).Render(note)
}

// groupWorstRank rolls up the worst severity rank present in the group.
func groupWorstRank(g group) int {
	worst := severityRank(g.severity)
	for _, r := range g.children {
		if rank := severityRank(r.severity); rank > worst {
			worst = rank
		}
	}
	return worst
}

func severityRankStyle(rank int) lipgloss.Style {
	switch rank {
	case 2:
		return sBad
	case 1:
		return sWarn
	default:
		// dim, not green: a group of findings is never "healthy"
		return sDim
	}
}

func groupSeverityStyle(g group) lipgloss.Style {
	return severityRankStyle(groupWorstRank(g))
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
	name := filepath.Base(sel.path)
	if m.previewOff != 0 {
		return fmt.Sprintf("%s · %+d", name, m.previewOff) // scrolled away from the hit
	}
	return name
}

func (m Model) preview(sel *row, w, h int) string {
	if sel.path == "" || h < 3 {
		return ""
	}
	plain, styled, err := loadFile(sel.path)
	if err != nil {
		return sFaint.Render("cannot read " + filepath.Base(sel.path))
	}

	hit := max(sel.line, 1)
	if hit > len(plain) {
		hit = -1 // file shrank since the report — don't highlight a wrong line
	}
	center := max(sel.line, 1) + m.previewOff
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
	if m.menuOpen {
		// gitu-style transient: the actions for the thing under the cursor
		acts := []hint{}
		if sel := m.selected(); sel != nil {
			if sel.suppress != "" {
				acts = append(acts, hint{"s", "suppress"})
			}
			acts = append(acts, hint{"o", "open"}, hint{"y", "copy"})
		}
		acts = append(acts, hint{"esc", "cancel"})
		return sAccent.Render(" actions ") + renderHints(acts, m.width-10)
	}
	if m.filtering {
		q := truncate(m.query, max(8, m.width/3)) // long queries must not wrap the frame
		return sAccent.Render(" /") + sTitle.Render(q) + sDim.Render("▌  ") +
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

  1 / 2 / 3       focus the Dead Code / Dupes / Health panel
  tab / shift+tab cycle panel focus
  h / l, ←/→      previous / next group (K / J do the same)
  j/k, ↑/↓        move findings    ctrl+d/u  half page    g/G  top/bottom
  enter           open finding in $EDITOR
  space           expand / collapse a clone's locations (Dupes)
  [ / ]           scroll the code preview
  a               action menu for the finding (transient, esc cancels)
  s               suppress: insert fallow-ignore comment, re-run
  y               copy path:line to clipboard
  /               filter the focused panel's findings    esc  clear
  r               re-run fallow
  ?               toggle this help (esc closes)
  q, ctrl+c       quit
`
	return panel(lipgloss.NewStyle().Bold(true).Foreground(cAccent).Render("Help"),
		"", "", sTitle.Render(help), m.width, m.height-1, sAccent)
}

// truncate trims s to DISPLAY width w. Runes are not columns — CJK/emoji
// occupy two cells, and padding math downstream (strings.Repeat) relies on
// the result truly fitting, else it panics on a negative count.
func truncate(s string, w int) string {
	if w <= 0 {
		return ""
	}
	if lipgloss.Width(s) <= w {
		return s
	}
	if w == 1 {
		return "…"
	}
	var b strings.Builder
	used := 0
	for _, r := range s {
		rw := lipgloss.Width(string(r))
		if used+rw > w-1 {
			break
		}
		b.WriteRune(r)
		used += rw
	}
	return b.String() + "…"
}
