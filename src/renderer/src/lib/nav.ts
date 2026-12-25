import type { View } from '@shared/api'
import { createStore } from './store'

const views: View[] = ['today', 'tasks', 'projects', 'notes', 'assistant', 'activity', 'settings']

export interface Place {
  /** The sheet that lies over the town, or null for the town alone. */
  view: View | null
  /** The project, note or task to open, when there is one. */
  id?: number
}

function fromHash(): Place {
  const [view, id] = location.hash.slice(1).split('/')
  return { view: views.find((name) => name === view) ?? null, id: id ? Number(id) : undefined }
}

export const place = createStore<Place>(fromHash())

/** Opens a sheet: navigate('projects', 3) opens project 3, navigate(null) goes back to the town. */
export function navigate(view: View | null, id?: number): void {
  place.set({ view, id })
  history.replaceState(null, '', view ? `#${view}${id ? `/${id}` : ''}` : location.pathname + location.search)
}
