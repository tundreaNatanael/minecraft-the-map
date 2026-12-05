/**
 * Reader for Minecraft's built-in pixel font.
 *
 * Minecraft draws its debug text with a fixed bitmap font, scaled up onto a
 * regular grid of screen pixels. That makes it possible to read it exactly
 * instead of guessing like a general OCR engine does:
 *
 *   1. find the text lines (rows of same-height blobs of near-white pixels),
 *   2. recover the grid the font was drawn on (its scale and offset),
 *   3. average the image inside every grid cell to get the original few-pixel
 *      bitmap back — which also washes out JPEG noise,
 *   4. cut that bitmap into glyphs and look each one up in a table (mcfont.ts).
 *
 * Pure functions only, shared by the browser and the Node scripts.
 */

import { GLYPHS } from './mcfont.ts'
import type { Raster } from './preprocess.ts'

/** A single-channel "how white is this pixel" image. */
export interface Whiteness {
  /** min(r, g, b) per pixel: high only for bright, colourless pixels. */
  value: Uint8Array
  /** 1 where the pixel is confidently debug text. */
  mask: Uint8Array
  width: number
  height: number
}

/** A glyph reduced to font pixels: `rows[j]` is a string of '#' and '.'. */
export interface Glyph {
  rows: string[]
  /** True when a word gap precedes this glyph. */
  spaceBefore: boolean
}

export interface TextLine {
  top: number
  glyphs: Glyph[]
}

export interface Segmentation {
  /** Screen pixels per font pixel. */
  scale: number
  lines: TextLine[]
}

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Debug text is drawn at #E0E0E0. */
const TEXT_BRIGHTNESS = 224
/** Confident-text cut-off for line finding; allows for JPEG and colour-profile drift. */
const MIN_BRIGHTNESS = 186
const MAX_CHROMA = 48

/** Font metrics, in font pixels. */
const CAP_HEIGHT = 7
const LINE_ROWS = 8
const LINE_PITCH = 9
const MAX_GLYPH_WIDTH = 6
const WORD_GAP = 3
/** How far past the last sure glyph a line may continue (font pixels). */
const REACH = 7

const MIN_GLYPHS_PER_LINE = 4

export function toWhiteness(raster: Raster): Whiteness {
  const { data, width, height } = raster
  const value = new Uint8Array(width * height)
  const mask = new Uint8Array(width * height)
  for (let i = 0, p = 0; p < value.length; i += 4, p++) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const min = Math.min(r, g, b)
    value[p] = min
    if (min >= MIN_BRIGHTNESS && Math.max(r, g, b) - min <= MAX_CHROMA) mask[p] = 1
  }
  return { value, mask, width, height }
}

/** Bounding boxes of 8-connected blobs of text pixels. */
function findBlobs(img: Whiteness): Box[] {
  const { mask, width, height } = img
  const seen = new Uint8Array(mask.length)
  const stack = new Int32Array(mask.length)
  const boxes: Box[] = []

  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue
    let top = 0
    stack[top++] = start
    seen[start] = 1
    let x0 = width
    let y0 = height
    let x1 = 0
    let y1 = 0

    while (top > 0) {
      const p = stack[--top]
      const x = p % width
      const y = (p - x) / width
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          const q = ny * width + nx
          if (mask[q] && !seen[q]) {
            seen[q] = 1
            stack[top++] = q
          }
        }
      }
    }
    boxes.push({ x0, y0, x1, y1 })
  }
  return boxes
}

const boxHeight = (b: Box) => b.y1 - b.y0 + 1

/**
 * Groups blobs that share the same top edge and height. A row of glyphs from
 * one text line forms a big group; scenery noise almost never does.
 */
