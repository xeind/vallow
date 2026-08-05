package ui

import (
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
	for _, want := range []string{"Dead Code", "Dupes", "Health", "Groups", "Findings", "Detail", "@astrojs/mdx"} {
		if !strings.Contains(out, want) {
			t.Errorf("view missing %q", want)
		}
	}

	// health tab: groups rail shows the sections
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
	for name, mm := range map[string]tea.Model{"health": m, "dead": press(m, "1"), "dupes": press(m, "2")} {
		frame := mm.View()
		lines := strings.Split(frame, "\n")
		w := lipgloss.Width(lines[1])
		for i, l := range lines[1 : len(lines)-1] {
			if lw := lipgloss.Width(l); lw != w {
				t.Fatalf("%s tab: line %d width %d != %d:\n%q", name, i+1, lw, w, l)
			}
		}
	}

	// narrow terminal: groups pane drops, frame stays consistent
	m, _ = m.Update(tea.WindowSizeMsg{Width: 80, Height: 30})
	out = m.View()
	if strings.Contains(out, "╭─ Groups") {
		t.Error("groups pane should be hidden below 90 cols")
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
	for _, r := range rows {
		got := lipgloss.Width(m.renderRow(r, false, w, noteW, 100))
		if got != w {
			t.Fatalf("row width %d != %d for %q", got, w, r.title)
		}
	}
}
