/**
 * App state: the screenshot library, the import queue, and the bits of UI
 * state that should survive switching between the Map and Library screens.
 */
import { create } from 'zustand'
import { DEFAULT_WORLD, type WorldSettings } from './biomes/world.ts'
import * as db from './db.ts'
import { plural, stripExtension } from './format.ts'
import { hashFile, makeThumbnail, scanBitmap, type ScanResult } from './scan.ts'
import { dimensionOf, type Dimension, type Shot } from './types.ts'

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'success' | 'error'
  action?: { label: string; to: string }
}

export interface MapView {
  /** World coordinates at the centre of the viewport. */
  x: number
  z: number
  /** Screen pixels per block. */
  k: number
  /** True while the view is still the automatic "fit everything" framing. */
  auto: boolean
}

interface State {
  ready: boolean
  shots: Shot[]
  /** Object URLs for thumbnails, by shot id. */
  thumbs: Record<string, string>
  progress: { done: number; total: number } | null
  toasts: Toast[]

  openShotId: string | null
  dimension: Dimension
  views: Partial<Record<Dimension, MapView>>
  selectedId: string | null
  /** Set by "Show on map": the map flies to this shot when it next renders. */
  focusId: string | null
  /** The seed and version the biomes behind the map are generated from. */
  world: WorldSettings

  init: () => Promise<void>
  addFiles: (files: File[]) => void
  updateShot: (id: string, patch: Partial<Shot>) => void
  removeShot: (id: string) => Promise<void>
  rescan: (id: string) => Promise<void>

  openShot: (id: string | null) => void
  setDimension: (dimension: Dimension) => void
  setView: (dimension: Dimension, view: MapView) => void
  select: (id: string | null) => void
  focusOnMap: (id: string) => void
  clearFocus: () => void
  setWorld: (patch: Partial<WorldSettings>) => void
  dismissToast: (id: number) => void
}

const WORLD_KEY = 'minecraft-the-map:world'

/** The seed is a small setting rather than library data, so it lives in localStorage. */
function loadWorld(): WorldSettings {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(WORLD_KEY) ?? 'null')
    if (saved && typeof saved === 'object') return { ...DEFAULT_WORLD, ...saved }
  } catch {
    /* storage unavailable or not ours */
  }
  return DEFAULT_WORLD
}

const IMAGE_FILE = /\.(png|jpe?g|webp|avif|gif|bmp)$/i
let nextToastId = 1
/** Imports run one at a time so a big drop does not decode everything at once. */
let queue: Promise<void> = Promise.resolve()

function applyScan(shot: Shot, result: ScanResult): Shot {
  const { readout, source } = result
  return {
    ...shot,
    status: 'done',
    coords: readout?.coords,
    dimension: readout ? (readout.dimension ?? 'overworld') : undefined,
    source: readout ? source : undefined,
    verified: readout ? readout.verified : undefined,
  }
}

