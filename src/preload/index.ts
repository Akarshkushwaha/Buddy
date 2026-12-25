import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Bridge } from '@shared/api'

const bridge: Bridge = {
  call: (name, args) => ipcRenderer.invoke('call', name, args),
  on: (event, listener) => {
    const forward = (_: IpcRendererEvent, payload: unknown) => listener(payload as never)
    ipcRenderer.on(event, forward)
    return () => ipcRenderer.off(event, forward)
  },
}

contextBridge.exposeInMainWorld('buddy', bridge)
