// A small static server for the built browser edition. No dependencies, local only.
import {createReadStream, existsSync, statSync} from 'node:fs'
import {createServer} from 'node:http'
import {extname, join, normalize, resolve} from 'node:path'

const root = resolve(process.argv[2] ?? 'dist')
const port = Number(process.env.PORT ?? 4173)
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
}

createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname))
  let file = join(root, path)
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (!file.startsWith(root) || !existsSync(file)) return response.writeHead(404).end('Not found')
  response.writeHead(200, {'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream'})
  createReadStream(file).pipe(response)
}).listen(port, '127.0.0.1', () => console.log(`Airclasp is ready: http://localhost:${port}`))
