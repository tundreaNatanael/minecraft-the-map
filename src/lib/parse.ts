/**
 * Turns raw OCR text from the Minecraft debug readout into coordinates.
 *
 * The readout looks like:
 *
 *   XYZ: -2035.446 / 66.00000 / 5876.969
 *   Block: -2036 66 5876
 *   Chunk: -128 4 367 [0 15 in r.-4.11.mca]
 *   Facing: north (Towards negative Z) (-139.8 / 31.2)
 *   minecraft:overworld FC: 0
 *
 * The "Block" line repeats the position as whole numbers, which lets us check
 * the OCR against itself: floor(XYZ) must equal Block.
 */

export type Dimension = 'overworld' | 'the_nether' | 'the_end'

export interface Coords {
  x: number
  y: number
  z: number
}

export interface ParsedReadout {
  coords: Coords
  /** True when the XYZ and Block lines agree with each other. */
  verified: boolean
  dimension?: Dimension
}

const NUM = String.raw`[-]?\s?\d[\d]*(?:[.,]\s?\d+)?`

const XYZ_LINE = new RegExp(
  String.raw`(${NUM})\s*[/|\\]\s*(${NUM})\s*[/|\\]\s*(${NUM})`,
)
const BLOCK_LINE = /[B8]l?[o0]c?k\s*[:;.]?\s*(-?\s?\d+)\s+(-?\s?\d+)\s+(-?\s?\d+)/i

/** Fix the usual look-alike mistakes inside a line that should be numeric. */
function normalizeDigits(line: string): string {
  return line
    .replace(/[—–−_~]/g, '-')
    .replace(/[Oo]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Ss]/g, '5')
}

function toNumber(raw: string): number {
  return Number(raw.replace(/\s/g, '').replace(',', '.'))
}

function parseXyz(line: string): Coords | undefined {
  // Only the part after the label is numeric, so only that part gets "fixed".
  const body = line.replace(/^.*?[XxK]\s?[YyV]\s?[Zz2]\s*[:;.]?/, '')
  const match = XYZ_LINE.exec(normalizeDigits(body))
  if (!match) return undefined
  const [x, y, z] = [match[1], match[2], match[3]].map(toNumber)
  if (![x, y, z].every(Number.isFinite)) return undefined
  return { x, y, z }
}

function parseBlock(line: string): Coords | undefined {
  const match = BLOCK_LINE.exec(line.replace(/[—–−_~]/g, '-'))
  if (!match) return undefined
  const [x, y, z] = [match[1], match[2], match[3]].map(toNumber)
  if (![x, y, z].every(Number.isFinite)) return undefined
  return { x, y, z }
}

function parseDimension(text: string): Dimension | undefined {
  const flat = text.toLowerCase().replace(/[\s_:.-]/g, '')
  if (flat.includes('thenether') || flat.includes('nether')) return 'the_nether'
  if (flat.includes('theend')) return 'the_end'
  if (flat.includes('overworld')) return 'overworld'
  return undefined
}

function agrees(precise: Coords, block: Coords): boolean {
  return (
    Math.floor(precise.x) === block.x &&
    Math.floor(precise.y) === block.y &&
    Math.floor(precise.z) === block.z
  )
}

/** Minecraft worlds stop at ±30 million blocks; anything past that is a misread. */
function plausible(c: Coords): boolean {
  return Math.abs(c.x) <= 30_000_000 && Math.abs(c.z) <= 30_000_000 && Math.abs(c.y) <= 4096
}

export function parseReadout(text: string): ParsedReadout | undefined {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

  let precise: Coords | undefined
  let block: Coords | undefined

  for (const line of lines) {
    if (!precise && /[XxK]\s?[YyV]\s?[Zz2]\s*[:;.]/.test(line)) precise = parseXyz(line)
    if (!block) block = parseBlock(line)
  }

  // No labelled XYZ line: accept any line shaped like "n.nnn / n.nnn / n.nnn".
  if (!precise) {
    for (const line of lines) {
      const candidate = parseXyz(line)
      if (candidate && /\d[.,]\d/.test(line)) {
        precise = candidate
        break
      }
    }
  }

  if (precise && !plausible(precise)) precise = undefined
  if (block && !plausible(block)) block = undefined

  const dimension = parseDimension(text)

  if (precise && block) {
    return { coords: precise, verified: agrees(precise, block), dimension }
  }
  if (precise) return { coords: precise, verified: false, dimension }
  if (block) return { coords: block, verified: false, dimension }
  return undefined
}
