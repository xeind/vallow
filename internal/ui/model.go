package ui

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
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

// row is one finding in the Findings pane.
type row struct {
	title    string
	note     string // right-aligned column annotation
	path     string
	line     int
	severity string
	stats    []kv   // detail-pane table
	suppress string // suppression comment to insert above line, "" if none

	// tree fields (Dupes): a clone parent row, its location rows, and each
	// location's enclosing-structure rows
	depth int    // 0 = finding, >0 = tree child
	fp    string // clone fingerprint — folds and pairs parent with children
	kids  int    // child count on a parent; 0 = plain row
	glyph string // prebuilt branch prefix (├─ │ └─) for depth > 0
	ident int    // identity palette index+1; 0 = no identity color
}

// group is one selectable group of findings within an area panel.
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

// editorDoneMsg: verify=true means a terminal editor session ended (the user
// may have fixed something) — worth re-running fallow automatically.
type editorDoneMsg struct {
	err    error
	verify bool
}

type Model struct {
	root      string
	cmd       string
	extraArgs []string

	report   *fallow.Report
	groups   [tabCount][]group
	gcursor  [tabCount]int // selected group per tab
	cursor   [tabCount]int // selected finding within the active group
	offset   [tabCount]int
	active   tab
	loading  bool
	status   string
	showHelp bool

	filtering bool
	query     string
	menuOpen  bool // transient action menu (gitu-style) in the footer

	// expanded clones by fingerprint — survives re-runs so open trees stay open
	expanded map[string]bool

	previewOff int // preview scroll offset in lines, reset on any move
	startTotal int // findings at session start, for the quit scorecard

	width, height int
}

func New(root, cmd string, extraArgs []string, report *fallow.Report) Model {
	m := Model{root: root, cmd: cmd, extraArgs: extraArgs, report: report,
		expanded: map[string]bool{}}
	m.rebuildGroups()
	m.startTotal = m.totalFindings()
	return m
}

