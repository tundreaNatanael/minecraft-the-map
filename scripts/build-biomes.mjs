// Rebuilds src/lib/biomes/cubiomes.wasm: the cubiomes biome generator
// (https://github.com/Cubitect/cubiomes, MIT) plus the small wrapper in
// wasm/biomes.c, compiled to WebAssembly.
//
// The result is committed, so this only needs running to pick up a newer
// cubiomes. The compiler is itself a WebAssembly build of clang, so nothing
// has to be installed on the system:
//
//   npm install --no-save @yowasp/clang
//   node scripts/build-biomes.mjs [path/to/cubiomes]
//
// Without a path, cubiomes is cloned at the commit pinned below.
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CUBIOMES_REPO = 'https://github.com/Cubitect/cubiomes.git'
const CUBIOMES_COMMIT = 'e61f90580cbdd883214a8054670dacae655e59c0'
const SOURCES = ['noise.c', 'biomes.c', 'layers.c', 'biomenoise.c', 'generator.c', 'finders.c', 'util.c']

const root = fileURLToPath(new URL('..', import.meta.url))
const output = join(root, 'src/lib/biomes/cubiomes.wasm')

let runClang
try {
  ;({ runClang } = await import('@yowasp/clang'))
} catch {
  console.error('The compiler is missing. Run: npm install --no-save @yowasp/clang')
  process.exit(1)
}

let source = process.argv[2]
let cloned
if (!source) {
  cloned = source = await mkdtemp(join(tmpdir(), 'cubiomes-'))
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { stdio: 'inherit' })
  git('init', '--quiet')
  git('fetch', '--quiet', '--depth', '1', CUBIOMES_REPO, CUBIOMES_COMMIT)
  git('checkout', '--quiet', 'FETCH_HEAD')
}

/** Every .c and .h file under `dir`, as the nested object the compiler takes. */
async function sourceTree(dir) {
  const tree = {}
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      const children = await sourceTree(path)
      if (Object.keys(children).length > 0) tree[entry.name] = children
    } else if (/\.[ch]$/.test(entry.name)) {
      tree[entry.name] = await readFile(path)
    }
  }
  return tree
}

try {
  const files = await sourceTree(source)
  files['mapbiomes.c'] = await readFile(join(root, 'wasm/biomes.c'))

  const result = await runClang(
    [
      'clang',
      '--target=wasm32-wasip1',
      '-O2',
      // A library with exports rather than a program with main().
      '-mexec-model=reactor',
      '-Wl,--strip-all',
      // The default 64 KiB stack is tight for the layered (pre-1.18) generators.
      '-Wl,-z,stack-size=1048576',
      '-o',
      'cubiomes.wasm',
      'mapbiomes.c',
      ...SOURCES,
    ],
    files,
  )
  await writeFile(output, result['cubiomes.wasm'])
  console.log(`Wrote ${output} (${Math.round(result['cubiomes.wasm'].length / 1024)} KiB)`)
} finally {
  if (cloned) await rm(cloned, { recursive: true, force: true })
}
