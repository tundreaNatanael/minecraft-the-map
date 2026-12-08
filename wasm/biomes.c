/*
 * The handful of calls the map needs from cubiomes, exported for WebAssembly.
 * Built by scripts/build-biomes.mjs into src/lib/biomes/cubiomes.wasm.
 */
#include <stdint.h>
#include <stdlib.h>

#include "generator.h"
#include "util.h"

#define EXPORT(name) __attribute__((export_name(#name)))

/* Biomes are drawn as seen from above: sampled well over the terrain, so the
 * cave biomes of 1.18+ never show through. */
#define SURFACE_Y 256
#define MAX_TILE 256

static Generator generator;
static int ready;

static int *cache;
static size_t cacheLength;

static char text[64];
static unsigned char colors[256][3];
static unsigned char tile[MAX_TILE * MAX_TILE];

/* Scratch space for passing a version string in. */
EXPORT(bm_text) char *bm_text(void) { return text; }

/* 256 RGB triplets, indexed by biome id. */
EXPORT(bm_colors) unsigned char *bm_colors(void)
{
    initBiomeColors(colors);
    return &colors[0][0];
}

/* The name of a biome in the current version, or NULL if it has none. */
EXPORT(bm_name) const char *bm_name(int id)
{
    return ready ? biome2str(generator.mc, id) : NULL;
}

/* Prepares the generator. The version is read from bm_text(), e.g. "1.20".
 * Returns 0 if cubiomes does not know the version. */
EXPORT(bm_setup) int bm_setup(int flags, int dimension, uint32_t seedLow, uint32_t seedHigh)
{
    int mc = str2mc(text);
    ready = 0;
    if (mc == MC_UNDEF)
        return 0;
    setupGenerator(&generator, mc, (uint32_t)flags);
    applySeed(&generator, dimension, ((uint64_t)seedHigh << 32) | seedLow);
    ready = 1;
    return mc;
}

static int reserve(size_t length)
{
    if (length == 0)
        return 0;
    if (length > cacheLength)
    {
        free(cache);
        cache = (int *)malloc(length * sizeof(int));
        cacheLength = cache ? length : 0;
    }
    return cache != NULL;
}

/*
 * Fills a size × size tile of biome ids, one byte each, and returns it.
 * Cells are `scale` blocks wide (1, 4, 16, 64 or 256); (x, z) is the first
 * cell in units of `scale`, and only every `stride`-th cell is sampled, which
 * is how the map zooms out further than cubiomes' largest scale.
 * Returns NULL on failure.
 */
EXPORT(bm_tile) unsigned char *bm_tile(int scale, int x, int z, int size, int stride)
{
    int y = scale == 1 ? SURFACE_Y : SURFACE_Y >> 2;
    int i, j;

    if (!ready || size < 1 || size > MAX_TILE || stride < 1)
        return NULL;

    if (stride == 1)
    {
        Range r = {scale, x, z, size, size, y, 1};
        if (!reserve(getMinCacheSize(&generator, scale, size, 1, size)))
            return NULL;
        if (genBiomes(&generator, cache, r))
            return NULL;
        for (i = 0; i < size * size; i++)
            tile[i] = (unsigned char)cache[i];
        return tile;
    }

    if (!reserve(getMinCacheSize(&generator, scale, 1, 1, 1)))
        return NULL;
    for (j = 0; j < size; j++)
    {
        for (i = 0; i < size; i++)
        {
            Range r = {scale, x + i * stride, z + j * stride, 1, 1, y, 1};
            if (genBiomes(&generator, cache, r))
                return NULL;
            tile[j * size + i] = (unsigned char)cache[0];
        }
    }
    return tile;
}
