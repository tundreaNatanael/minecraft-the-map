/**
 * Geometry for the map. The map is a top-down view of the world: X runs east
 * (right), Z runs south (down), exactly like an in-game map held north-up.
 */
import type { MapView } from './store.ts'

export interface Size {
  width: number
  height: number
}

export interface Point {
  id: string
  x: number
  z: number
}

export interface Cluster {
  x: number
  z: number
  ids: string[]
}

export const MIN_ZOOM = 0.0002
export const MAX_ZOOM = 48

export function clampZoom(k: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))
}

export function toScreen(view: MapView, size: Size, x: number, z: number) {
  return {
    left: (x - view.x) * view.k + size.width / 2,
    top: (z - view.z) * view.k + size.height / 2,
  }
}

export function toWorld(view: MapView, size: Size, left: number, top: number) {
  return {
    x: (left - size.width / 2) / view.k + view.x,
    z: (top - size.height / 2) / view.k + view.z,
  }
}

/** Zooms by `factor` while keeping the world point under (left, top) fixed. */
export function zoomAt(view: MapView, size: Size, left: number, top: number, factor: number): MapView {
  const k = clampZoom(view.k * factor)
  const anchor = toWorld(view, size, left, top)
  return {
    k,
    x: anchor.x - (left - size.width / 2) / k,
    z: anchor.z - (top - size.height / 2) / k,
    auto: false,
  }
}

/** The view that frames every point with some breathing room. */
export function fitView(points: Point[], size: Size, maxZoom = 1.5): MapView {
  if (points.length === 0 || size.width === 0 || size.height === 0) {
    return { x: 0, z: 0, k: 0.5, auto: true }
  }
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z)
    maxZ = Math.max(maxZ, p.z)
  }
  const padding = Math.min(110, size.width * 0.18, size.height * 0.18)
  const spanX = Math.max(maxX - minX, 1)
  const spanZ = Math.max(maxZ - minZ, 1)
  const k = Math.min(
    (size.width - padding * 2) / spanX,
    (size.height - padding * 2) / spanZ,
    // A lone point (or a tight group) should not zoom in to single blocks.
    maxZoom,
  )
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, k: clampZoom(k), auto: true }
}

/** The smallest of 1, 2, 5 × 10ⁿ that is at least `min`. */
export function niceStep(min: number): number {
  const power = Math.pow(10, Math.floor(Math.log10(Math.max(min, 1e-9))))
  for (const m of [1, 2, 5, 10]) {
    if (m * power >= min) return Math.max(1, m * power)
  }
  return Math.max(1, 10 * power)
}

/** The next power of ten above a grid step — used for the heavier grid lines. */
export function majorStep(step: number): number {
  return Math.pow(10, Math.floor(Math.log10(step) + 1e-9) + 1)
}

/** Merges points that would overlap on screen at the current zoom. */
export function cluster(points: Point[], k: number, radiusPx: number): Cluster[] {
  const radius = radiusPx / k
  const clusters: Cluster[] = []
  for (const p of points) {
    const near = clusters.find((c) => Math.hypot(c.x - p.x, c.z - p.z) <= radius)
    if (near) {
      const n = near.ids.length
      near.x = (near.x * n + p.x) / (n + 1)
      near.z = (near.z * n + p.z) / (n + 1)
      near.ids.push(p.id)
    } else {
      clusters.push({ x: p.x, z: p.z, ids: [p.id] })
    }
  }
  return clusters
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

/** Short axis label: 250, 1,500, 12k, 1.2M. */
export function axisLabel(value: number): string {
  return Math.abs(value) >= 10_000 ? compact.format(value) : plain.format(value)
}
