package ui

import (
	"os"
	"path/filepath"
	"testing"
)

func writeFixture(t *testing.T, name, src string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func labels(chain []anc) []string {
	out := make([]string, len(chain))
	for i, a := range chain {
		out[i] = a.label
	}
	return out
}

func TestAncestryChainTSX(t *testing.T) {
	p := writeFixture(t, "profile.tsx", `export function UserProfile() {
  return (
    <div>
      <Card>
        <span>hello</span>
        <span>world</span>
      </Card>
    </div>
  );
}
`)
	got := labels(ancestryChain(p, 5, 6))
	want := []string{"UserProfile()", "<div>", "<Card>"}
	for _, w := range want {
		found := false
		for _, g := range got {
			if g == w {
				found = true
			}
		}
		if !found {
			t.Errorf("chain %v missing %q", got, w)
		}
	}
	if len(got) > 0 && got[0] != "UserProfile()" {
		t.Errorf("chain must be outermost first, got %v", got)
	}
}

func TestAncestryChainArrowFunction(t *testing.T) {
	p := writeFixture(t, "util.ts", `const buildReport = () => {
  const lines = [];
  for (const l of lines) {
    console.log(l);
  }
};
`)
	got := labels(ancestryChain(p, 4, 4))
	if len(got) == 0 || got[0] != "buildReport()" {
		t.Errorf("arrow function name missing from chain: %v", got)
	}
}

func TestAncestryChainHTMLTemplate(t *testing.T) {
	p := writeFixture(t, "footer.astro", `---
const x = 1;
---
<footer>
  <nav>
    <span>a</span>
  </nav>
</footer>
`)
	got := labels(ancestryChain(p, 6, 6))
	for _, w := range []string{"<footer>", "<nav>"} {
		found := false
		for _, g := range got {
			if g == w {
				found = true
			}
		}
		if !found {
			t.Errorf("astro chain %v missing %q", got, w)
		}
	}
}

func TestAncestryChainUnsupportedAndMissing(t *testing.T) {
	if got := ancestryChain("/nope/missing.tsx", 1, 2); got != nil {
		t.Errorf("missing file should yield nil, got %v", got)
	}
	p := writeFixture(t, "data.json", `{"a": 1}`)
	if got := ancestryChain(p, 1, 1); got != nil {
		t.Errorf("unsupported language should yield nil, got %v", got)
	}
}

func TestAncestryChainCapsDepth(t *testing.T) {
	p := writeFixture(t, "deep.tsx", `function Deep() {
  return (
    <a><b><c><d><e><f><g>
      <span>x</span>
    </g></f></e></d></c></b></a>
  );
}
`)
	got := labels(ancestryChain(p, 4, 4))
	if len(got) > maxAncestry {
		t.Errorf("chain not capped: %d entries %v", len(got), got)
	}
}
