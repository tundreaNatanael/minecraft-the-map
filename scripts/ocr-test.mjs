// Runs the app's coordinate reader over a folder of screenshots and prints what
// it finds, including resized / recompressed variants of each image.
//
//   node scripts/ocr-test.mjs <folder>
//
// Uses the same reader code as the browser, with sharp standing in for the canvas.
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { readPixelText, toWhiteness } from '../src/lib/glyphs.ts'
import { parseReadout } from '../src/lib/parse.ts'
import { readoutRegion } from '../src/lib/preprocess.ts'

const folder = process.argv[2]
if (!folder) {
  console.error('usage: node scripts/ocr-test.mjs <folder>')
  process.exit(1)
}

async function read(image) {
  const { data, info } = await image.removeAlpha().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const region = readoutRegion(info.width, info.height)
  const cropped = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left: region.x, top: region.y, width: region.width, height: region.height })
    .raw()
    .toBuffer()
  const started = performance.now()
  const lines = readPixelText(
    toWhiteness({
      data: new Uint8ClampedArray(cropped.buffer, cropped.byteOffset, cropped.byteLength),
      width: region.width,
      height: region.height,
    }),
  )
  return { lines, parsed: parseReadout(lines.join('\n')), ms: Math.round(performance.now() - started) }
}

const variants = {
  original: (f) => sharp(f),
  'half size': (f) => sharp(f).resize({ width: 2048, kernel: 'nearest' }),
  'quarter size': (f) => sharp(f).resize({ width: 1024, kernel: 'nearest' }),
  '1600px (uneven scale)': (f) => sharp(f).resize({ width: 1600 }),
  'jpeg q50': async (f) => sharp(await sharp(f).jpeg({ quality: 50 }).toBuffer()),
  'jpeg q30': async (f) => sharp(await sharp(f).jpeg({ quality: 30 }).toBuffer()),
  '1600px jpeg q75': async (f) => sharp(await sharp(f).resize({ width: 1600 }).jpeg({ quality: 75 }).toBuffer()),
  '2000px': (f) => sharp(f).resize({ width: 2000 }),
  '1280px': (f) => sharp(f).resize({ width: 1280 }),
  'no readout (bottom half)': async (f) => {
    const meta = await sharp(f).metadata()
    return sharp(await sharp(f).extract({ left: 0, top: meta.height / 2, width: meta.width, height: meta.height / 2 }).toBuffer())
  },
}

const files = (await readdir(folder)).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort()

for (const file of files) {
  console.log(`\n── ${file}`)
  for (const [name, make] of Object.entries(variants)) {
    const { lines, parsed, ms } = await read(await make(path.join(folder, file)))
    const summary = parsed
      ? `${parsed.coords.x} / ${parsed.coords.y} / ${parsed.coords.z}  ${parsed.dimension ?? '?'}  ${parsed.verified ? 'verified' : 'UNVERIFIED'}`
      : 'nothing found'
    console.log(`   ${name.padEnd(26)} ${summary}  (${ms}ms)`)
    if (name === 'original') lines.forEach((l) => console.log(`      │ ${l}`))
    else if (!parsed && !name.startsWith('no readout')) lines.forEach((l) => console.log(`      │ ${l}`))
  }
}
