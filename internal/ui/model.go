package ui

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	tea "github.com/charmbracelet/bubbletea"

	"github.com/xeind/vallow/internal/fallow"
)

type tab int

const (
	tabDead tab = iota
	tabDupes
	tabHealth
	tabCount
)

var tabNames = [tabCount]string{"Dead Code", "Dupes", "Health"}

type kv struct{ k, v string }

// row is one selectable line: either a collapsible group header or a leaf.
type row struct {
	title    string
	note     string // dim annotation shown right of the title
	path     string
	line     int
	severity string
	stats    []kv // detail-pane table
	header   bool
	groupID  string // headers: own id; leaves: parent id
}

// group is a collapsible bucket of findings.
type group struct {
	id       string
	title    string
	severity string
	children []row
}

type refreshedMsg struct {
	report *fallow.Report
	err    error
}

type editorDoneMsg struct{ err error }

type Model struct {
	root      string
	cmd       string
	extraArgs []string

	report    *fallow.Report
	groups    [tabCount][]group
	collapsed map[string]bool
	cursor    [tabCount]int
	offset    [tabCount]int
	active    tab
	loading   bool
	status    string
	showHelp  bool

	filtering bool
	query     string

	width, height int
}

func New(root, cmd string, extraArgs []string, report *fallow.Report) Model {
	m := Model{
		root: root, cmd: cmd, extraArgs: extraArgs,
		report: report, collapsed: map[string]bool{},
	}
	m.rebuildGroups()
	return m
}

func (m Model) Init() tea.Cmd { return nil }

func (m *Model) refresh() tea.Cmd {
	m.loading = true
	m.status = "running fallow…"
	root, cmd, extra := m.root, m.cmd, m.extraArgs
	return func() tea.Msg {
		rep, err := fallow.Run(cmd, root, extra)
		return refreshedMsg{report: rep, err: err}
	}
}

func (m Model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
		return m, nil

	case refreshedMsg:
		m.loading = false
		if msg.err != nil {
			m.status = msg.err.Error()
			return m, nil
		}
		m.report = msg.report
		m.status = fmt.Sprintf("refreshed in %dms", msg.report.ElapsedMs)
		m.rebuildGroups()
		return m, nil

	case editorDoneMsg:
		if msg.err != nil {
			m.status = "editor: " + msg.err.Error()
		}
		return m, nil

	case tea.KeyMsg:
		if m.filtering {
			return m.updateFilter(msg)
		}
		switch msg.String() {
		case "q", "ctrl+c":
			return m, tea.Quit
		case "?":
			m.showHelp = !m.showHelp
		case "tab":
			m.active = (m.active + 1) % tabCount
		case "shift+tab":
			m.active = (m.active + tabCount - 1) % tabCount
		case "1":
			m.active = tabDead
		case "2":
			m.active = tabDupes
		case "3":
			m.active = tabHealth
		case "j", "down":
			m.move(1)
		case "k", "up":
			m.move(-1)
		case "ctrl+d":
			m.move(m.pageSize() / 2)
		case "ctrl+u":
			m.move(-m.pageSize() / 2)
		case "g":
			m.cursor[m.active] = 0
			m.offset[m.active] = 0
		case "G":
			m.move(len(m.visibleRows()))
		case "h", "left":
			m.collapse()
		case "l", "right":
			m.expand()
		case " ":
			m.toggle()
		case "/":
			m.filtering = true
			m.query = ""
		case "esc":
			m.query = ""
			m.clampCursor()
		case "r":
			if !m.loading {
				return m, m.refresh()
			}
		case "enter":
			if sel := m.selected(); sel != nil && sel.header {
				m.toggle()
				return m, nil
			}
			return m, m.openEditor()
		}
	}
	return m, nil
}

// collapse folds the current group (from a leaf it first jumps to the header).
func (m *Model) collapse() {
	sel := m.selected()
	if sel == nil {
		return
	}
	if !sel.header {
		rows := m.visibleRows()
		for i := m.cursor[m.active]; i >= 0; i-- {
			if rows[i].header && rows[i].groupID == sel.groupID {
				m.cursor[m.active] = i
				break
			}
		}
	}
	m.collapsed[m.key(m.selected().groupID)] = true
	m.clampCursor()
}

func (m *Model) expand() {
	if sel := m.selected(); sel != nil && sel.header {
		delete(m.collapsed, m.key(sel.groupID))
	}
}

func (m *Model) toggle() {
	sel := m.selected()
	if sel == nil || !sel.header {
		return
	}
	k := m.key(sel.groupID)
	if m.collapsed[k] {
		delete(m.collapsed, k)
	} else {
		m.collapsed[k] = true
	}
	m.clampCursor()
}

