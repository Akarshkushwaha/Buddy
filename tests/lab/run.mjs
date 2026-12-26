// node tests/lab/run.mjs [task,task]: real tasks with the real AI on a hidden Windows desktop. Needs the keys in .env.local.
// node tests/lab/run.mjs sarvam [hi,ta|all] [folder]: Sarvam's voice, ears and model in every language. A folder keeps the sounds.
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'rolldown'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
// Inside node_modules, so that the built files find koffi.
const out = join(root, 'node_modules/.cache/buddy-lab')
const [first, ...rest] = process.argv.slice(2)
const sarvam = first === 'sarvam'
/** Only Electron's build knows these paths, and nothing here uses them. */
const noPaths = {
  name: 'no-paths',
  resolveId: (id) => (id.endsWith('?modulePath') ? '\0no-path' : null),
  load: (id) => (id === '\0no-path' ? "export default ''" : null),
}
for (const name of sarvam ? ['sarvam'] : ['server', 'tasks']) {
  await build({
    input: join(here, `${name}.ts`),
    platform: 'node',
    external: ['koffi'],
    plugins: [noPaths],
    resolve: { alias: { '@shared': join(root, 'src/shared') } },
    output: { file: join(out, `${name}.mjs`), format: 'esm', codeSplitting: false },
  })
}
const { status } = spawnSync(process.execPath, ['--no-warnings', join(out, `${sarvam ? 'sarvam' : 'tasks'}.mjs`), root, ...(sarvam ? rest : process.argv.slice(2))], { stdio: 'inherit' })
process.exit(status ?? 1)
