import { useEffect, useRef, useSyncExternalStore } from 'react'
import { biomeTiles } from '../lib/biomes/tiles.ts'
import { biomeLabel, type BiomeWorld } from '../lib/biomes/world.ts'
import type { Size } from '../lib/mapMath.ts'
import type { MapView } from '../lib/store.ts'

interface Props {
  world: BiomeWorld
  view: MapView
  /** Size of the map area, rulers excluded. */
  size: Size
}

/** The world's biomes, generated from its seed and painted under the grid. */
export function BiomeLayer({ world, view, size }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Repaint as tiles arrive from the workers.
  const version = useSyncExternalStore(biomeTiles.subscribe, biomeTiles.getVersion)

  useEffect(() => {
    biomeTiles.setWorld(world)
  }, [world])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    const width = Math.round(size.width * dpr)
    const height = Math.round(size.height * dpr)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    biomeTiles.draw(canvas, view, size, dpr)
  }, [world, view, size, version])

  return (
    <canvas
      ref={canvasRef}
      className="map-biomes"
      style={{ width: size.width, height: size.height }}
      aria-hidden="true"
    />
  )
}

/** The biome under a point of the map, for the coordinate readout. */
export function BiomeReadout({ x, z, k }: { x: number; z: number; k: number }) {
  useSyncExternalStore(biomeTiles.subscribe, biomeTiles.getVersion)
  const name = biomeTiles.biomeAt(x, z, k)
  return name ? <span className="readout__biome">{biomeLabel(name)}</span> : null
}
