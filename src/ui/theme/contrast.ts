// Colour arithmetic for themes: WCAG contrast, OKLCH, and the rescue that
// moves a colour's lightness until it reads on its ground (ui-craft
// color-depth §5: keep hue and chroma, move lightness).

export type Hex = `#${string}`

const WHITE: Hex = "#ffffff"
const BLACK: Hex = "#000000"

type Rgb = [number, number, number]

/** #rgb, #rrggbb or #rrggbbaa; alpha is laid over `ground`. Undefined when it is not a colour. */
export function parseHex(c: string, ground: Hex = BLACK): Hex | undefined {
  const m = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(c.trim())
  if (!m?.[1]) return undefined
  let h = m[1]
  if (h.length <= 4) h = [...h].map((x) => x + x).join("")
  const rgb = `#${h.slice(0, 6).toLowerCase()}` as Hex
  if (h.length === 6) return rgb
  return mixHex(ground, rgb, Number.parseInt(h.slice(6), 16) / 255)
}

function channels(c: Hex): Rgb {
  const n = Number.parseInt(c.slice(1, 7), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function toHex(c: Rgb): Hex {
  const v = c.map((x) => Math.round(Math.min(255, Math.max(0, x))))
  return `#${(((v[0] ?? 0) << 16) | ((v[1] ?? 0) << 8) | (v[2] ?? 0)).toString(16).padStart(6, "0")}`
}

/** Linear blend in sRGB, t from 0 (a) to 1 (b). */
export function mixHex(a: Hex, b: Hex, t: number): Hex {
  const x = channels(a)
  const y = channels(b)
  const k = Math.min(1, Math.max(0, t))
  return toHex([x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k])
}

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export function luminance(c: Hex): number {
  const [r, g, b] = channels(c).map((v) => linear(v / 255)) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function ratio(a: Hex, b: Hex): number {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** True when light text reads better on `c` than dark text. */
export function isDark(c: Hex): boolean {
  return ratio(WHITE, c) >= ratio(BLACK, c)
}

interface Lch {
  l: number
  c: number
  h: number
}

function toOklch(hex: Hex): Lch {
  const [r, g, b] = channels(hex).map((v) => linear(v / 255)) as Rgb
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) }
}

/** Out-of-gamut channels are clipped. */
function fromOklch({ l: L, c, h }: Lch): Hex {
  const A = c * Math.cos(h)
  const B = c * Math.sin(h)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  const rgb: Rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return toHex(rgb.map((v) => gamma(Math.min(1, Math.max(0, v))) * 255) as Rgb)
}

/** `c` with its OKLCH hue turned by `turns` (0..1 of a circle); lightness and chroma kept. */
export function turnHue(c: Hex, turns: number): Hex {
  const lch = toOklch(c)
  return fromOklch({ ...lch, h: lch.h + turns * 2 * Math.PI })
}

/** Euclidean distance in OKLab: about 0.02 is a just-visible difference. */
export function distance(a: Hex, b: Hex): number {
  const x = toOklch(a)
  const y = toOklch(b)
  return Math.hypot(x.l - y.l, x.c * Math.cos(x.h) - y.c * Math.cos(y.h), x.c * Math.sin(x.h) - y.c * Math.sin(y.h))
}

/** OKLCH chroma: under about 0.03 a colour reads as grey. */
export function chroma(c: Hex): number {
  return toOklch(c).c
}

/** Hue separation alone: the chord between the hues on the circle of the smaller chroma. */
export function hueDistance(a: Hex, b: Hex): number {
  const x = toOklch(a)
  const y = toOklch(b)
  return 2 * Math.min(x.c, y.c) * Math.abs(Math.sin((x.h - y.h) / 2))
}

/**
 * `fg` itself when it reaches `min` on every ground; else `fg` with its OKLCH
 * lightness moved away from the first ground in 0.01 steps until it does.
 * White or black when nothing in between passes.
 */
export function rescue(fg: Hex, grounds: readonly Hex[], min: number): Hex {
  const passes = (c: Hex) => grounds.every((g) => ratio(c, g) >= min)
  if (passes(fg)) return fg
  const up = isDark(grounds[0] ?? BLACK)
  const lch = toOklch(fg)
  for (let l = lch.l; up ? l <= 1 : l >= 0; l += up ? 0.01 : -0.01) {
    const c = fromOklch({ ...lch, l })
    if (passes(c)) return c
  }
  return up ? WHITE : BLACK
}
