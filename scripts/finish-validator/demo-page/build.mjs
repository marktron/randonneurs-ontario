// Builds the standalone try-it page into an output folder:
//   node scripts/finish-validator/demo-page/build.mjs <out-dir>
// The validator is bundled, unminified, from the same source the site uses.
import { cp, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'rolldown'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../../..')
const out = path.resolve(process.argv[2] ?? path.join(root, '.finish-check-page'))

await mkdir(out, { recursive: true })
await build({
  input: path.join(here, 'entry.ts'),
  resolve: { alias: { '@': root } },
  output: {
    file: path.join(out, 'validator.js'),
    format: 'iife',
    name: 'FinishValidator',
    minify: false,
  },
})
for (const file of ['index.html', 'app.js']) await cp(path.join(here, file), path.join(out, file))
console.log(`Built ${out}`)
