import type { Coords, Dimension } from './parse.ts'

export type { Coords, Dimension }

/** How a screenshot's coordinates were obtained. */
export type CoordSource = 'pixel-font' | 'ocr' | 'manual'

export interface Shot {
  /** SHA-256 of the file, so the same screenshot is never stored twice. */
  id: string
  /** The title the user gave it. Until they do, the file name without its extension. */
  name: string
  description?: string
  /** True from import until the user has given it a title in the "new screenshot" dialog. */
  pendingDetails?: boolean
  fileName: string
  addedAt: number
  /** The file's last-modified time — for a screenshot, when it was taken. */
  takenAt: number
  width: number
  height: number
  bytes: number
  status: 'scanning' | 'done'
  coords?: Coords
  dimension?: Dimension
  source?: CoordSource
  /** True when the reading was cross-checked (XYZ line against Block line) or typed in. */
  verified?: boolean
}

export const DIMENSIONS: Array<{ id: Dimension; label: string }> = [
  { id: 'overworld', label: 'Overworld' },
  { id: 'the_nether', label: 'Nether' },
  { id: 'the_end', label: 'The End' },
]

export function dimensionOf(shot: Shot): Dimension {
  return shot.dimension ?? 'overworld'
}

export function dimensionLabel(dimension: Dimension): string {
  return DIMENSIONS.find((d) => d.id === dimension)?.label ?? dimension
}

/** A located screenshot whose reading could not be double-checked. */
export function needsReview(shot: Shot): boolean {
  return Boolean(shot.coords) && shot.verified === false
}
