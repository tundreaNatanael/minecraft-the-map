/**
 * Runs cubiomes (compiled to WebAssembly, see scripts/build-biomes.mjs) off
 * the main thread and answers requests for tiles of biomes.
 */
import wasmUrl from './cubiomes.wasm?url'
import { TILE_CELLS, type BiomeRequest, type BiomeResponse } from './protocol.ts'
import type { BiomeWorld } from './world.ts'

interface Cubiomes {
  memory: WebAssembly.Memory
  _initialize?: () => void
  bm_text: () => number
  bm_colors: () => number
  bm_name: (id: number) => number
  bm_setup: (flags: number, dimension: number, seedLow: number, seedHigh: number) => number
  bm_tile: (scale: number, x: number, z: number, size: number, stride: number) => number
}

interface Engine {
  api: Cubiomes
  /** Biome id → packed RGBA, in the byte order of an ImageData buffer. */
  palette: Uint32Array
  worldKey: string | null
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<BiomeRequest>) => void) | null
  postMessage: (message: BiomeResponse, transfer?: Transferable[]) => void
}

let enginePromise: Promise<Engine> | undefined

async function start(): Promise<Engine> {
  const module = await WebAssembly.compileStreaming(fetch(wasmUrl))
  // The C library's error paths can print; nothing here has anywhere to print to.
  const imports: WebAssembly.Imports = {}
  for (const { module: namespace, name } of WebAssembly.Module.imports(module)) {
    ;(imports[namespace] ??= {})[name] = () => 52 // ENOSYS
  }
  const instance = await WebAssembly.instantiate(module, imports)
  const api = instance.exports as unknown as Cubiomes
  api._initialize?.()

  const colors = new Uint8Array(api.memory.buffer, api.bm_colors(), 256 * 3)
  const palette = new Uint32Array(256)
  const bytes = new Uint8Array(palette.buffer)
  for (let id = 0; id < 256; id++) {
    bytes.set([colors[id * 3], colors[id * 3 + 1], colors[id * 3 + 2], 255], id * 4)
  }
  return { api, palette, worldKey: null }
}

function selectWorld(engine: Engine, world: BiomeWorld) {
  if (engine.worldKey === world.key) return
  engine.worldKey = null
  const { api } = engine
  const text = new TextEncoder().encode(world.version)
  const memory = new Uint8Array(api.memory.buffer)
  const at = api.bm_text()
  memory.set(text, at)
  memory[at + text.length] = 0
  if (!api.bm_setup(world.flags, world.dimension, world.seedLow, world.seedHigh)) {
    throw new Error(`Unknown version ${world.version}`)
  }
  engine.worldKey = world.key
}

function readString(memory: Uint8Array, at: number): string | null {
  if (at === 0) return null
  let end = at
  while (memory[end] !== 0) end++
  return new TextDecoder().decode(memory.subarray(at, end))
}

async function answer(request: BiomeRequest): Promise<[BiomeResponse, Transferable[]]> {
  const engine = await (enginePromise ??= start())
  selectWorld(engine, request.world)
  const { api, palette } = engine

  if (request.kind === 'names') {
    const names: Array<string | null> = []
    for (let id = 0; id < 256; id++) {
      names.push(readString(new Uint8Array(api.memory.buffer), api.bm_name(id)))
    }
    return [{ id: request.id, kind: 'names', names }, []]
  }

  const at = api.bm_tile(request.scale, request.x, request.z, TILE_CELLS, request.stride)
  if (at === 0) throw new Error('Biome generation failed')
  // Copy out of the module's memory: the next tile overwrites it.
  const ids = new Uint8Array(api.memory.buffer, at, TILE_CELLS * TILE_CELLS).slice()
  const pixels = new Uint8ClampedArray(ids.length * 4)
  const packed = new Uint32Array(pixels.buffer)
  for (let i = 0; i < ids.length; i++) packed[i] = palette[ids[i]]
  return [{ id: request.id, kind: 'tile', ids, pixels }, [ids.buffer, pixels.buffer]]
}

scope.onmessage = (event) => {
  const request = event.data
  answer(request).then(
    ([response, transfer]) => scope.postMessage(response, transfer),
    (error: unknown) => {
      scope.postMessage({ id: request.id, kind: 'error', message: error instanceof Error ? error.message : String(error) })
    },
  )
}
