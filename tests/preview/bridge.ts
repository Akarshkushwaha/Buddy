import type { Bridge } from '@shared/api'
import { startDemo } from './demo'

/** Stands in for the preload script: calls go over HTTP, events come over Vite's own socket. */
const bridge: Bridge = {
  call: async (name, args) => {
    const response = await fetch('/__call', { method: 'POST', body: JSON.stringify({ name, args }) })
    return response.json()
  },
  on: (event, listener) => {
    const forward = (payload: unknown) => listener(payload as never)
    import.meta.hot?.on(`buddy:${event}`, forward)
    return () => import.meta.hot?.off(`buddy:${event}`, forward)
  },
}

if (location.pathname === '/buddy.html') startDemo()
else window.buddy = bridge
