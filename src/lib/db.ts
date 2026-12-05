/**
 * Everything is kept in the browser's IndexedDB: the screenshot records, the
 * original files and small thumbnails. Nothing leaves the device.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Shot } from './types.ts'

interface Schema extends DBSchema {
  shots: { key: string; value: Shot }
  originals: { key: string; value: Blob }
  thumbs: { key: string; value: Blob }
}

let dbPromise: Promise<IDBPDatabase<Schema>> | undefined

function db() {
  dbPromise ??= openDB<Schema>('minecraft-the-map', 1, {
    upgrade(database) {
      database.createObjectStore('shots', { keyPath: 'id' })
      database.createObjectStore('originals')
      database.createObjectStore('thumbs')
    },
  })
  return dbPromise
}

export async function loadLibrary(): Promise<{ shots: Shot[]; thumbs: Map<string, Blob> }> {
  const database = await db()
  const tx = database.transaction(['shots', 'thumbs'])
  const [shots, keys, blobs] = await Promise.all([
    tx.objectStore('shots').getAll(),
    tx.objectStore('thumbs').getAllKeys(),
    tx.objectStore('thumbs').getAll(),
  ])
  await tx.done
  return { shots, thumbs: new Map(keys.map((key, i) => [key, blobs[i]])) }
}

export async function addShot(shot: Shot, original: Blob, thumb: Blob): Promise<void> {
  const database = await db()
  const tx = database.transaction(['shots', 'originals', 'thumbs'], 'readwrite')
  await Promise.all([
    tx.objectStore('shots').put(shot),
    tx.objectStore('originals').put(original, shot.id),
    tx.objectStore('thumbs').put(thumb, shot.id),
    tx.done,
  ])
}

export async function putShot(shot: Shot): Promise<void> {
  await (await db()).put('shots', shot)
}

export async function getOriginal(id: string): Promise<Blob | undefined> {
  return (await db()).get('originals', id)
}

export async function deleteShot(id: string): Promise<void> {
  const database = await db()
  const tx = database.transaction(['shots', 'originals', 'thumbs'], 'readwrite')
  await Promise.all([
    tx.objectStore('shots').delete(id),
    tx.objectStore('originals').delete(id),
    tx.objectStore('thumbs').delete(id),
    tx.done,
  ])
}

/** Ask the browser not to evict the library when disk space runs low. */
export function requestPersistence(): void {
  void navigator.storage?.persist?.().catch(() => undefined)
}
