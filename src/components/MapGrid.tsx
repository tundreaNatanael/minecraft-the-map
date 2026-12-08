import { useEffect, useRef, useState } from 'react'
import { axisLabel, majorStep, niceStep, type Size } from '../lib/mapMath.ts'
import type { MapView } from '../lib/store.ts'

/** Thickness of the rulers along the top and left edges, in CSS pixels. */
export const RULER_TOP = 26
export const RULER_LEFT = 54

interface Props {
  view: MapView
  /** Size of the whole map area, rulers included. */
  size: Size
  /** Cursor position in world coordinates, marked on the rulers. */
  cursor: { x: number; z: number } | null
  /** Leave the map area see-through, for the biome layer underneath. */
  overBiomes?: boolean
}

function cssColors(element: Element) {
  const style = getComputedStyle(element)
  const read = (name: string) => style.getPropertyValue(name).trim()
  return {
    background: read('--map-bg'),
    grid: read('--map-grid'),
    gridStrong: read('--map-grid-strong'),
    axis: read('--map-axis'),
    biomeGrid: read('--biome-grid'),
    biomeGridStrong: read('--biome-grid-strong'),
    biomeAxis: read('--biome-axis'),
    ruler: read('--ruler-bg'),
    rulerLine: read('--border'),
    label: read('--text-faint'),
    labelStrong: read('--text-dim'),
    accent: read('--accent'),
    mono: read('--font-mono'),
  }
}

/** The coordinate grid and its rulers, drawn on a canvas behind the pins. */
export function MapGrid({ view, size, cursor, overBiomes = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const themeTick = useThemeTick()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width === 0 || size.height === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const colors = cssColors(canvas)
    const mapWidth = size.width - RULER_LEFT
    const mapHeight = size.height - RULER_TOP
    // World → canvas, with the map area starting after the rulers.
    const sx = (x: number) => (x - view.x) * view.k + mapWidth / 2 + RULER_LEFT
    const sy = (z: number) => (z - view.z) * view.k + mapHeight / 2 + RULER_TOP

    if (overBiomes) {
      ctx.clearRect(0, 0, size.width, size.height)
    } else {
      ctx.fillStyle = colors.background
      ctx.fillRect(0, 0, size.width, size.height)
    }

    const step = niceStep(84 / view.k)
    const major = majorStep(step)
    // Grid lines as whole multiples of the step, so labels never drift or show "-0".
    const multiples = (centre: number, extent: number) => {
      const values: number[] = []
      const first = Math.ceil((centre - extent / 2 / view.k) / step)
      const last = Math.floor((centre + extent / 2 / view.k) / step)
      for (let i = first; i <= last; i++) values.push(i * step + 0)
      return values
    }
    const xs = multiples(view.x, mapWidth)
    const zs = multiples(view.z, mapHeight)
    const isMajor = (v: number) => Math.abs(v / major - Math.round(v / major)) < 1e-6

    const line = (x0: number, y0: number, x1: number, y1: number) => {
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.lineTo(x1, y1)
      ctx.stroke()
    }
    // Over the biomes' colours the lines are dark in both themes.
    const [axis, strong, faint] = overBiomes
      ? [colors.biomeAxis, colors.biomeGridStrong, colors.biomeGrid]
      : [colors.axis, colors.gridStrong, colors.grid]
    const strokeFor = (v: number) => (v === 0 ? axis : isMajor(v) ? strong : faint)

    ctx.save()
    ctx.beginPath()
    ctx.rect(RULER_LEFT, RULER_TOP, mapWidth, mapHeight)
    ctx.clip()
    ctx.lineWidth = 1
    for (const x of xs) {
      ctx.strokeStyle = strokeFor(x)
      const px = Math.round(sx(x)) + 0.5
      line(px, RULER_TOP, px, size.height)
    }
    for (const z of zs) {
      ctx.strokeStyle = strokeFor(z)
      const py = Math.round(sy(z)) + 0.5
      line(RULER_LEFT, py, size.width, py)
    }
    ctx.restore()

    // Rulers
    ctx.fillStyle = colors.ruler
    ctx.fillRect(0, 0, size.width, RULER_TOP)
    ctx.fillRect(0, 0, RULER_LEFT, size.height)
    ctx.strokeStyle = colors.rulerLine
    line(0, RULER_TOP + 0.5, size.width, RULER_TOP + 0.5)
    line(RULER_LEFT + 0.5, 0, RULER_LEFT + 0.5, size.height)

    ctx.font = `500 10.5px ${colors.mono}`
    ctx.textBaseline = 'middle'

    ctx.save()
    ctx.beginPath()
    ctx.rect(RULER_LEFT + 1, 0, mapWidth, RULER_TOP)
    ctx.clip()
    ctx.textAlign = 'center'
    for (const x of xs) {
      const px = Math.round(sx(x)) + 0.5
      ctx.strokeStyle = colors.rulerLine
      line(px, RULER_TOP - 5, px, RULER_TOP)
      ctx.fillStyle = isMajor(x) || x === 0 ? colors.labelStrong : colors.label
      ctx.fillText(axisLabel(x), px, RULER_TOP / 2 - 1)
    }
    ctx.restore()

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, RULER_TOP + 1, RULER_LEFT, mapHeight)
    ctx.clip()
    ctx.textAlign = 'right'
    for (const z of zs) {
      const py = Math.round(sy(z)) + 0.5
      ctx.strokeStyle = colors.rulerLine
      line(RULER_LEFT - 5, py, RULER_LEFT, py)
      ctx.fillStyle = isMajor(z) || z === 0 ? colors.labelStrong : colors.label
      ctx.fillText(axisLabel(z), RULER_LEFT - 9, py)
    }
    ctx.restore()

    // Where the cursor is, marked on both rulers.
    if (cursor) {
      ctx.fillStyle = colors.accent
      const px = Math.round(sx(cursor.x))
      const py = Math.round(sy(cursor.z))
      if (px > RULER_LEFT) ctx.fillRect(px - 1, RULER_TOP - 7, 2, 7)
      if (py > RULER_TOP) ctx.fillRect(RULER_LEFT - 7, py - 1, 7, 2)
    }

    // Corner: which way the axes run.
    ctx.fillStyle = colors.ruler
    ctx.fillRect(0, 0, RULER_LEFT, RULER_TOP)
    ctx.strokeStyle = colors.rulerLine
    line(0, RULER_TOP + 0.5, RULER_LEFT, RULER_TOP + 0.5)
    line(RULER_LEFT + 0.5, 0, RULER_LEFT + 0.5, RULER_TOP)
    ctx.fillStyle = colors.label
    ctx.textAlign = 'center'
    ctx.fillText('X → Z ↓', RULER_LEFT / 2, RULER_TOP / 2 - 1)
  }, [view, size, cursor, overBiomes, themeTick])

  return <canvas ref={canvasRef} className="map-grid" aria-hidden="true" />
}

/** Changes whenever the colour scheme flips, so the canvas repaints. */
function useThemeTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setTick((t) => t + 1)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return tick
}
