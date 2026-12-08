/**
 * What identifies a generated world: its seed, the game version and the
 * dimension. Biomes are computed from these alone, on this device.
 */
import type { Dimension } from '../types.ts'

/** The settings the user fills in, as they are saved. */
export interface WorldSettings {
  /** Exactly what was typed into the seed box. */
  seed: string
  /** One of VERSIONS' ids. */
  version: string
  largeBiomes: boolean
  visible: boolean
}

/** Everything the generator needs for one dimension of one world. */
export interface BiomeWorld {
  /** Differs whenever the biomes would. */
  key: string
  version: string
  seedLow: number
  seedHigh: number
  /** cubiomes' numbering: -1 Nether, 0 Overworld, 1 End. */
  dimension: number
  flags: number
}

/**
 * Java Edition versions, newest first. The ids are the names cubiomes knows
 * them by; each stands for every release with the same biome layout.
 */
export const VERSIONS: Array<{ id: string; label: string }> = [
  { id: '1.21 WD', label: '1.21.4 and later' },
  { id: '1.21.3', label: '1.21.2 – 1.21.3' },
  { id: '1.21.1', label: '1.21 – 1.21.1' },
  { id: '1.20', label: '1.20' },
  { id: '1.19.4', label: '1.19.3 – 1.19.4' },
  { id: '1.19.2', label: '1.19 – 1.19.2' },
  { id: '1.18', label: '1.18' },
  { id: '1.17', label: '1.17' },
  { id: '1.16', label: '1.16.2 – 1.16.5' },
  { id: '1.16.1', label: '1.16 – 1.16.1' },
  { id: '1.15', label: '1.15' },
  { id: '1.14', label: '1.14' },
  { id: '1.13', label: '1.13' },
  { id: '1.12', label: '1.12' },
  { id: '1.11', label: '1.11' },
  { id: '1.10', label: '1.10' },
  { id: '1.9', label: '1.9' },
  { id: '1.8', label: '1.8' },
  { id: '1.7', label: '1.7' },
  { id: '1.6', label: '1.6' },
  { id: '1.5', label: '1.5' },
  { id: '1.4', label: '1.4' },
  { id: '1.3', label: '1.3' },
  { id: '1.2', label: '1.2' },
  { id: '1.1', label: '1.1' },
  { id: '1.0', label: '1.0' },
]

export const DEFAULT_WORLD: WorldSettings = {
  seed: '',
  version: VERSIONS[0].id,
  largeBiomes: false,
  visible: true,
}

const LARGE_BIOMES = 0x1
const DIMENSION_NUMBER: Record<Dimension, number> = { the_nether: -1, overworld: 0, the_end: 1 }

const INT64_MIN = -(2n ** 63n)
const INT64_MAX = 2n ** 63n - 1n

/**
 * Turns what was typed in the seed box into the number the game uses: a whole
 * number that fits in 64 bits is taken as is, anything else is hashed the way
 * Java hashes a string. Returns null for an empty box.
 */
export function parseSeed(text: string): bigint | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  if (/^[+-]?\d+$/.test(trimmed)) {
    const value = BigInt(trimmed)
    if (value >= INT64_MIN && value <= INT64_MAX) return value
  }
  let hash = 0
  for (let i = 0; i < trimmed.length; i++) hash = (Math.imul(hash, 31) + trimmed.charCodeAt(i)) | 0
  return BigInt(hash)
}

export function biomeWorld(settings: WorldSettings, dimension: Dimension): BiomeWorld | null {
  const seed = parseSeed(settings.seed)
  if (seed === null || !VERSIONS.some((v) => v.id === settings.version)) return null
  const bits = BigInt.asUintN(64, seed)
  const flags = settings.largeBiomes ? LARGE_BIOMES : 0
  return {
    key: `${settings.version}|${seed}|${dimension}|${flags}`,
    version: settings.version,
    seedLow: Number(bits & 0xffff_ffffn),
    seedHigh: Number(bits >> 32n),
    dimension: DIMENSION_NUMBER[dimension],
    flags,
  }
}

/** "dark_forest" → "Dark Forest". */
export function biomeLabel(name: string): string {
  return name
    .split('_')
    .map((word) => (word === 'the' || word === 'of' ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ')
    .replace(/^./, (first) => first.toUpperCase())
}