export const useLibrary = create<State>()((set, get) => {
  const toast = (text: string, tone: Toast['tone'] = 'info', action?: Toast['action']) => {
    const id = nextToastId++
    set((s) => ({ toasts: [...s.toasts, { id, text, tone, action }] }))
    window.setTimeout(() => get().dismissToast(id), 7000)
  }

  const replaceShot = (shot: Shot) => {
    set((s) => ({ shots: s.shots.map((existing) => (existing.id === shot.id ? shot : existing)) }))
    void db.putShot(shot)
  }

  const scanStored = async (shot: Shot) => {
    const original = await db.getOriginal(shot.id)
    if (!original) return replaceShot({ ...shot, status: 'done' })
    const bitmap = await createImageBitmap(original)
    try {
      const current = get().shots.find((s) => s.id === shot.id) ?? shot
      replaceShot(applyScan(current, await scanBitmap(bitmap)))
    } finally {
      bitmap.close()
    }
  }

  type Outcome = 'located' | 'unlocated' | 'duplicate' | 'failed'

  const importFile = async (file: File): Promise<Outcome> => {
    const id = await hashFile(file)
    if (get().shots.some((s) => s.id === id)) return 'duplicate'

    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(file)
    } catch {
      return 'failed'
    }

    try {
      const thumb = await makeThumbnail(bitmap)
      const shot: Shot = {
        id,
        name: stripExtension(file.name),
        fileName: file.name,
        addedAt: Date.now(),
        takenAt: file.lastModified || Date.now(),
        width: bitmap.width,
        height: bitmap.height,
        bytes: file.size,
        status: 'scanning',
        pendingDetails: true,
      }
      // Show the card straight away; the coordinates fill in when the scan ends.
      await db.addShot(shot, file, thumb)
      set((s) => ({
        shots: [...s.shots, shot],
        thumbs: { ...s.thumbs, [id]: URL.createObjectURL(thumb) },
      }))

      const result = await scanBitmap(bitmap)
      // The title dialog may have been filled in (or the shot discarded) while this ran.
      const current = get().shots.find((s) => s.id === id)
      if (current) replaceShot(applyScan(current, result))
      return result.readout ? 'located' : 'unlocated'
    } finally {
      bitmap.close()
    }
  }

  const runBatch = async (files: File[]) => {
    const counts: Record<Outcome, number> = { located: 0, unlocated: 0, duplicate: 0, failed: 0 }
    for (const file of files) {
      try {
        counts[await importFile(file)]++
      } catch (error) {
        console.error('Import failed', file.name, error)
        counts.failed++
      }
      set((s) => {
        if (!s.progress) return {}
        const done = s.progress.done + 1
        return { progress: done >= s.progress.total ? null : { ...s.progress, done } }
      })
    }

    const added = counts.located + counts.unlocated
    const parts: string[] = []
    if (added > 0) {
      parts.push(`Added ${plural(added, 'screenshot')}`)
      if (counts.located > 0) parts.push(`${counts.located} placed on the map`)
      if (counts.unlocated > 0) parts.push(`${counts.unlocated} without coordinates`)
    }
    if (counts.duplicate > 0) parts.push(`${counts.duplicate} already in the library`)
    if (counts.failed > 0) parts.push(`${counts.failed} could not be opened`)
    if (parts.length === 0) return
    toast(
      parts.join(' · '),
      added > 0 ? 'success' : counts.failed > 0 ? 'error' : 'info',
      counts.located > 0 ? { label: 'View map', to: '/' } : added > 0 ? { label: 'Open library', to: '/library' } : undefined,
    )
  }

  return {
    ready: false,
    shots: [],
    thumbs: {},
    progress: null,
    toasts: [],
    openShotId: null,
    dimension: 'overworld',
    views: {},
    selectedId: null,
    focusId: null,
    world: loadWorld(),

    init: async () => {
      if (get().ready) return
      try {
        const { shots, thumbs } = await db.loadLibrary()
        const urls: Record<string, string> = {}
        for (const [id, blob] of thumbs) urls[id] = URL.createObjectURL(blob)

        // Open on whichever dimension has the most screenshots.
        const tally = new Map<Dimension, number>()
        for (const s of shots) if (s.coords) tally.set(dimensionOf(s), (tally.get(dimensionOf(s)) ?? 0) + 1)
        const busiest = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]

        set({ ready: true, shots, thumbs: urls, dimension: busiest ?? 'overworld' })

        // Finish any scan that was cut short by closing the tab.
        for (const shot of shots.filter((s) => s.status === 'scanning')) {
          queue = queue.then(() => scanStored(shot)).catch((error) => console.error(error))
        }
      } catch (error) {
        console.error('Could not open the library', error)
        set({ ready: true })
        toast('Could not open the saved library in this browser.', 'error')
      }
    },

    addFiles: (files) => {
      const images = files.filter((f) => f.type.startsWith('image/') || IMAGE_FILE.test(f.name))
      if (images.length === 0) {
        if (files.length > 0) toast('Only image files can be added.', 'error')
        return
      }
      db.requestPersistence()
      set((s) => ({
        progress: {
          done: s.progress?.done ?? 0,
          total: (s.progress?.total ?? 0) + images.length,
        },
      }))
      queue = queue.then(() => runBatch(images))
    },

    updateShot: (id, patch) => {
      const shot = get().shots.find((s) => s.id === id)
      if (shot) replaceShot({ ...shot, ...patch })
    },

    removeShot: async (id) => {
      const url = get().thumbs[id]
      set((s) => {
        const thumbs = { ...s.thumbs }
        delete thumbs[id]
        return {
          shots: s.shots.filter((shot) => shot.id !== id),
          thumbs,
          openShotId: s.openShotId === id ? null : s.openShotId,
          selectedId: s.selectedId === id ? null : s.selectedId,
        }
      })
      if (url) URL.revokeObjectURL(url)
      await db.deleteShot(id)
    },

    rescan: async (id) => {
      const shot = get().shots.find((s) => s.id === id)
      if (!shot) return
      replaceShot({ ...shot, status: 'scanning' })
      const run = queue.then(() => scanStored({ ...shot, status: 'scanning' }))
      queue = run.catch((error) => {
        console.error(error)
        const latest = get().shots.find((s) => s.id === id)
        if (latest) replaceShot({ ...latest, status: 'done' })
      })
      await queue
    },

    openShot: (id) => set({ openShotId: id }),
    setDimension: (dimension) => set({ dimension, selectedId: null }),
    setView: (dimension, view) => set((s) => ({ views: { ...s.views, [dimension]: view } })),
    select: (id) => set({ selectedId: id }),
    focusOnMap: (id) => {
      const shot = get().shots.find((s) => s.id === id)
      if (!shot?.coords) return
      set({ focusId: id, dimension: dimensionOf(shot), selectedId: id, openShotId: null })
    },
    clearFocus: () => set({ focusId: null }),
    setWorld: (patch) => {
      const world = { ...get().world, ...patch }
      set({ world })
      try {
        localStorage.setItem(WORLD_KEY, JSON.stringify(world))
      } catch {
        /* storage unavailable: the seed just won't be remembered */
      }
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  }
})
