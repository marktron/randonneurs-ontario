// Builds the standalone try-it page into an output folder:
//   node scripts/finish-validator/demo-page/build.mjs <out-dir> [<data-dir>]
// The validator is bundled, unminified, from the same source the site uses.
// The data folder is what build-events.ts writes (events.json and routes/,
// default .finish-check-data): copied beside the page when it is there, so
// the page offers the club's real events. Without it the page has its two
// invented examples only.
import { existsSync } from 'node:fs'
import { cp, mkdir, rm } from 'node:fs/promises'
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

const data = path.resolve(process.argv[3] ?? path.join(root, '.finish-check-data'))
// Never leave an older build's events beside a page built without them.
await rm(path.join(out, 'events.json'), { force: true })
await rm(path.join(out, 'routes'), { recursive: true, force: true })
const withData = existsSync(path.join(data, 'events.json')) && existsSync(path.join(data, 'routes'))
if (withData) {
  await cp(path.join(data, 'events.json'), path.join(out, 'events.json'))
  await cp(path.join(data, 'routes'), path.join(out, 'routes'), { recursive: true })
}
console.log(`Built ${out} ${withData ? `with the events in ${data}` : 'without real events'}`)
