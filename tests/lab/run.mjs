// node tests/lab/run.mjs [task,task]: real tasks with the real AI on a hidden Windows desktop. Needs the keys in .env.local.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'rolldown'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
// Inside node_modules, so that the built files find koffi.
const out = join(root, 'node_modules/.cache/buddy-lab')
for (const name of ['server', 'tasks']) {
  await build({
    input: join(here, `${name}.ts`),
    platform: 'node',
    external: ['koffi'],
    resolve: { alias: { '@shared': join(root, 'src/shared') } },
    output: { file: join(out, `${name}.mjs`), format: 'esm', codeSplitting: false },
  })
}
const { status } = spawnSync(process.execPath, ['--no-warnings', join(out, 'tasks.mjs'), root, ...process.argv.slice(2)], { stdio: 'inherit' })
process.exit(status ?? 1)
