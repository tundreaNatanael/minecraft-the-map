import { Copy, Check, Maximize, Minus, Plus, ImagePlus, ArrowUpRight, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BiomeLayer, BiomeReadout } from '../components/BiomeLayer.tsx'
import { DimensionSwitch } from '../components/DimensionSwitch.tsx'
import { MapGrid, RULER_LEFT, RULER_TOP } from '../components/MapGrid.tsx'
import { SeedControl } from '../components/SeedControl.tsx'
import { biomeWorld } from '../lib/biomes/world.ts'
import { pickFiles } from '../lib/files.ts'
import { blockOf, formatBlock, plural, teleportText } from '../lib/format.ts'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  cluster,
  fitView,
  niceStep,
  toScreen,
  toWorld,
  zoomAt,
  type Size,
} from '../lib/mapMath.ts'
import { useLibrary, type MapView } from '../lib/store.ts'
import { dimensionLabel, dimensionOf, needsReview, type Shot } from '../lib/types.ts'

const CLUSTER_RADIUS = 26
const DRAG_THRESHOLD = 4

function useElementSize(ref: React.RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function MapScreen() {
  const shots = useLibrary((s) => s.shots)
  const thumbs = useLibrary((s) => s.thumbs)
  const ready = useLibrary((s) => s.ready)
  const dimension = useLibrary((s) => s.dimension)
  const savedView = useLibrary((s) => s.views[s.dimension])
  const selectedId = useLibrary((s) => s.selectedId)
  const focusId = useLibrary((s) => s.focusId)
  const world = useLibrary((s) => s.world)
  const setView = useLibrary((s) => s.setView)
  const setDimension = useLibrary((s) => s.setDimension)
  const select = useLibrary((s) => s.select)
  const openShot = useLibrary((s) => s.openShot)
  const clearFocus = useLibrary((s) => s.clearFocus)

  const frameRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameSize = useElementSize(frameRef)
  const size = useMemo<Size>(
    () => ({
      width: Math.max(0, frameSize.width - RULER_LEFT),
      height: Math.max(0, frameSize.height - RULER_TOP),
    }),
    [frameSize],
  )

  // The biomes behind the grid, once the world's seed is known.
  const biomes = useMemo(() => (world.visible ? biomeWorld(world, dimension) : null), [world, dimension])

  const [cursor, setCursor] = useState<{ x: number; z: number } | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [listOpen, setListOpen] = useState(false)

  const located = useMemo(
    () =>
      shots
        .filter((s) => s.coords && dimensionOf(s) === dimension)
        .sort((a, b) => b.takenAt - a.takenAt),
    [shots, dimension],
  )
  const points = useMemo(
    () => located.map((s) => ({ id: s.id, x: s.coords!.x, z: s.coords!.z })),
    [located],
  )
  const byId = useMemo(() => new Map(located.map((s) => [s.id, s])), [located])
  const unlocated = useMemo(() => shots.filter((s) => !s.coords && s.status === 'done').length, [shots])

  const fitted = useMemo(() => fitView(points, size), [points, size])
  const view = !savedView || savedView.auto ? fitted : savedView

  // Handlers read the latest values through refs so they never go stale mid-drag.
  const viewRef = useRef(view)
  const sizeRef = useRef(size)
  const dimensionRef = useRef(dimension)
  useEffect(() => {
    viewRef.current = view
    sizeRef.current = size
    dimensionRef.current = dimension
  })

  const animation = useRef(0)
  const commit = useCallback(
    (next: MapView) => {
      viewRef.current = next
      setView(dimensionRef.current, next)
    },
    [setView],
  )
  const interact = useCallback(
    (next: MapView) => {
      cancelAnimationFrame(animation.current)
      commit(next)
    },
    [commit],
  )

  const flyTo = useCallback(
    (target: MapView) => {
      cancelAnimationFrame(animation.current)
      if (prefersReducedMotion()) return commit(target)
      const from = viewRef.current
      const started = performance.now()
      const duration = 560
      const tick = (now: number) => {
        const t = Math.min(1, (now - started) / duration)
        const eased = 1 - Math.pow(1 - t, 3)
        const k = Math.exp(Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * eased)
        // Shrink the on-screen distance to the target evenly, whatever the zoom does.
        const remaining = ((1 - eased) * from.k) / k
        commit({
          x: target.x - (target.x - from.x) * remaining,
          z: target.z - (target.z - from.z) * remaining,
          k,
          auto: t === 1 ? target.auto : false,
        })
        if (t < 1) animation.current = requestAnimationFrame(tick)
      }
      animation.current = requestAnimationFrame(tick)
    },
    [commit],
  )
  useEffect(() => () => cancelAnimationFrame(animation.current), [])

  const flyToShot = useCallback(
    (shot: Shot) => {
      if (!shot.coords) return
      flyTo({ x: shot.coords.x, z: shot.coords.z, k: Math.max(viewRef.current.k, 0.75), auto: false })
    },
    [flyTo],
  )

  // "Show on map" from the library or the screenshot dialog.
  useEffect(() => {
    if (!focusId || size.width === 0) return
    const shot = byId.get(focusId)
    if (shot) flyToShot(shot)
    clearFocus()
  }, [focusId, size.width, byId, flyToShot, clearFocus])

  // Wheel must be a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const factor = Math.exp(-delta * (event.ctrlKey ? 0.012 : 0.0018))
      interact(zoomAt(viewRef.current, sizeRef.current, event.clientX - rect.left, event.clientY - rect.top, factor))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [interact])

  // Pointer handling: one finger / mouse drags, two fingers pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ startX: number; startY: number; moved: boolean; onMap: boolean } | null>(null)

  const localPoint = (event: React.PointerEvent) => {
    const rect = viewportRef.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as HTMLElement).closest('[data-map-ui]')) return
    const p = localPoint(event)
    pointers.current.set(event.pointerId, p)
    gesture.current = {
      startX: p.x,
      startY: p.y,
      moved: pointers.current.size > 1,
      onMap: event.target === event.currentTarget,
    }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const p = localPoint(event)
    if (event.pointerType === 'mouse') {
      setCursor(toWorld(viewRef.current, sizeRef.current, p.x, p.y))
    }
    const previous = pointers.current.get(event.pointerId)
    const state = gesture.current
    if (!previous || !state) return

    if (!state.moved) {
      if (Math.hypot(p.x - state.startX, p.y - state.startY) < DRAG_THRESHOLD) return
      state.moved = true
      setDragging(true)
      // Capturing only once a drag starts keeps plain clicks on pins working.
      event.currentTarget.setPointerCapture(event.pointerId)
    }

    const current = viewRef.current
    if (pointers.current.size >= 2) {
      const other = [...pointers.current].find(([id]) => id !== event.pointerId)![1]
      const before = Math.hypot(previous.x - other.x, previous.y - other.y)
      const after = Math.hypot(p.x - other.x, p.y - other.y)
      const midX = (p.x + other.x) / 2
      const midY = (p.y + other.y) / 2
      const zoomed = zoomAt(current, sizeRef.current, midX, midY, before > 0 ? after / before : 1)
      interact({
        ...zoomed,
        x: zoomed.x - (p.x - previous.x) / 2 / zoomed.k,
        z: zoomed.z - (p.y - previous.y) / 2 / zoomed.k,
      })
    } else {
      interact({
        ...current,
        x: current.x - (p.x - previous.x) / current.k,
        z: current.z - (p.y - previous.y) / current.k,
        auto: false,
      })
    }
    pointers.current.set(event.pointerId, p)
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current
    pointers.current.delete(event.pointerId)
    if (pointers.current.size > 0) return
    gesture.current = null
    setDragging(false)
    // A plain click on empty map clears the selection.
    if (state && !state.moved && state.onMap) select(null)
  }

  const zoomBy = (factor: number) => {
    const s = sizeRef.current
    const current = viewRef.current
    const target = zoomAt(current, s, s.width / 2, s.height / 2, factor)
    flyTo(target)
  }
  const fit = () => flyTo(fitView(points, sizeRef.current))

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    const current = viewRef.current
    const pan = 90 / current.k
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-pan, 0],
      ArrowRight: [pan, 0],
      ArrowUp: [0, -pan],
      ArrowDown: [0, pan],
    }
    if (event.key in moves) {
      const [dx, dz] = moves[event.key]
      interact({ ...current, x: current.x + dx, z: current.z + dz, auto: false })
    } else if (event.key === '+' || event.key === '=') zoomBy(1.6)
    else if (event.key === '-' || event.key === '_') zoomBy(1 / 1.6)
    else if (event.key === '0' || event.key.toLowerCase() === 'f') fit()
    else if (event.key === 'Escape') select(null)
    else return
    event.preventDefault()
  }

  const clusters = useMemo(() => cluster(points, view.k, CLUSTER_RADIUS), [points, view.k])
  const selected = selectedId ? byId.get(selectedId) : undefined

  const counts = useMemo(() => {
    const tally: Record<string, number> = {}
    for (const s of shots) if (s.coords) tally[dimensionOf(s)] = (tally[dimensionOf(s)] ?? 0) + 1
    return tally
  }, [shots])

  const scaleBlocks = niceStep(72 / view.k)
  const readout = cursor ?? { x: view.x, z: view.z }

  return (
    <div className={`map-screen${listOpen ? ' is-list-open' : ''}`}>
      <div className="map-frame" ref={frameRef}>
        {biomes && <BiomeLayer world={biomes} view={view} size={size} />}
        <MapGrid view={view} size={frameSize} cursor={cursor} overBiomes={biomes !== null} />

        <div
          ref={viewportRef}
          className={`map-viewport${dragging ? ' is-dragging' : ''}`}
          tabIndex={0}
          role="application"
          aria-label={`Map of the ${dimensionLabel(dimension)}. Drag to pan, scroll to zoom, arrow keys to move.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => setCursor(null)}
          onKeyDown={onKeyDown}
        >
          {/* Labels sit in their own layer under the pins, so a label never hides a neighbouring pin. */}
          {size.width > 0 &&
            clusters.map((c) => {
              const shot = c.ids.length === 1 ? byId.get(c.ids[0]) : undefined
              // The selected pin has its preview card instead of a label.
              if (!shot || shot.id === selectedId) return null
              const { left, top } = toScreen(view, size, c.x, c.z)
              if (left < -260 || top < -40 || left > size.width + 40 || top > size.height + 40) return null
              return (
                <div
                  key={shot.id}
                  className={`pin-label${shot.id === hoveredId ? ' is-hot' : ''}`}
                  style={{ transform: `translate(${left}px, ${top}px)` }}
                  aria-hidden="true"
                >
                  <span className="pin-label__box">
                    <span className="pin-label__title">{shot.name}</span>
                    <span className="pin-label__coords">
                      {formatBlock(shot.coords!.x)}, {formatBlock(shot.coords!.z)}
                    </span>
                  </span>
                </div>
              )
            })}

          {size.width > 0 &&
            clusters.map((c) => {
              const { left, top } = toScreen(view, size, c.x, c.z)
              if (left < -40 || top < -40 || left > size.width + 40 || top > size.height + 40) return null
              const style = { transform: `translate(${left}px, ${top}px)` }
              const hot = c.ids.includes(hoveredId ?? '') || c.ids.includes(selectedId ?? '')

              if (c.ids.length > 1) {
                const members = c.ids.map((id) => byId.get(id)!).filter(Boolean)
                return (
                  <button
                    key={c.ids.join('+')}
                    type="button"
                    className={`pin pin--cluster${hot ? ' is-hot' : ''}`}
                    style={style}
                    data-dimension={dimension}
                    aria-label={`${members.length} screenshots close together. Zoom in.`}
                    onClick={() => {
                      const memberPoints = members.map((s) => ({ id: s.id, x: s.coords!.x, z: s.coords!.z }))
                      const target = fitView(memberPoints, sizeRef.current, 24)
                      // Screenshots taken on the very same spot can't be pulled apart by zooming.
                      if (cluster(memberPoints, target.k, CLUSTER_RADIUS).length === 1) select(members[0].id)
                      flyTo({ ...target, auto: false })
                    }}
                  >
                    <span className="pin__count">{members.length}</span>
                  </button>
                )
              }

              const shot = byId.get(c.ids[0])
              if (!shot) return null
              const block = blockOf(shot.coords!)
              return (
                <button
                  key={shot.id}
                  type="button"
                  className={`pin${hot ? ' is-hot' : ''}${shot.id === selectedId ? ' is-selected' : ''}`}
                  style={style}
                  data-dimension={dimension}
                  aria-label={`${shot.name}, X ${block.x}, Z ${block.z}`}
                  onClick={() => select(shot.id === selectedId ? null : shot.id)}
                  onPointerEnter={() => setHoveredId(shot.id)}
                  onPointerLeave={() => setHoveredId(null)}
                >
                  <span className="pin__dot" />
                </button>
              )
            })}

          {selected && size.width > 0 && (
            <PinCard
              shot={selected}
              thumb={thumbs[selected.id]}
              position={toScreen(view, size, selected.coords!.x, selected.coords!.z)}
              size={size}
              onOpen={() => openShot(selected.id)}
              onClose={() => select(null)}
            />
          )}

          <div className="map-ui map-ui--top-left" data-map-ui>
            <DimensionSwitch value={dimension} counts={counts} onChange={setDimension} />
            <SeedControl />
          </div>

          <div className="map-ui map-ui--bottom-left" data-map-ui>
            <div className="readout" aria-live="off">
              <span>
                <b>X</b> {formatBlock(readout.x)}
              </span>
              <span>
                <b>Z</b> {formatBlock(readout.z)}
              </span>
              {biomes && <BiomeReadout x={readout.x} z={readout.z} k={view.k} />}
            </div>
            <div className="scale-bar" style={{ width: scaleBlocks * view.k }}>
              <span>{plural(scaleBlocks, 'block')}</span>
            </div>
          </div>

          <div className="map-ui map-ui--bottom-right" data-map-ui>
            <div className="zoom">
              <button type="button" onClick={() => zoomBy(1.8)} aria-label="Zoom in" disabled={view.k >= MAX_ZOOM}>
                <Plus size={17} />
              </button>
              <button type="button" onClick={() => zoomBy(1 / 1.8)} aria-label="Zoom out" disabled={view.k <= MIN_ZOOM}>
                <Minus size={17} />
              </button>
              <button type="button" onClick={fit} aria-label="Fit all screenshots" title="Fit everything (F)">
                <Maximize size={16} />
              </button>
            </div>
          </div>

          {ready && located.length === 0 && (
            <div className="map-empty" data-map-ui>
              {shots.length === 0 ? (
                <>
                  <h2>Your map is empty</h2>
                  <p>
                    Add Minecraft screenshots that show the coordinates in the top-left corner (press F3). Each one is
                    read on this device and pinned where it was taken.
                  </p>
                  <button type="button" className="button button--primary" onClick={pickFiles}>
                    <ImagePlus size={17} /> Add screenshots
                  </button>
                </>
              ) : (
                <>
                  <h2>Nothing in {dimension === 'the_end' ? 'The End' : `the ${dimensionLabel(dimension)}`} yet</h2>
                  <p>
                    {counts.overworld || counts.the_nether || counts.the_end
                      ? 'Your screenshots with coordinates are in another dimension — switch above.'
                      : 'None of your screenshots have coordinates yet. You can add them by hand in the library.'}
                  </p>
                  <Link className="button" to="/library">
                    Open library
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <aside className="places" aria-label="Places on this map">
        <div className="places__header">
          <h2 className="places__title">Places</h2>
          <span className="places__count">{located.length}</span>
          <button
            type="button"
            className="places__toggle"
            onClick={() => setListOpen((open) => !open)}
            aria-expanded={listOpen}
          >
            {listOpen ? 'Hide' : 'Show'}
          </button>
        </div>
        <div className="places__body">
          {located.length === 0 ? (
            <p className="places__empty">Screenshots with coordinates will be listed here.</p>
          ) : (
            <ul className="places__list">
              {located.map((shot) => (
                <li key={shot.id}>
                  <button
                    type="button"
                    className={`place${shot.id === selectedId ? ' is-selected' : ''}`}
                    onClick={() => {
                      select(shot.id)
                      flyToShot(shot)
                      setListOpen(false)
                    }}
                    onPointerEnter={() => setHoveredId(shot.id)}
                    onPointerLeave={() => setHoveredId(null)}
                  >
                    <img className="place__thumb" src={thumbs[shot.id]} alt="" loading="lazy" />
                    <span className="place__text">
                      <span className="place__name">{shot.name}</span>
                      <span className="place__coords">
                        {formatBlock(shot.coords!.x)}, {formatBlock(shot.coords!.y)}, {formatBlock(shot.coords!.z)}
                        {needsReview(shot) && <span className="place__flag" title="Reading not double-checked">check</span>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {unlocated > 0 && (
            <Link className="places__footer" to="/library?filter=unlocated">
              {plural(unlocated, 'screenshot')} without coordinates
              <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
      </aside>
    </div>
  )
}

interface PinCardProps {
  shot: Shot
  thumb?: string
  position: { left: number; top: number }
  size: Size
  onOpen: () => void
  onClose: () => void
}

/** The preview that opens above (or below) the selected pin. */
function PinCard({ shot, thumb, position, size, onOpen, onClose }: PinCardProps) {
  const [copied, setCopied] = useState(false)
  const block = blockOf(shot.coords!)
  const below = position.top < 250
  const width = 248
  // Keep the card inside the viewport while its arrow stays on the pin.
  const shift = Math.min(Math.max(position.left - width / 2, 10), Math.max(10, size.width - width - 10)) - (position.left - width / 2)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(teleportText(shot.coords!))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div
      className={`pin-card${below ? ' pin-card--below' : ''}`}
      style={{ transform: `translate(${position.left}px, ${position.top}px)` }}
      data-map-ui
    >
      <div className="pin-card__body" style={{ marginLeft: shift, width }}>
        <button type="button" className="pin-card__image" onClick={onOpen} aria-label={`Open ${shot.name}`}>
          {thumb && <img src={thumb} alt="" />}
        </button>
        <button type="button" className="pin-card__close" onClick={onClose} aria-label="Close preview">
          <X size={14} />
        </button>
        <div className="pin-card__text">
          <div className="pin-card__name">{shot.name}</div>
          {shot.description && <p className="pin-card__description">{shot.description}</p>}
          <dl className="coords">
            <div>
              <dt>X</dt>
              <dd>{block.x}</dd>
            </div>
            <div>
              <dt>Y</dt>
              <dd>{block.y}</dd>
            </div>
            <div>
              <dt>Z</dt>
              <dd>{block.z}</dd>
            </div>
          </dl>
          <div className="pin-card__actions">
            <button type="button" className="button button--small" onClick={onOpen}>
              Open
            </button>
            <button type="button" className="button button--small button--quiet" onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
