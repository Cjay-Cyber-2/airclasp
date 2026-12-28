// Turns the SVG masters in ../assets into one module, so web and native draw the same files.
import {readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILES = {
  brand: ['mark', 'glass', 'airclasp-on-dark'],
  ui: ['back', 'history', 'send', 'receive', 'person', 'pending', 'check', 'failed', 'wallet', 'sync', 'lock', 'close', 'scan', 'nearby'],
  illustrations: ['authorize', 'empty-history', 'empty-nearby', 'empty-reserve', 'failed', 'pending', 'settled'],
  motion: ['grab', 'loading', 'scan-guide'],
}
// The app animates these itself, because phones cannot play the animation tags inside SVG files.
const still = svg => svg.replace(/<animate(Transform)?\b[^>]*\/>/g, '')
const art = Object.fromEntries(Object.entries(FILES).flatMap(([folder, names]) => names.map(name =>
  [`${folder}/${name}`, still(readFileSync(join(root, '../assets', folder, `${name}.svg`), 'utf8').trim())])))
writeFileSync(join(root, 'src/ui/art.ts'),
  `// Made by scripts/build-art.mjs. Do not edit.\nexport const art = ${JSON.stringify(art, null, 2)} as const\n`)