func (m Model) key(groupID string) string {
	return fmt.Sprintf("%d/%s", m.active, groupID)
}

func (m Model) updateFilter(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	switch msg.String() {
	case "enter":
		m.filtering = false
	case "esc":
		m.filtering = false
		m.query = ""
	case "backspace":
		if len(m.query) > 0 {
			m.query = m.query[:len(m.query)-1]
		}
	default:
		if msg.Type == tea.KeyRunes {
			m.query += string(msg.Runes)
		}
	}
	m.clampCursor()
	return m, nil
}

func (m *Model) move(delta int) {
	rows := m.visibleRows()
	if len(rows) == 0 {
		return
	}
	c := m.cursor[m.active] + delta
	if c < 0 {
		c = 0
	}
	if c > len(rows)-1 {
		c = len(rows) - 1
	}
	m.cursor[m.active] = c
	page := m.pageSize()
	if c < m.offset[m.active] {
		m.offset[m.active] = c
	}
	if c >= m.offset[m.active]+page {
		m.offset[m.active] = c - page + 1
	}
}

func (m *Model) clampCursor() {
	rows := m.visibleRows()
	if m.cursor[m.active] >= len(rows) {
		m.cursor[m.active] = max(0, len(rows)-1)
	}
	m.offset[m.active] = min(m.offset[m.active], m.cursor[m.active])
}

func (m Model) pageSize() int {
	return max(1, m.height-4)
}

// visibleRows flattens groups honoring collapse state and filter.
func (m Model) visibleRows() []row {
	var out []row
	q := strings.ToLower(m.query)
	for _, g := range m.groups[m.active] {
		var kids []row
		for _, r := range g.children {
			if q == "" || strings.Contains(strings.ToLower(r.title+" "+r.note+" "+r.path), q) {
				kids = append(kids, r)
			}
		}
		if len(kids) == 0 && q != "" {
			continue
		}
		hdr := row{
			title: g.title, severity: g.severity,
			note:   fmt.Sprintf("%d", len(kids)),
			header: true, groupID: g.id,
		}
		out = append(out, hdr)
		if !m.collapsed[m.key(g.id)] {
			out = append(out, kids...)
		}
	}
	return out
}

func (m Model) selected() *row {
	rows := m.visibleRows()
	if len(rows) == 0 {
		return nil
	}
	i := min(m.cursor[m.active], len(rows)-1)
	return &rows[i]
}

func (m *Model) openEditor() tea.Cmd {
	sel := m.selected()
	if sel == nil || sel.path == "" {
		return nil
	}
	editor := os.Getenv("EDITOR")
	if editor == "" {
		editor = "vi"
	}
	base := filepath.Base(editor)
	switch {
	case strings.Contains(base, "zed"):
		return execAsync(editor, fmt.Sprintf("%s:%d", sel.path, sel.line))
	case strings.Contains(base, "code") || strings.Contains(base, "cursor"):
		return execAsync(editor, "-g", fmt.Sprintf("%s:%d", sel.path, sel.line))
	default:
		c := exec.Command(editor, fmt.Sprintf("+%d", max(sel.line, 1)), sel.path)
		return tea.ExecProcess(c, func(err error) tea.Msg { return editorDoneMsg{err: err} })
	}
}

func execAsync(name string, args ...string) tea.Cmd {
	return func() tea.Msg {
		return editorDoneMsg{err: exec.Command(name, args...).Start()}
	}
}

