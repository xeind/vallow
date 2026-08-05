package ui

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSuppressInsertsCommentWithIndent(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "x.ts")
	src := "export function a() {\n    const dead = 1;\n}\n"
	if err := os.WriteFile(path, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}

	m := New(dir, "fallow", nil, nil)
	m.groups[tabDead] = []group{{id: "k", title: "k", children: []row{{
		title: "dead", path: path, line: 2,
		suppress: "// fallow-ignore-next-line unused-export",
	}}}}
	m.active = tabDead

	_ = m.suppressFinding() // returns a refresh cmd; we only check the file
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	want := "export function a() {\n    // fallow-ignore-next-line unused-export\n    const dead = 1;\n}\n"
	if string(got) != want {
		t.Errorf("suppress wrote:\n%q\nwant:\n%q", got, want)
	}
	if !strings.Contains(m.status, "suppressed") {
		t.Errorf("status = %q", m.status)
	}
}

func TestSuppressRefusesWhenUnavailable(t *testing.T) {
	m := New("/tmp", "fallow", nil, nil)
	m.groups[tabDead] = []group{{id: "k", title: "k", children: []row{{
		title: "dead", path: "/tmp/nope.json", line: 1, // no suppress comment
	}}}}
	m.active = tabDead
	if cmd := m.suppressFinding(); cmd != nil {
		t.Error("suppress should be a no-op without a comment")
	}
	if !strings.Contains(m.status, "no suppression") {
		t.Errorf("status = %q", m.status)
	}
}

func TestSuppressCommentFallback(t *testing.T) {
	if got := suppressComment(nil, "a.ts", "unused-export"); got != "// fallow-ignore-next-line unused-export" {
		t.Errorf("fallback = %q", got)
	}
	if got := suppressComment(nil, "package.json", "unused-dependency"); got != "" {
		t.Errorf("json must not get a comment, got %q", got)
	}
}
