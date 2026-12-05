/**
 * General-purpose OCR fallback (Tesseract, compiled to WebAssembly).
 *
 * Only used when the pixel-font reader sees text but cannot make sense of it —
 * for example with a resource pack that swaps the font. The engine, its worker
 * and the English model are served from this app's own /ocr folder, and the
 * whole module is loaded on first use, so it costs nothing until it is needed.
 */
import type { Worker } from 'tesseract.js'

let workerPromise: Promise<Worker> | undefined

function assetUrl(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}ocr/${path}`, window.location.href).href
}

async function startWorker(): Promise<Worker> {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: assetUrl('worker.min.js'),
    corePath: assetUrl(''),
    langPath: assetUrl(''),
    gzip: true,
  })
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    preserve_interword_spaces: '1',
  })
  return worker
}

export async function recognizeText(image: HTMLCanvasElement): Promise<string> {
  workerPromise ??= startWorker()
  try {
    const worker = await workerPromise
    const { data } = await worker.recognize(image)
    return data.text
  } catch (error) {
    // Let a later screenshot try again rather than caching a broken worker.
    workerPromise = undefined
    throw error
  }
}
