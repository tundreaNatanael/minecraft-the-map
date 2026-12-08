/** Messages between the map and its biome workers. */
import type { BiomeWorld } from './world.ts'

/** Tiles are this many cells on a side. */
export const TILE_CELLS = 128

export type BiomeRequest =
  | {
      id: number
      kind: 'tile'
      world: BiomeWorld
      /** Blocks per cell: 1, 4, 16, 64 or 256. */
      scale: number
      /** First cell of the tile, in units of `scale`. */
      x: number
      z: number
      /** Sample every n-th cell, for zooming out past the largest scale. */
      stride: number
    }
  | { id: number; kind: 'names'; world: BiomeWorld }

export type BiomeResponse =
  | { id: number; kind: 'tile'; ids: Uint8Array; pixels: Uint8ClampedArray<ArrayBuffer> }
  | { id: number; kind: 'names'; names: Array<string | null> }
  | { id: number; kind: 'error'; message: string }
