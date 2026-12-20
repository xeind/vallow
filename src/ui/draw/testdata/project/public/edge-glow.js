// Edge glow: tracks pointer entries and fades their halo.
// Fixture for vallow's snapshot tests: updateEntry sits on line 96, where
// combined-v3.json reports it.

function helper3(x) { return x * 3 }
function helper4(x) { return x * 4 }
function helper5(x) { return x * 5 }
const STEP_6 = 6 * 0.5 // easing table
function helper7(x) { return x * 7 }
function helper8(x) { return x * 8 }
function helper9(x) { return x * 9 }
function helper10(x) { return x * 10 }
function helper11(x) { return x * 11 }
const STEP_12 = 12 * 0.5 // easing table
function helper13(x) { return x * 13 }
function helper14(x) { return x * 14 }
function helper15(x) { return x * 15 }
function helper16(x) { return x * 16 }
function helper17(x) { return x * 17 }
const STEP_18 = 18 * 0.5 // easing table
function helper19(x) { return x * 19 }
function helper20(x) { return x * 20 }
function helper21(x) { return x * 21 }
function helper22(x) { return x * 22 }
function helper23(x) { return x * 23 }
const STEP_24 = 24 * 0.5 // easing table
function helper25(x) { return x * 25 }
function helper26(x) { return x * 26 }
function helper27(x) { return x * 27 }
function helper28(x) { return x * 28 }
function helper29(x) { return x * 29 }
const STEP_30 = 30 * 0.5 // easing table
function helper31(x) { return x * 31 }
function helper32(x) { return x * 32 }
function helper33(x) { return x * 33 }
function helper34(x) { return x * 34 }
function helper35(x) { return x * 35 }
const STEP_36 = 36 * 0.5 // easing table
function helper37(x) { return x * 37 }
function helper38(x) { return x * 38 }
function helper39(x) { return x * 39 }
function helper40(x) { return x * 40 }
function helper41(x) { return x * 41 }
const STEP_42 = 42 * 0.5 // easing table
function helper43(x) { return x * 43 }
function helper44(x) { return x * 44 }
function helper45(x) { return x * 45 }
function helper46(x) { return x * 46 }
function helper47(x) { return x * 47 }
const STEP_48 = 48 * 0.5 // easing table
function helper49(x) { return x * 49 }
function helper50(x) { return x * 50 }
function helper51(x) { return x * 51 }
function helper52(x) { return x * 52 }
function helper53(x) { return x * 53 }
const STEP_54 = 54 * 0.5 // easing table
function helper55(x) { return x * 55 }
function helper56(x) { return x * 56 }
function helper57(x) { return x * 57 }
function helper58(x) { return x * 58 }
function helper59(x) { return x * 59 }
const STEP_60 = 60 * 0.5 // easing table
function helper61(x) { return x * 61 }
function helper62(x) { return x * 62 }
function helper63(x) { return x * 63 }
function helper64(x) { return x * 64 }
function helper65(x) { return x * 65 }
const STEP_66 = 66 * 0.5 // easing table
function helper67(x) { return x * 67 }
function helper68(x) { return x * 68 }
function helper69(x) { return x * 69 }
function helper70(x) { return x * 70 }
function helper71(x) { return x * 71 }
const STEP_72 = 72 * 0.5 // easing table
function helper73(x) { return x * 73 }
function helper74(x) { return x * 74 }
function helper75(x) { return x * 75 }
function helper76(x) { return x * 76 }
function helper77(x) { return x * 77 }
const STEP_78 = 78 * 0.5 // easing table
function helper79(x) { return x * 79 }
function helper80(x) { return x * 80 }
function helper81(x) { return x * 81 }
function helper82(x) { return x * 82 }
function helper83(x) { return x * 83 }
const STEP_84 = 84 * 0.5 // easing table
function helper85(x) { return x * 85 }
function helper86(x) { return x * 86 }
function helper87(x) { return x * 87 }
function helper88(x) { return x * 88 }
function helper89(x) { return x * 89 }
const STEP_90 = 90 * 0.5 // easing table
function helper91(x) { return x * 91 }

/** Moves one entry toward its target and returns whether it still moves. */
export function updateEntry(entry, now) {
  if (!entry.active) return false
  const dt = Math.min(64, now - entry.last)
  entry.last = now
  for (const side of ["top", "right", "bottom", "left"]) {
    if (entry[side] > 0.01) entry[side] *= 0.92
    else entry[side] = 0
  }
  return entry.top + entry.right + entry.bottom + entry.left > 0
}
