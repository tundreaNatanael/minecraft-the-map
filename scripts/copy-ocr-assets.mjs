// Copies the Tesseract worker, WebAssembly core and English model into
// public/ocr so the app never has to fetch them from a CDN — everything the
// OCR fallback needs is served from the app's own origin.
import { cp, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = new URL('..', import.meta.url)
const from = (p) => fileURLToPath(new URL(`node_modules/${p}`, root))
const out = fileURLToPath(new URL('public/ocr/', root))

await mkdir(out, { recursive: true })

const files = [
  'tesseract.js/dist/worker.min.js',
  'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
]
for (const file of files) await cp(from(file), out + file.split('/').pop())
console.log(`Copied ${files.length} OCR assets to public/ocr`)
