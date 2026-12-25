// Runs the interface in a normal browser, on the real data layer with sample data in memory.
//   npm run preview -- --port 5181   then open http://localhost:5181/index.html#tasks
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The sample day is always seen from the same time, whatever the real clock says.
const [hour = 13, minute = 10] = (process.env.BUDDY_CLOCK ?? '13:10').split(':').map(Number)
const clockOffset = new Date().setHours(hour, minute, 0, 0) - Date.now()
const realNow = Date.now
Date.now = () => realNow() + clockOffset

const bridge: Plugin = {
  name: 'buddy-preview-bridge',
  transformIndexHtml: () => [
    {
      tag: 'script',
      injectTo: 'head-prepend',
      children: `{ const real = Date.now; Date.now = () => real() + ${clockOffset} }`,
    },
    { tag: 'script', injectTo: 'head-prepend', attrs: { type: 'module', src: `/@fs/${resolve('tests/preview/bridge.ts')}` } },
  ],
  async configureServer(server) {
    type Server = typeof import('./server')
    let ready: Promise<Server> | null = null
    const load = () =>
      (ready ??= server.ssrLoadModule(resolve('tests/preview/server.ts')).then((module) => {
        const loaded = module as Server
        loaded.start((event, payload) => server.ws.send(`buddy:${event}`, payload as never))
        return loaded
      }))
    server.middlewares.use('/__call', (request, response) => {
      let body = ''
      request.on('data', (chunk) => (body += chunk))
      request.on('end', async () => {
        try {
          const { name, args } = JSON.parse(body) as { name: string; args: unknown[] }
          response.end(JSON.stringify(await (await load()).handle(name, args)))
        } catch (error) {
          ready = null
          response.end(JSON.stringify({ ok: false, error: String(error) }))
        }
      })
    })
  },
}

export default defineConfig({
  root: 'src/renderer',
  cacheDir: resolve('node_modules/.vite', `preview-${process.argv.at(-1)}`),
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
  server: { fs: { allow: [resolve('.')] } },
  plugins: [react(), tailwindcss(), bridge],
})