// SessionSummary is printed after the program exits — end on the reward.
func (m Model) SessionSummary() string {
	fixed := m.startTotal - m.totalFindings()
	if fixed <= 0 {
		return ""
	}
	plural := "findings"
	if fixed == 1 {
		plural = "finding"
	}
	return fmt.Sprintf("vallow: %d %s fixed this session 🎉\n", fixed, plural)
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
		before := m.totalFindings()
		m.report = msg.report
		m.rebuildGroups()
		m.status = fmt.Sprintf("refreshed in %dms%s",
			msg.report.ElapsedMs, deltaNote(before, m.totalFindings()))
		return m, nil

	case editorDoneMsg:
		if msg.err != nil {
			m.status = "editor: " + msg.err.Error()
			return m, nil
		}
		if msg.verify && !m.loading {
			// the user just left their editor — re-verify their fix
			return m, m.refresh()
		}
		return m, nil

	case tea.KeyMsg:
		if m.filtering {
			return m.updateFilter(msg)
		}
		// transient action menu: only its own keys work while open
		if m.menuOpen {
			m.menuOpen = false
			switch msg.String() {
			case "s":
				return m, m.suppressFinding()
			case "o", "enter":
				return m, m.openEditor()
			case "y":
				return m, m.yankPath()
			}
			return m, nil // any other key cancels
		}
		// help is modal: nothing may fire invisibly behind the overlay
		if m.showHelp {
			switch msg.String() {
			case "?", "esc":
				m.showHelp = false
			case "q", "ctrl+c":
				return m, tea.Quit
			}
			return m, nil
		}
		switch msg.String() {
		case "q", "ctrl+c":
			return m, tea.Quit
		case "?":
			m.showHelp = !m.showHelp
		case "tab":
			m.switchTab((m.active + 1) % tabCount)
		case "shift+tab":
			m.switchTab((m.active + tabCount - 1) % tabCount)
		case "1":
			m.switchTab(tabDead)
		case "2":
			m.switchTab(tabDupes)
		case "3":
			m.switchTab(tabHealth)
		case "l", "right", "J":
			m.moveGroup(1)
		case "h", "left", "K":
			m.moveGroup(-1)
		case " ":
			m.toggleFold()
		case "j", "down":
			m.move(1)
		case "k", "up":
			m.move(-1)
		case "]":
			m.scrollPreview(previewStep)
		case "[":
			m.scrollPreview(-previewStep)
		case "y":
			return m, m.yankPath()
		case "a":
			if m.selected() != nil {
				m.menuOpen = true
			}
		case "s":
			return m, m.suppressFinding()
		case "ctrl+d":
			m.move(m.pageSize() / 2)
		case "ctrl+u":
			m.move(-m.pageSize() / 2)
		case "g":
			m.cursor[m.active] = 0
			m.offset[m.active] = 0
			m.previewOff = 0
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

func (m *Model) moveGroup(delta int) {
	m.previewOff = 0
	n := len(m.groups[m.active])
	if n == 0 {
		return
	}
	g := m.gcursor[m.active] + delta
	if g < 0 {
		g = 0
	}
	if g > n-1 {
		g = n - 1
	}
	if g != m.gcursor[m.active] {
		m.gcursor[m.active] = g
		m.cursor[m.active] = 0
		m.offset[m.active] = 0
	}
}

func (m Model) activeGroup() *group {
	gs := m.groups[m.active]
	if len(gs) == 0 {
		return nil
	}
	return &gs[min(m.gcursor[m.active], len(gs)-1)]
}

func (m Model) updateFilter(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	switch msg.String() {
	case "enter":
		m.filtering = false
	case "esc":
		m.filtering = false
		m.query = ""
	case "backspace":
		if r := []rune(m.query); len(r) > 0 {
			m.query = string(r[:len(r)-1]) // byte-slicing splits multibyte runes
		}
	default:
		if msg.Type == tea.KeyRunes {
			m.query += string(msg.Runes)
		}
	}
	m.clampCursor()
	return m, nil
}

const previewStep = 8 // lines per preview scroll ([ / ])

// switchTab moves focus to another area panel, clearing per-view state that
// would silently follow (filter, preview scroll).
func (m *Model) switchTab(t tab) {
	m.query = ""
	m.previewOff = 0
	m.active = t
}

// scrollPreview adjusts the preview offset, clamped to the file so dead
// keypresses don't accumulate past the ends.
func (m *Model) scrollPreview(delta int) {
	sel := m.selected()
	if sel == nil || sel.path == "" {
		return
	}
	m.previewOff += delta
	if plain, _, err := loadFile(sel.path); err == nil {
		base := max(sel.line, 1)
		m.previewOff = max(1-base, min(m.previewOff, len(plain)-base))
	}
}

// suppressFinding inserts fallow's suppression comment above the finding's
// line and re-runs fallow. Git makes it undoable.
func (m *Model) suppressFinding() tea.Cmd {
	sel := m.selected()
	if sel == nil {
		return nil
	}
	if sel.suppress == "" || sel.path == "" || sel.line <= 0 {
		m.status = "no suppression available for this finding"
		return nil
	}
	info, err := os.Stat(sel.path)
	if err != nil {
		m.status = "suppress: " + err.Error()
		return nil
	}
	data, err := os.ReadFile(sel.path)
	if err != nil {
		m.status = "suppress: " + err.Error()
		return nil
	}
	lines := strings.Split(string(data), "\n")
	if sel.line > len(lines) {
		m.status = "suppress: file changed since the report — refresh first"
		return nil
	}
	target := lines[sel.line-1]
	indent := target[:len(target)-len(strings.TrimLeft(target, " \t"))]
	out := make([]string, 0, len(lines)+1)
	out = append(out, lines[:sel.line-1]...)
	out = append(out, indent+sel.suppress)
	out = append(out, lines[sel.line-1:]...)
	if err := os.WriteFile(sel.path, []byte(strings.Join(out, "\n")), info.Mode()); err != nil {
		m.status = "suppress: " + err.Error()
		return nil
	}
	cmd := m.refresh()
	// set after refresh() so its "running fallow…" doesn't hide the outcome
	m.status = fmt.Sprintf("suppressed %s:%d — verifying…", relPath(m.root, sel.path), sel.line)
	return cmd
}

// suppressComment extracts the insertable suppression comment, if fallow
// provided one. Never invents comments for JSON files — no comment syntax.
func suppressComment(actions []fallow.Action, path, kind string) string {
	for _, a := range actions {
		if strings.HasPrefix(a.Type, "suppress") && a.Comment != "" {
			return a.Comment
		}
	}
	if strings.HasSuffix(path, ".json") || kind == "" {
		return ""
	}
	return "// fallow-ignore-next-line " + kind
}

// yankPath copies the selected finding's path:line to the clipboard.
func (m *Model) yankPath() tea.Cmd {
	sel := m.selected()
	if sel == nil || sel.path == "" {
		return nil
	}
	ref := relPath(m.root, sel.path)
	if sel.line > 0 {
		ref = fmt.Sprintf("%s:%d", ref, sel.line)
	}
	c := exec.Command("pbcopy")
	c.Stdin = strings.NewReader(ref)
	if err := c.Run(); err != nil {
		m.status = "copy failed: " + err.Error()
	} else {
		m.status = "copied " + ref
	}
	return nil
}

func (m *Model) move(delta int) {
	m.previewOff = 0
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
	// visible rows in one stacked panel: a third of the body minus chrome
	return max(1, (m.height-1)/3-3)
}

// toggleFold expands or collapses the selected clone's locations. On a child
// it toggles the parent — closing a tree without scrolling back up.
func (m *Model) toggleFold() {
	sel := m.selected()
	if sel == nil || sel.fp == "" {
		return
	}
	fp := sel.fp
	m.expanded[fp] = !m.expanded[fp]
	if !m.expanded[fp] && sel.depth > 0 {
		// the cursor sat on a now-hidden child — land on its parent
		for i, r := range m.visibleRows() {
			if r.fp == fp && r.depth == 0 {
				m.cursor[m.active] = i
				break
			}
		}
	}
	m.clampCursor()
	m.previewOff = 0
}

// visibleRows returns the active group's findings, filtered and folded.
func (m Model) visibleRows() []row {
	return m.visibleRowsFor(m.active)
}

// visibleRowsFor returns tab t's current rows. The filter only applies to
// the active tab; folds apply everywhere.
func (m Model) visibleRowsFor(t tab) []row {
	gs := m.groups[t]
	if len(gs) == 0 {
		return nil
	}
	rows := gs[min(m.gcursor[t], len(gs)-1)].children
	if t == m.active && m.query != "" {
		// filter by parent+children blocks: a match anywhere keeps the whole
		// tree visible and expanded — a filter must never hide its own hits
		q := strings.ToLower(m.query)
		var out []row
		for i := 0; i < len(rows); {
			j := i + 1
			for j < len(rows) && rows[j].depth > 0 {
				j++
			}
			for _, r := range rows[i:j] {
				if strings.Contains(strings.ToLower(r.title+" "+r.note+" "+r.path), q) {
					out = append(out, rows[i:j]...)
					break
				}
			}
			i = j
		}
		return out
	}
	var out []row
	for _, r := range rows {
		if r.depth > 0 && !m.expanded[r.fp] {
			continue
		}
		out = append(out, r)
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
		return tea.ExecProcess(c, func(err error) tea.Msg {
			return editorDoneMsg{err: err, verify: true}
		})
	}
}

func execAsync(name string, args ...string) tea.Cmd {
	return func() tea.Msg {
		return editorDoneMsg{err: exec.Command(name, args...).Start()}
	}
}

func (m Model) totalFindings() int {
	total := 0
	for i := range m.groups {
		for _, g := range m.groups[i] {
			for _, r := range g.children {
				if r.depth == 0 { // a clone counts once, not per location
					total++
				}
			}
		}
	}
	return total
}

// deltaNote turns a findings-count change into progress feedback.
func deltaNote(before, after int) string {
	switch {
	case before == 0 || before == after:
		return ""
	case after < before:
		return fmt.Sprintf(" · %d fixed 🎉", before-after)
	default:
		return fmt.Sprintf(" · %d new", after-before)
	}
}

// rebuildGroups shapes the report into groups per area panel.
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
			path: m.abs(f.Path), line: f.Line,
			suppress: suppressComment(f.Actions, f.Path, f.Kind),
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

	// Dupes: groups are severity buckets; each clone is a foldable tree —
	// parent row plus its locations as children — biggest first.
	sevBuckets := []string{"critical", "high", "severe", "moderate", "medium", "weak", "mild", ""}
	sevTitle := map[string]string{"": "Clones"}
	bySev := map[string]int{}
	clones := make([]fallow.CloneGroup, len(m.report.Clones))
	copy(clones, m.report.Clones)
	sort.SliceStable(clones, func(a, b int) bool {
		return clones[a].NumLines() > clones[b].NumLines()
	})
	nameSeen := map[string]int{}
	for ci, c := range clones {
		sev := c.Severity
		idx, ok := bySev[sev]
		if !ok {
			title := sevTitle[sev]
			if title == "" {
				title = strings.ToUpper(sev[:1]) + sev[1:]
			}
			idx = len(m.groups[tabDupes])
			bySev[sev] = idx
			m.groups[tabDupes] = append(m.groups[tabDupes],
				group{id: "sev-" + sev, title: title, severity: sev})
		}
		name := c.SuggestedName
		if name == "" {
			name = c.Fingerprint
		}
		// fallow reuses suggested names across distinct clones — disambiguate
		nameSeen[name]++
		if n := nameSeen[name]; n > 1 {
			name = fmt.Sprintf("%s ·%d", name, n)
		}
		fp := c.Fingerprint
		if fp == "" {
			fp = name // names are disambiguated above, so this stays unique
		}
		ident := ci%len(cIdentity) + 1
		stats := []kv{
			{"Severity", c.Severity},
			{"Lines", itoa(c.NumLines())},
			{"Tokens", itoa(max(c.TokenCount, c.Tokens))},
		}
		var firstPath string
		var firstLine int
		var kids []row
		for i, inst := range c.Instances {
			p, line, lineEnd := inst.Norm()
			if i == 0 {
				firstPath, firstLine = p, line
			}
			stats = append(stats, kv{
				fmt.Sprintf("Loc %d", i+1),
				fmt.Sprintf("%s:%d–%d", relPath(m.root, p), line, lineEnd),
			})
			last := i == len(c.Instances)-1
			locGlyph, cont := "├─ ", "│  "
			if last {
				locGlyph, cont = "└─ ", "   "
			}
			kids = append(kids, row{
				title: relPath(m.root, p),
				note:  fmt.Sprintf("%d–%d", line, lineEnd),
				path:  m.abs(p), line: line, severity: c.Severity,
				suppress: suppressComment(c.Actions, p, "code-duplication"),
				depth:    1, fp: fp, glyph: locGlyph, ident: ident,
				stats: statsFor([]kv{
					{"Clone", name},
					{"Severity", c.Severity},
					{"Lines", itoa(c.NumLines())},
					{"Range", fmt.Sprintf("%d–%d", line, lineEnd)},
				}),
			})
			// what the duplicated block IS: the chain of functions/components/
			// elements enclosing it, calldiff-style
			chain := ancestryChain(m.abs(p), line, lineEnd)
			for k, a := range chain {
				note := ""
				if k == len(chain)-1 {
					note = "← dupe"
				}
				aline := a.line
				if aline == 0 {
					aline = line // the ⋯ gap row still opens near the dupe
				}
				kids = append(kids, row{
					title: a.label, note: note,
					path: m.abs(p), line: aline, severity: c.Severity,
					depth: 2 + k, fp: fp, ident: ident,
					glyph: cont + strings.Repeat("   ", k) + "└─ ",
					stats: statsFor([]kv{
						{"Clone", name},
						{"Node", a.label},
						{"File", relPath(m.root, p)},
						{"Line", itoa(aline)},
					}),
				})
			}
		}
		m.groups[tabDupes][idx].children = append(m.groups[tabDupes][idx].children, row{
			title: name,
			note:  fmt.Sprintf("×%d · %d lines", len(c.Instances), c.NumLines()),
			path:  m.abs(firstPath), line: firstLine, severity: c.Severity,
			suppress: suppressComment(c.Actions, firstPath, "code-duplication"),
			fp:       fp, kids: len(kids), ident: ident,
			stats: statsFor(stats),
		})
		m.groups[tabDupes][idx].children = append(m.groups[tabDupes][idx].children, kids...)
	}
	// order buckets worst-first
	sort.SliceStable(m.groups[tabDupes], func(a, b int) bool {
		rank := func(id string) int {
			for i, s := range sevBuckets {
				if id == "sev-"+s {
					return i
				}
			}
			return len(sevBuckets)
		}
		return rank(m.groups[tabDupes][a].id) < rank(m.groups[tabDupes][b].id)
	})

	// Health: fixed groups.
	comp := group{id: "complexity", title: "Complex Functions"}
	for _, c := range m.report.Complex {
		comp.children = append(comp.children, row{
			title: c.Name, note: relPath(m.root, c.Path),
			path: m.abs(c.Path), line: c.Line, severity: c.Exceeded,
			stats: statsFor([]kv{
				{"File", relPath(m.root, c.Path)},
				{"Cyclomatic", itoa(c.Cyclomatic)},
				{"Cognitive", itoa(c.Cognitive)},
				{"Lines", itoa(c.LineCount)},
				{"Exceeded", c.Exceeded},
			}),
		})
	}
	hot := group{id: "hotspots", title: "Hotspots"}
	for _, h := range m.report.Hotspots {
		hot.children = append(hot.children, row{
			title: relPath(m.root, h.Path),
			note:  fmt.Sprintf("%.0f", h.Score),
			path:  m.abs(h.Path), line: 1,
			stats: statsFor([]kv{
				{"Score", fmt.Sprintf("%.1f", h.Score)},
				{"Commits", itoa(h.Commits)},
				{"Density", fmt.Sprintf("%.2f", h.ComplexityDensity)},
				{"Fan-in", itoa(h.FanIn)},
				{"Trend", h.Trend},
			}),
		})
	}
	tgt := group{id: "targets", title: "Refactor Targets"}
	for _, t := range m.report.Targets {
		tgt.children = append(tgt.children, row{
			title: t.Recommendation, note: relPath(m.root, t.Path),
			path: m.abs(t.Path), line: 1,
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

	// keep the user's place across refreshes — losing your spot after a fix
	// punishes the core workflow. Just clamp to the new bounds.
	for i := range m.cursor {
		nGroups := len(m.groups[i])
		if m.gcursor[i] >= nGroups {
			m.gcursor[i] = max(0, nGroups-1)
		}
		nRows := 0
		if nGroups > 0 {
			nRows = len(m.groups[i][m.gcursor[i]].children)
		}
		if m.cursor[i] >= nRows {
			m.cursor[i] = max(0, nRows-1)
		}
		m.offset[i] = min(m.offset[i], m.cursor[i])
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
