// Bundles scanner/ into public/scanner/, next to the hand model that is kept in Git.
import {copyFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/scanner')
const wasm = join(dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision')), 'wasm')

await build({
  entryPoints: [join(root, 'scanner/main.ts')], outfile: join(out, 'scanner.js'),
  bundle: true, minify: true, format: 'iife', target: ['chrome100', 'safari16'],
})
copyFileSync(join(root, 'scanner/index.html'), join(out, 'index.html'))
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(join(wasm, file), join(out, file))
