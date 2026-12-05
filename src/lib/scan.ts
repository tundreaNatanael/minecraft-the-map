/**
 * Browser side of the coordinate reader: decodes a screenshot, crops the corner
 * that holds the debug readout, and runs the readers over it.
 */
import { readPixelText, toWhiteness } from './glyphs.ts'
import { recognizeText } from './ocr.ts'
import { parseReadout, type ParsedReadout } from './parse.ts'
import { binarize, ocrScale, readoutRegion } from './preprocess.ts'
import type { CoordSource } from './types.ts'

export interface ScanResult {
  readout?: ParsedReadout
  source?: CoordSource
}

const THUMB_WIDTH = 640

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode image'))), type, quality)
  })
}

export async function makeThumbnail(bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, THUMB_WIDTH / bitmap.width)
  const canvas = canvasOf(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return toBlob(canvas, 'image/jpeg', 0.82)
}

export async function scanBitmap(bitmap: ImageBitmap): Promise<ScanResult> {
  const region = readoutRegion(bitmap.width, bitmap.height)
  const canvas = canvasOf(region.width, region.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, region.x, region.y, region.width, region.height, 0, 0, region.width, region.height)
  const pixels = ctx.getImageData(0, 0, region.width, region.height)

  // 1. Exact reader for Minecraft's own font.
  const lines = readPixelText(toWhiteness(pixels))
  const exact = parseReadout(lines.join('\n'))
  if (exact?.verified) return { readout: exact, source: 'pixel-font' }

  // 2. Nothing that looks like a row of text: a screenshot without a readout.
  if (lines.length === 0) return {}

  // 3. Text is there but did not read cleanly — let Tesseract have a go.
  let general: ParsedReadout | undefined
  try {
    binarize(pixels)
    ctx.putImageData(pixels, 0, 0)
    const scale = ocrScale(region.width)
    const scaled = canvasOf(Math.round(region.width * scale), Math.round(region.height * scale))
    const scaledCtx = scaled.getContext('2d')!
    scaledCtx.imageSmoothingQuality = 'high'
    scaledCtx.drawImage(canvas, 0, 0, scaled.width, scaled.height)
    general = parseReadout(await recognizeText(scaled))
  } catch (error) {
    console.warn('OCR fallback failed', error)
  }

  if (general?.verified) return { readout: general, source: 'ocr' }
  if (exact) return { readout: exact, source: 'pixel-font' }
  if (general) return { readout: general, source: 'ocr' }
  return {}
}

export async function hashFile(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
