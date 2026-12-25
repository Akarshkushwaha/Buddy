import { createStore } from './store'

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

export const toasts = createStore<Toast[]>([])
let nextId = 1

export function dismissToast(id: number): void {
  toasts.set(toasts.get().filter((toast) => toast.id !== id))
}

/** Shows a short message at the bottom of the window. Use `action` for Undo. */
export function toast(text: string, options: { tone?: Toast['tone']; action?: Toast['action'] } = {}): void {
  const id = nextId++
  toasts.set([...toasts.get().slice(-2), { id, text, tone: options.tone ?? 'info', action: options.action }])
  setTimeout(() => dismissToast(id), options.tone === 'error' ? 9000 : 6000)
}
