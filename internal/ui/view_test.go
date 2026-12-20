package ui

import (
	"fmt"
	"os"
	"strings"
	"testing"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"

	"github.com/xeind/vallow/internal/fallow"
)

func loadFixture(t *testing.T) *fallow.Report {
	t.Helper()
	data, err := os.ReadFile("../fallow/testdata/combined-v3.json")
	if err != nil {
		t.Fatal(err)
	}
	r, err := fallow.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func press(m tea.Model, key string) tea.Model {
	next, _ := m.Update(tea.KeyMsg{Type: tea.KeyRunes, Runes: []rune(key)})
	return next
}

func TestViewRendersPanesAndFindings(t *testing.T) {
	var m tea.Model = New("/Users/xein/dev/xeind.net", "fallow", nil, loadFixture(t))
	m, _ = m.Update(tea.WindowSizeMsg{Width: 120, Height: 40})

	out := m.View()
	for _, want := range []string{"Dead Code", "Dupes", "Health", "h/l", "Detail", "@astrojs/mdx"} {
		if !strings.Contains(out, want) {
			t.Errorf("view missing %q", want)
		}
	}

	// health tab: groups row shows the sections as chips
	m = press(m, "3")
	out = m.View()
	for _, want := range []string{"Complex Functions", "Hotspots"} {
		if !strings.Contains(out, want) {
			t.Errorf("health tab missing %q group", want)
		}
	}

	// J moves to Hotspots: findings list now shows hotspot rows
	m = press(m, "J")
	out = m.View()
	if !strings.Contains(out, "Score") && !strings.Contains(out, "Commits") {
		t.Errorf("hotspot detail stats missing after J:\n%s", out)
	}
	m = press(m, "K") // back up — must not panic at bounds
	m = press(m, "K")

	// every frame line must be the same width — misaligned borders break panels
	// panel lines start after tabs + groups rows
	for name, mm := range map[string]tea.Model{"health": m, "dead": press(m, "1"), "dupes": press(m, "2")} {
		frame := mm.View()
		lines := strings.Split(frame, "\n")
		w := lipgloss.Width(lines[2])
		for i, l := range lines[2 : len(lines)-1] {
			if lw := lipgloss.Width(l); lw != w {
				t.Fatalf("%s tab: line %d width %d != %d:\n%q", name, i+2, lw, w, l)
			}
		}
	}

	// narrow terminal: frame must not blow up, groups row windows with …
	m, _ = m.Update(tea.WindowSizeMsg{Width: 80, Height: 30})
	_ = m.View()

	// dupes tree: clones start collapsed, space toggles the locations open
	m, _ = m.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
	m = press(m, "2")
	out = m.View()
	if !strings.Contains(out, "▸") {
		t.Errorf("collapsed clone missing its fold arrow:\n%s", out)
	}
	if strings.Contains(out, "└─") {
		t.Error("clone locations must start collapsed")
	}
	m = press(m, " ")
	out = m.View()
	if !strings.Contains(out, "├─") || !strings.Contains(out, "└─") {
		t.Errorf("space should expand the clone's location tree:\n%s", out)
	}
	if !strings.Contains(out, ".astro") && !strings.Contains(out, ".tsx") {
		t.Error("expanded tree should list file locations")
	}
	// expand state survives a re-run — losing your place after a fix hurts
	mt := m.(Model)
	upd2, _ := mt.Update(refreshedMsg{report: loadFixture(t)})
	m = upd2
	if !strings.Contains(m.View(), "└─") {
		t.Error("refresh must keep expanded clones open")
	}
	m = press(m, " ")
	if strings.Contains(m.View(), "└─") {
		t.Error("space again should collapse the tree")
	}

	// filtering by a location's path shows its clone expanded, parent intact
	m = press(m, "/")
	m = press(m, "astro")
	m, _ = m.Update(tea.KeyMsg{Type: tea.KeyEnter})
	out = m.View()
	if !strings.Contains(out, "└─") {
		t.Errorf("filter matching a location must show the tree expanded:\n%s", out)
	}
	m, _ = m.Update(tea.KeyMsg{Type: tea.KeyEscape})
	if strings.Contains(m.View(), "└─") {
		t.Error("clearing the filter must restore the collapsed state")
	}

	// refresh must keep the user's position (clamped), not reset to top
	mm := m.(Model)
	mm.active = tabHealth
	mm.gcursor[tabHealth] = 1
	mm.cursor[tabHealth] = 1
	upd, _ := mm.Update(refreshedMsg{report: loadFixture(t)})
	mm = upd.(Model)
	if mm.gcursor[tabHealth] != 1 || mm.cursor[tabHealth] != 1 {
		t.Errorf("refresh reset position: gcursor=%d cursor=%d",
			mm.gcursor[tabHealth], mm.cursor[tabHealth])
	}

	// help is modal: keys must not fire behind the overlay, esc closes it
	m, _ = m.Update(tea.WindowSizeMsg{Width: 120, Height: 40})
	m = press(m, "?")
	before := m.(Model).cursor[m.(Model).active]
	m = press(m, "j")
	if got := m.(Model).cursor[m.(Model).active]; got != before {
		t.Errorf("cursor moved behind help overlay: %d -> %d", before, got)
	}
	m, _ = m.Update(tea.KeyMsg{Type: tea.KeyEscape})
	if m.(Model).showHelp {
		t.Error("esc must close help")
	}

	// navigation must not panic on empty filter results
	m = press(m, "/")
	m = press(m, "zzzznothing")
	m, _ = m.Update(tea.KeyMsg{Type: tea.KeyEnter})
	m = press(m, "j")
	_ = m.View()
}

func TestNoteColumnAligned(t *testing.T) {
	m := New("/Users/xein/dev/xeind.net", "fallow", nil, loadFixture(t))
	m.width, m.height = 120, 40
	m.active = tabHealth
	m.gcursor[tabHealth] = 1 // Hotspots: numeric notes

	rows := m.visibleRows()
	if len(rows) < 2 {
		t.Fatal("need at least 2 hotspot rows")
	}
	const w = 50
	noteW := 0
	for _, r := range rows {
		noteW = max(noteW, lipgloss.Width(r.note))
	}
	// every non-selected row must render to the exact pane width, so the
	// right-aligned notes land in one column
	for i, r := range rows {
		ord := fmt.Sprintf("%d", i+1)
		got := lipgloss.Width(m.renderRow(r, ord, false, true, w, noteW, 100))
		if got != w {
			t.Fatalf("row width %d != %d for %q", got, w, r.title)
		}
	}
}

func TestPreviewKeepsColorOnLongLines(t *testing.T) {
	path := t.TempDir() + "/long.ts"
	src := "const a = 1\nexport const message = \"" + strings.Repeat("x", 200) + "\"\nconst b = 2\n"
	if err := os.WriteFile(path, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	m := New("/tmp", "fallow", nil, nil)
	const w = 60
	out := m.preview(&row{path: path, line: 1}, w, 10)
	lines := strings.Split(out, "\n")
	if len(lines) < 2 {
		t.Fatalf("preview too short:\n%s", out)
	}
	long := lines[1]
	if !strings.Contains(long, "\x1b[") || !strings.Contains(long, "export") {
		t.Errorf("long line lost its syntax color: %q", long)
	}
	if got := lipgloss.Width(long); got > w {
		t.Errorf("long line width %d > pane %d", got, w)
	}
}

func TestWideRuneNotesDoNotPanic(t *testing.T) {
	m := New("/tmp", "fallow", nil, nil)
	// CJK note wider in cells than in runes — regression for the
	// strings.Repeat negative-count panic in renderRow
	r := row{title: "x", note: "日本語日本語", severity: "high"}
	for w := 4; w < 40; w++ {
		for noteW := 1; noteW < 12; noteW++ {
			_ = m.renderRow(r, "1", false, true, w, noteW, 0)
			_ = m.renderRow(r, "12", true, true, w, noteW, 0)
			_ = m.renderRow(r, "123", true, false, w, noteW, 0)
		}
	}
	if got := truncate("日本語", 4); lipgloss.Width(got) > 4 {
		t.Errorf("truncate returned display width %d > 4: %q", lipgloss.Width(got), got)
	}
}
