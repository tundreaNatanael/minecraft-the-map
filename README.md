# Minecraft the Map

Drop in Minecraft screenshots and see where they were taken. The app reads the
`XYZ` coordinates from the debug text in the corner of each screenshot and pins
it on a scaled coordinate map of your world. Screenshots without coordinates are
simply kept in the library.

Everything runs in the browser. There is no backend: images, thumbnails and
coordinates are stored in IndexedDB on your device, and nothing is uploaded.

## Running it

```bash
npm install
npm run dev
```

`npm run build` produces a static site in `dist/` that can be hosted anywhere.

## The two screens

- **Map** — a top-down grid of the world (X runs east, Z runs south, like an
  in-game map). One tab per dimension. Drag to pan, scroll or pinch to zoom,
  `F` to fit everything. Nearby screenshots merge into a numbered cluster.
- **Library** — every screenshot, with filters for those on the map, those
  without coordinates, and readings that could not be double-checked. Open one
  to rename it, correct or type in coordinates, change its dimension, or delete it.

Add screenshots with the button, by dropping files anywhere on the window, or
by pasting from the clipboard. Each new screenshot opens a dialog asking for a
title (required) and a description (optional) before it is saved; "Don't add"
discards it instead.

## How coordinates are read

The debug readout looks like this:

```
XYZ: -2035.446 / 66.00000 / 5876.969
Block: -2036 66 5876
minecraft:overworld FC: 0
```

1. **Pixel-font reader** (`src/lib/glyphs.ts`). Minecraft draws this text with a
   fixed bitmap font on a regular pixel grid, so it can be read exactly: find
   the text lines, recover the grid, shrink each glyph back to its original
   few-pixel bitmap and look it up in a table (`src/lib/mcfont.ts`). This takes
   a few tens of milliseconds per screenshot.
2. **Tesseract fallback** (`src/lib/ocr.ts`). If text is found but does not read
   cleanly — a resource pack with a different font, for example — the corner is
   handed to [tesseract.js](https://github.com/naptha/tesseract.js). Its worker,
   WebAssembly core and English model are copied into `public/ocr` at
   dev/build time, so this also runs fully offline.
3. **Cross-check** (`src/lib/parse.ts`). The `Block` line repeats the position
   in whole numbers. A reading only counts as verified when `floor(XYZ)` equals
   `Block`; anything else is flagged "to check" in the library.

Screenshots at their original resolution read reliably, including after heavy
JPEG compression. Screenshots that were resized to an odd size (a chat app
shrinking a 4K capture, say) often cannot be read; those land in the library
without coordinates and can be filled in by hand.

## Scripts

- `npm run test:reader -- <folder>` runs the reader over a folder of
  screenshots, plus resized and recompressed variants of each, and prints what
  it finds.
- `node scripts/learn-glyphs.mjs <truth.json>` rebuilds the font table from
  screenshots whose debug text is known. Use it to teach the reader characters
  it has not seen yet.
