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

// row is one selectable line in the list pane.
type row struct {
	title string // left part, styled by caller
	sub   string // dimmed annotation
	path  string
	line  int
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

	report  *fallow.Report
	rows    [tabCount][]row
	cursor  [tabCount]int
	offset  [tabCount]int
	active  tab
	loading bool
	status  string
	showHelp bool

	filtering bool
	query     string

	width, height int
}

func New(root, cmd string, extraArgs []string, report *fallow.Report) Model {
	m := Model{root: root, cmd: cmd, extraArgs: extraArgs, report: report}
	m.rebuildRows()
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
		m.rebuildRows()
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
		case "tab", "l":
			m.active = (m.active + 1) % tabCount
		case "shift+tab", "h":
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
			return m, m.openEditor()
		}
	}
	return m, nil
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
	// keep cursor inside the window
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
	return max(1, m.height-6) // header + tabs + status + borders
}

func (m Model) visibleRows() []row {
	rows := m.rows[m.active]
	if m.query == "" {
		return rows
	}
	q := strings.ToLower(m.query)
	var out []row
	for _, r := range rows {
		if strings.Contains(strings.ToLower(r.title+" "+r.sub+" "+r.path), q) {
			out = append(out, r)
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
	default: // terminal editors: vim, nvim, hx, nano…
		c := exec.Command(editor, fmt.Sprintf("+%d", max(sel.line, 1)), sel.path)
		return tea.ExecProcess(c, func(err error) tea.Msg { return editorDoneMsg{err: err} })
	}
}

func execAsync(name string, args ...string) tea.Cmd {
	return func() tea.Msg {
		return editorDoneMsg{err: exec.Command(name, args...).Start()}
	}
}

// rebuildRows flattens the report into display rows per tab.
func (m *Model) rebuildRows() {
	for i := range m.rows {
		m.rows[i] = nil
	}
	if m.report == nil {
		return
	}
	for _, f := range m.report.DeadCode {
		title := f.Name
		if title == "" {
			title = filepath.Base(f.Path)
		}
		sub := f.Kind
		if f.Detail != "" {
			sub += "  " + f.Detail
		}
		m.rows[tabDead] = append(m.rows[tabDead], row{
			title: title, sub: sub, path: m.abs(f.Path), line: f.Line,
		})
	}
	for _, c := range m.report.Clones {
		name := c.SuggestedName
		if name == "" {
			name = c.Fingerprint
		}
		var path string
		var line int
		if len(c.Instances) > 0 {
			path, line, _ = c.Instances[0].Norm()
		}
		sub := fmt.Sprintf("×%d  %d lines  %s", len(c.Instances), c.NumLines(), relPath(m.root, path))
		if c.Severity != "" {
			sub = c.Severity + "  " + sub
		}
		m.rows[tabDupes] = append(m.rows[tabDupes], row{
			title: name, sub: sub, path: m.abs(path), line: line,
		})
	}
	for _, c := range m.report.Complex {
		m.rows[tabHealth] = append(m.rows[tabHealth], row{
			title: c.Name,
			sub: fmt.Sprintf("complexity  cyc %d  cog %d  %d lines  [%s]",
				c.Cyclomatic, c.Cognitive, c.LineCount, c.Exceeded),
			path: m.abs(c.Path), line: c.Line,
		})
	}
	for _, h := range m.report.Hotspots {
		m.rows[tabHealth] = append(m.rows[tabHealth], row{
			title: relPath(m.root, h.Path),
			sub:   fmt.Sprintf("hotspot  score %.0f  %d commits  %s", h.Score, h.Commits, h.Trend),
			path:  m.abs(h.Path), line: 1,
		})
	}
	for _, t := range m.report.Targets {
		m.rows[tabHealth] = append(m.rows[tabHealth], row{
			title: t.Recommendation,
			sub:   fmt.Sprintf("target  %s  priority %s  effort %s", t.Category, t.PriorityLabel(), t.Effort),
			path:  m.abs(t.Path), line: 1,
		})
	}
	for i := range m.cursor {
		m.cursor[i] = 0
		m.offset[i] = 0
	}
}

// abs resolves fallow's (sometimes relative) paths against the project root.
func (m Model) abs(p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(m.root, p)
}

func relPath(root, p string) string {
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
