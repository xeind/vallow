// fallow version gate.
//
// MIN_VERSION is the lowest fallow with a saved fixture the parser reads
// (testdata/combined-v3.json, from 3.3.0). The combined report shape
// (`check`, `dupes`, `health`) dates from 2.0.0 and `fallow explain` from
// 2.57.0 (fallow CHANGELOG), so older 2.x may work; nothing tests it.
import type { VersionCheck } from "./types.ts"

export type Version = [major: number, minor: number, patch: number]

export const MIN_VERSION: Version = [3, 3, 0]

/** The first fallow with each feature, from its CHANGELOG entry. */
export const FEATURE_MIN_VERSION = {
  "trace-path": [3, 24, 0],
  "flags-retirement": [3, 30, 0],
} satisfies Record<string, Version>

export type Feature = keyof typeof FEATURE_MIN_VERSION

/** Reads "3.33.1" from `fallow --version` output ("fallow 3.33.1\n…"). */
export function parseVersion(text: string): Version | undefined {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text.split("\n")[0] ?? "")
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined
}

export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

const show = (v: Version): string => v.join(".")

export function checkVersion(output: string): VersionCheck {
  const v = parseVersion(output)
  if (!v) return { version: "", supported: false, warning: "Could not read the fallow version. Vallow needs fallow " + show(MIN_VERSION) + " or newer." }
  if (compareVersions(v, MIN_VERSION) < 0) {
    return { version: show(v), supported: false, warning: `fallow ${show(v)} is older than ${show(MIN_VERSION)}, the oldest Vallow reads. Update fallow.` }
  }
  return { version: show(v), supported: true }
}

/** True when `version` ("3.33.1") has the feature. An unreadable version passes: the command then fails with fallow's own message. */
export function supports(version: string, feature: Feature): boolean {
  const v = parseVersion(version)
  return v === undefined || compareVersions(v, FEATURE_MIN_VERSION[feature]) >= 0
}