// rebuildGroups shapes the report into collapsible groups per tab.
func (m *Model) rebuildGroups() {
	for i := range m.groups {
		m.groups[i] = nil
	}
	if m.report == nil {
		return
	}

	// Dead Code: one group per finding kind, in first-seen order.
	byKind := map[string]int{}
	for _, f := range m.report.DeadCode {
		kind := f.Kind
		if kind == "" {
			kind = "other"
		}
		idx, ok := byKind[kind]
		if !ok {
			idx = len(m.groups[tabDead])
			byKind[kind] = idx
			m.groups[tabDead] = append(m.groups[tabDead], group{id: kind, title: kind})
		}
		title := f.Name
		if title == "" {
			title = filepath.Base(f.Path)
		}
		leaf := row{
			title: title, note: relPath(m.root, f.Path),
			path: m.abs(f.Path), line: f.Line, groupID: kind,
			stats: statsFor([]kv{
				{"Kind", f.Kind},
				{"File", relPath(m.root, f.Path)},
				{"Line", itoa(f.Line)},
				{"Detail", f.Detail},
				{"Fixes", actionSummary(f.Actions)},
			}),
		}
		m.groups[tabDead][idx].children = append(m.groups[tabDead][idx].children, leaf)
	}

	// Dupes: each clone group is a collapsible header; instances are leaves.
	for _, c := range m.report.Clones {
		name := c.SuggestedName
		if name == "" {
			name = c.Fingerprint
		}
		g := group{
			id:       c.Fingerprint,
			title:    fmt.Sprintf("%s · %d lines", name, c.NumLines()),
			severity: c.Severity,
		}
		for _, inst := range c.Instances {
			p, line, lineEnd := inst.Norm()
			g.children = append(g.children, row{
				title: relPath(m.root, p),
				note:  fmt.Sprintf("%d–%d", line, lineEnd),
				path:  m.abs(p), line: line, severity: c.Severity, groupID: c.Fingerprint,
				stats: statsFor([]kv{
					{"Clone", name},
					{"Severity", c.Severity},
					{"Instances", itoa(len(c.Instances))},
					{"Lines", itoa(c.NumLines())},
					{"Tokens", itoa(max(c.TokenCount, c.Tokens))},
					{"Range", fmt.Sprintf("%d–%d", line, lineEnd)},
				}),
			})
		}
		m.groups[tabDupes] = append(m.groups[tabDupes], g)
	}

	// Health: fixed groups.
	var comp, hot, tgt group
	comp = group{id: "complexity", title: "Complex Functions"}
	for _, c := range m.report.Complex {
		comp.children = append(comp.children, row{
			title: c.Name, note: relPath(m.root, c.Path),
			path: m.abs(c.Path), line: c.Line, severity: c.Exceeded, groupID: comp.id,
			stats: statsFor([]kv{
				{"File", relPath(m.root, c.Path)},
				{"Cyclomatic", itoa(c.Cyclomatic)},
				{"Cognitive", itoa(c.Cognitive)},
				{"Lines", itoa(c.LineCount)},
				{"Exceeded", c.Exceeded},
			}),
		})
	}
	hot = group{id: "hotspots", title: "Hotspots"}
	for _, h := range m.report.Hotspots {
		hot.children = append(hot.children, row{
			title: relPath(m.root, h.Path),
			note:  fmt.Sprintf("score %.0f", h.Score),
			path:  m.abs(h.Path), line: 1, groupID: hot.id,
			stats: statsFor([]kv{
				{"Score", fmt.Sprintf("%.1f", h.Score)},
				{"Commits", itoa(h.Commits)},
				{"Density", fmt.Sprintf("%.2f", h.ComplexityDensity)},
				{"Fan-in", itoa(h.FanIn)},
				{"Trend", h.Trend},
			}),
		})
	}
	tgt = group{id: "targets", title: "Refactor Targets"}
	for _, t := range m.report.Targets {
		tgt.children = append(tgt.children, row{
			title: t.Recommendation, note: relPath(m.root, t.Path),
			path: m.abs(t.Path), line: 1, groupID: tgt.id,
			stats: statsFor([]kv{
				{"File", relPath(m.root, t.Path)},
				{"Category", t.Category},
				{"Priority", t.PriorityLabel()},
				{"Effort", t.Effort},
			}),
		})
	}
	for _, g := range []group{comp, hot, tgt} {
		if len(g.children) > 0 {
			m.groups[tabHealth] = append(m.groups[tabHealth], g)
		}
	}

	for i := range m.cursor {
		m.cursor[i] = 0
		m.offset[i] = 0
	}
}

// statsFor drops empty values so the table stays tight.
func statsFor(pairs []kv) []kv {
	var out []kv
	for _, p := range pairs {
		if p.v != "" && p.v != "0" {
			out = append(out, p)
		}
	}
	return out
}

func actionSummary(actions []fallow.Action) string {
	var parts []string
	for _, a := range actions {
		s := a.Type
		if a.AutoFixable {
			s += " (auto)"
		}
		parts = append(parts, s)
	}
	return strings.Join(parts, ", ")
}

func itoa(n int) string {
	if n == 0 {
		return ""
	}
	return fmt.Sprintf("%d", n)
}

// abs resolves fallow's (sometimes relative) paths against the project root.
func (m Model) abs(p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(m.root, p)
}

func relPath(root, p string) string {
	if p == "" {
		return ""
	}
	if r, err := filepath.Rel(root, p); err == nil && !strings.HasPrefix(r, "..") {
		return r
	}
	return p
}

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