function alignedGroups(blobs: Box[], maxHeight: number): Box[][] {
  const candidates = blobs.filter((b) => boxHeight(b) >= 5 && boxHeight(b) <= maxHeight)

  const buckets = new Map<string, Box[]>()
  for (const b of candidates) {
    const key = `${b.y0}:${boxHeight(b)}`
    const list = buckets.get(key)
    if (list) list.push(b)
    else buckets.set(key, [b])
  }

  const seeds = [...buckets.values()].sort((a, b) => b.length - a.length)
  const used = new Set<Box>()
  const groups: Box[][] = []
  for (const seed of seeds) {
    const ref = seed[0]
    if (used.has(ref)) continue
    const refH = boxHeight(ref)
    const tol = Math.max(1, Math.round(refH * 0.05))
    const group = candidates.filter(
      (b) =>
        !used.has(b) &&
        Math.abs(b.y0 - ref.y0) <= tol &&
        Math.abs(boxHeight(b) - refH) <= tol,
    )
    if (group.length < MIN_GLYPHS_PER_LINE) continue
    group.forEach((b) => used.add(b))
    groups.push(group)
  }
  return groups
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Most common horizontal stroke width inside the given boxes. */
function strokeWidth(img: Whiteness, boxes: Box[]): number {
  const counts = new Map<number, number>()
  for (const b of boxes) {
    for (let y = b.y0; y <= b.y1; y++) {
      let run = 0
      for (let x = b.x0; x <= b.x1 + 1; x++) {
        const on = x <= b.x1 && img.mask[y * img.width + x] === 1
        if (on) run++
        else if (run > 0) {
          counts.set(run, (counts.get(run) ?? 0) + 1)
          run = 0
        }
      }
    }
  }
  let best = 0
  let bestCount = 0
  for (const [len, count] of counts) {
    if (count > bestCount) {
      best = len
      bestCount = count
    }
  }
  return best
}

/**
 * First guess at the font scale. Two stacked lines of full-height glyphs sit
 * exactly one line pitch apart, which pins the scale down without knowing it
 * beforehand; a lone line falls back to its stroke width.
 */
function roughScale(img: Whiteness, groups: Box[][]): number {
  const tops = groups.map((g) => ({ top: median(g.map((b) => b.y0)), h: median(g.map(boxHeight)) }))
  const guesses: number[] = []
  for (const a of tops) {
    for (const b of tops) {
      const gap = b.top - a.top
      if (gap <= 0 || Math.abs(a.h - b.h) > Math.max(1, a.h * 0.08)) continue
      const ratio = gap / a.h
      if (Math.abs(ratio - LINE_PITCH / CAP_HEIGHT) < 0.07) guesses.push(gap / LINE_PITCH)
    }
  }
  if (guesses.length > 0) return median(guesses)
  return strokeWidth(img, groups.flat())
}

/**
 * Every glyph edge lies on the font grid. Find the grid spacing near `guess`
 * (and its offset) that the edges agree on best.
 */
function fitGrid(
  edges: number[],
  guess: number,
): { scale: number; phase: number; whole: boolean } {
  let best = { scale: guess, phase: 0, score: -1 }
  const span = guess * 0.05
  const step = guess * 0.0004
  for (let s = guess - span; s <= guess + span; s += step) {
    let re = 0
    let im = 0
    for (const e of edges) {
      const angle = (2 * Math.PI * e) / s
      re += Math.cos(angle)
      im += Math.sin(angle)
    }
    const score = re * re + im * im
    if (score > best.score) {
      const phase = ((Math.atan2(im, re) / (2 * Math.PI)) * s + s) % s
      best = { scale: s, phase, score }
    }
  }
  // Untouched screenshots always use a whole-number scale.
  const whole = Math.round(best.scale)
  if (whole >= 1 && Math.abs(best.scale - whole) < whole * 0.006) {
    let re = 0
    let im = 0
    for (const e of edges) {
      const angle = (2 * Math.PI * e) / whole
      re += Math.cos(angle)
      im += Math.sin(angle)
    }
    const phase = ((Math.atan2(im, re) / (2 * Math.PI)) * whole + whole) % whole
    return { scale: whole, phase, whole: true }
  }
  return { scale: best.scale, phase: best.phase, whole: false }
}

/** Mean whiteness inside a rectangle with fractional edges. */
function cellMean(img: Whiteness, x0: number, y0: number, x1: number, y1: number): number {
  const ax = Math.max(0, x0)
  const ay = Math.max(0, y0)
  const bx = Math.min(img.width, x1)
  const by = Math.min(img.height, y1)
  if (bx <= ax || by <= ay) return 0
  let sum = 0
  let area = 0
  for (let y = Math.floor(ay); y < by; y++) {
    const wy = Math.min(y + 1, by) - Math.max(y, ay)
    for (let x = Math.floor(ax); x < bx; x++) {
      const wx = Math.min(x + 1, bx) - Math.max(x, ax)
      sum += img.value[y * img.width + x] * wx * wy
      area += wx * wy
    }
  }
  return area > 0 ? sum / area : 0
}

interface Grid {
  scale: number
  phase: number
  /** Top of the first line; line n sits LINE_PITCH * scale * n below it. */
  top: number
}

/**
 * How well a grid fits the text: when cells line up with the font pixels each
 * one is either all ink or all background, so the cell averages are as spread
 * out as they can be. A misaligned grid blends the two and scores lower.
 */
function gridSharpness(img: Whiteness, grid: Grid, rows: number[], x0: number, x1: number): number {
  const first = Math.floor((x0 - grid.phase) / grid.scale)
  const last = Math.ceil((x1 - grid.phase) / grid.scale)
  let sum = 0
  let sumSq = 0
  let n = 0
  for (const row of rows) {
    const top = grid.top + row * LINE_PITCH * grid.scale
    for (let j = 0; j < CAP_HEIGHT; j++) {
      for (let c = first; c < last; c++) {
        const v = cellMean(
          img,
          grid.phase + c * grid.scale,
          top + j * grid.scale,
          grid.phase + (c + 1) * grid.scale,
          top + (j + 1) * grid.scale,
        )
        sum += v
        sumSq += v * v
        n++
      }
    }
  }
  if (n === 0) return 0
  const mean = sum / n
  return sumSq / n - mean * mean
}

/**
 * Resized screenshots end up with a fractional font scale, where the blob
 * edges are too blurry to pin the grid down. Search around the first guess for
 * the scale and offsets that bring the text into sharpest focus.
 */
function focusGrid(img: Whiteness, start: Grid, rows: number[], x0: number, x1: number): Grid {
  let best = start
  let bestScore = gridSharpness(img, start, rows, x0, x1)
  const consider = (candidate: Grid) => {
    const score = gridSharpness(img, candidate, rows, x0, x1)
    if (score > bestScore) {
      best = candidate
      bestScore = score
    }
  }

  for (const [span, steps] of [
    [0.05, 20],
    [0.006, 6],
  ] as const) {
    const centre = best.scale
    for (let i = -steps; i <= steps; i++) {
      const scale = centre * (1 + (span * i) / steps)
      for (let k = 0; k < 6; k++) consider({ ...best, scale, phase: (scale * k) / 6 })
    }
    const top = best.top
    for (let d = -1.5; d <= 1.5; d += 0.25) consider({ ...best, top: top + d })
    const phase = best.phase
    for (let d = -0.5; d <= 0.5; d += 0.125) consider({ ...best, phase: phase + d * best.scale * 0.5 })
  }
  return best
}

function readLine(
  img: Whiteness,
  top: number,
  scale: number,
  phase: number,
  anchor: Box[],
): Glyph[] {
  const cols = Math.floor((img.width - phase) / scale)
  if (cols <= 0) return []

  // The line, shrunk back to font pixels.
  const cells = new Float32Array(cols * LINE_ROWS)
  for (let c = 0; c < cols; c++) {
    for (let j = 0; j < LINE_ROWS; j++) {
      cells[j * cols + c] = cellMean(
        img,
        phase + c * scale,
        top + j * scale,
        phase + (c + 1) * scale,
        top + (j + 1) * scale,
      )
    }
  }

  // Ink is whatever sits clearly above the local background plate.
  const ink = new Uint8Array(cols * LINE_ROWS)
  const windowValues: number[] = []
  for (let c = 0; c < cols; c++) {
    windowValues.length = 0
    for (let k = Math.max(0, c - 5); k <= Math.min(cols - 1, c + 5); k++) {
      for (let j = 0; j < LINE_ROWS; j++) windowValues.push(cells[j * cols + k])
    }
    windowValues.sort((a, b) => a - b)
    const background = Math.min(170, windowValues[Math.floor(windowValues.length * 0.25)])
    const threshold = background + (TEXT_BRIGHTNESS - background) * 0.5
    for (let j = 0; j < LINE_ROWS; j++) {
      if (cells[j * cols + c] >= threshold) ink[j * cols + c] = 1
    }
  }

  const columnHasInk = (c: number) => {
    for (let j = 0; j < LINE_ROWS; j++) if (ink[j * cols + c]) return true
    return false
  }

  const runs: Array<[number, number]> = []
  let runStart = -1
  for (let c = 0; c <= cols; c++) {
    const on = c < cols && columnHasInk(c)
    if (on && runStart < 0) runStart = c
    if (!on && runStart >= 0) {
      runs.push([runStart, c - 1])
      runStart = -1
    }
  }
  if (runs.length === 0) return []

  // Start from the glyphs we are sure about and grow outwards while the next
  // run is within reach, so scenery further along the row is left out.
  const anchorLeft = (Math.min(...anchor.map((b) => b.x0)) - phase) / scale
  const anchorRight = (Math.max(...anchor.map((b) => b.x1)) - phase) / scale
  let first = runs.findIndex(([, end]) => end >= anchorLeft - 0.5)
  let last = runs.length - 1
  while (last > 0 && runs[last][0] > anchorRight) last--
  if (first < 0 || first > last) return []
  while (first > 0 && runs[first][0] - runs[first - 1][1] - 1 <= REACH) first--
  while (last < runs.length - 1 && runs[last + 1][0] - runs[last][1] - 1 <= REACH) last++

  const glyphs: Glyph[] = []
  for (let i = first; i <= last; i++) {
    const [c0, c1] = runs[i]
    const spaceBefore = i > first && c0 - runs[i - 1][1] - 1 >= WORD_GAP
    if (c1 - c0 + 1 > MAX_GLYPH_WIDTH) {
      glyphs.push({ rows: [], spaceBefore })
      continue
    }
    const rows: string[] = []
    for (let j = 0; j < LINE_ROWS; j++) {
      let row = ''
      for (let c = c0; c <= c1; c++) row += ink[j * cols + c] ? '#' : '.'
      rows.push(row)
    }
    glyphs.push({ rows, spaceBefore })
  }
  return glyphs
}

/** Finds the pixel-font text lines in an image and cuts them into glyph bitmaps. */
export function segment(img: Whiteness): Segmentation | undefined {
  const blobs = findBlobs(img)
  const groups = alignedGroups(blobs, Math.floor(img.height / 6))
  if (groups.length === 0) return undefined

  const rough = roughScale(img, groups)
  if (rough < 1) return undefined

  // Lines are anchored on their full-height glyphs (digits, capitals, tall letters).
  const expected = CAP_HEIGHT * rough
  const capGroups = groups.filter(
    (g) => Math.abs(median(g.map(boxHeight)) - expected) <= Math.max(1, expected * 0.12),
  )
  if (capGroups.length === 0) return undefined

  const anchors = capGroups
    .map((g) => ({ top: median(g.map((b) => b.y0)), boxes: g }))
    .sort((a, b) => a.top - b.top)

  const lines: typeof anchors = []
  for (const a of anchors) {
    const prev = lines[lines.length - 1]
    if (prev && a.top - prev.top < rough * 2) prev.boxes.push(...a.boxes)
    else lines.push({ top: a.top, boxes: [...a.boxes] })
  }

  const capBoxes = lines.flatMap((l) => l.boxes)
  const heightScale = median(capBoxes.map(boxHeight)) / CAP_HEIGHT
  const edges = capBoxes.flatMap((b) => [b.x0, b.x1 + 1])
  const fit = fitGrid(edges, heightScale)

  let tops = lines.map((l) => l.top)
  let { scale, phase } = fit
  if (!fit.whole) {
    // Line n of the readout; lines are a fixed pitch apart.
    const rows = lines.map((l) => Math.round((l.top - lines[0].top) / (LINE_PITCH * heightScale)))
    const grid = focusGrid(
      img,
      { scale: heightScale, phase: fit.phase, top: lines[0].top },
      rows,
      Math.min(...capBoxes.map((b) => b.x0)),
      Math.max(...capBoxes.map((b) => b.x1)),
    )
    scale = grid.scale
    phase = ((grid.phase % scale) + scale) % scale
    tops = rows.map((row) => grid.top + row * LINE_PITCH * scale)
  }

  return {
    scale,
    lines: lines
      .map((l, i) => ({ top: tops[i], glyphs: readLine(img, tops[i], scale, phase, l.boxes) }))
      .filter((l) => l.glyphs.length > 0),
  }
}

// ── Matching ────────────────────────────────────────────────────────────────

const exact = new Map<string, string>()
for (const [char, rows] of Object.entries(GLYPHS)) exact.set(rows.join('|'), char)

function distance(a: string[], b: string[]): number {
  let d = 0
  for (let j = 0; j < a.length; j++) {
    for (let c = 0; c < a[j].length; c++) if (a[j][c] !== b[j][c]) d++
  }
  return d
}

function matchGlyph(rows: string[]): string {
  if (rows.length === 0) return '?'
  const hit = exact.get(rows.join('|'))
  if (hit) return hit

  // Compression can flip a pixel or two; accept only a clear nearest neighbour.
  let best = '?'
  let bestD = Infinity
  let runnerUp = Infinity
  for (const [char, template] of Object.entries(GLYPHS)) {
    if (template[0].length !== rows[0].length) continue
    const d = distance(rows, template)
    if (d < bestD) {
      runnerUp = bestD
      bestD = d
      best = char
    } else if (d < runnerUp) runnerUp = d
  }
  return bestD <= 2 && runnerUp - bestD >= 2 ? best : '?'
}

/** Reads every pixel-font line found in the image, top to bottom. */
export function readPixelText(img: Whiteness): string[] {
  const seg = segment(img)
  if (!seg) return []
  return seg.lines.map((line) =>
    line.glyphs.map((g) => (g.spaceBefore ? ' ' : '') + matchGlyph(g.rows)).join(''),
  )
}
