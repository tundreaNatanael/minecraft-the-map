/**
 * Pixel-level preparation of a Minecraft screenshot for OCR.
 *
 * The coordinate readout sits in the top-left corner as near-white text on a
 * translucent grey plate. Isolating those near-white, colourless pixels and
 * dropping everything else gives Tesseract a clean black-on-white image, which
 * matters a lot for a pixel font it was never trained on.
 *
 * Everything here is pure (no DOM), so the same code runs in the browser and in
 * the Node test harness.
 */

export interface Raster {
  data: Uint8ClampedArray
  width: number
  height: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Share of the screenshot (from the top-left corner) that can hold the readout. */
const REGION_WIDTH = 0.6
const REGION_HEIGHT = 0.5

/** Debug text is drawn at #E0E0E0; allow for JPEG and scaling softness. */
const MIN_BRIGHTNESS = 186
const MAX_CHROMA = 30

/** Width the OCR input is scaled towards, so glyphs land in Tesseract's sweet spot. */
const TARGET_WIDTH = 2400
const MAX_UPSCALE = 4

export function readoutRegion(width: number, height: number): Rect {
  return {
    x: 0,
    y: 0,
    width: Math.max(1, Math.round(width * REGION_WIDTH)),
    height: Math.max(1, Math.round(height * REGION_HEIGHT)),
  }
}

/** How much to enlarge a cropped region of the given width before OCR. */
export function ocrScale(regionWidth: number): number {
  return Math.min(MAX_UPSCALE, Math.max(1, TARGET_WIDTH / regionWidth))
}

/** Turns near-white, colourless pixels black and everything else white, in place. */
export function binarize(raster: Raster): Raster {
  const { data } = raster
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const min = Math.min(r, g, b)
    const max = Math.max(r, g, b)
    const isText = min >= MIN_BRIGHTNESS && max - min <= MAX_CHROMA
    const value = isText ? 0 : 255
    data[i] = value
    data[i + 1] = value
    data[i + 2] = value
    data[i + 3] = 255
  }
  return raster
}
