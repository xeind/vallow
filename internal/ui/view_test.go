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

func TestViewRendersTabsAndFindings(t *testing.T) {
	var m tea.Model = New("/Users/xein/dev/xeind.net", "fallow", nil, loadFixture(t))
	m, _ = m.Update(tea.WindowSizeMsg{Width: 120, Height: 40})

	out := m.View()
	for _, want := range []string{"Dead Code", "Dupes", "Health", "@astrojs/mdx"} {
		if !strings.Contains(out, want) {
			t.Errorf("view missing %q", want)
		}
	}

	// switch to Dupes: clone name and preview should render
	m = press(m, "2")
	out = m.View()
	if !strings.Contains(out, "×2") && !strings.Contains(out, "lines") {
		t.Errorf("dupes tab missing clone info:\n%s", out)
	}

	// health tab: grouped sections
	m = press(m, "3")
	out = m.View()
	for _, want := range []string{"Complex Functions", "Hotspots"} {
		if !strings.Contains(out, want) {
			t.Errorf("health tab missing %q group", want)
		}
	}

	// collapse the selected group: children hidden, chevron flips
	m = press(m, "h")
	out = m.View()
	if !strings.Contains(out, "▸") {
		t.Errorf("collapsed group missing ▸ chevron")
	}
	m = press(m, "l")
	if !strings.Contains(m.View(), "▾") {
		t.Errorf("expanded group missing ▾ chevron")
	}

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

	// navigation must not panic on empty filter results
	m = press(m, "/")
	m = press(m, "zzzznothing")
	m, _ = m.Update(tea.KeyMsg{Type: tea.KeyEnter})
	m = press(m, "j")
	_ = m.View()
}
