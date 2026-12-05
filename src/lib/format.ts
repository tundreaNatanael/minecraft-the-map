import type { Coords } from './types.ts'

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Minecraft's "Block" position: coordinates rounded down. */
export function blockOf(coords: Coords): Coords {
  return { x: Math.floor(coords.x), y: Math.floor(coords.y), z: Math.floor(coords.z) }
}

export function formatBlock(value: number): string {
  return whole.format(Math.floor(value))
}

/** "X Y Z" with no separators, ready to paste after /tp. */
export function teleportText(coords: Coords): string {
  const b = blockOf(coords)
  return `${b.x} ${b.y} ${b.z}`
}

export function formatDate(time: number): string {
  return dateFormat.format(time)
}

export function formatDateTime(time: number): string {
  return dateTimeFormat.format(time)
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1000))} kB`
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${whole.format(count)} ${count === 1 ? one : many}`
}

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{2,5}$/i, '')
}
