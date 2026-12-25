import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'

/** The folder with everything he hears and speaks with. `npm run models` fills it; the installer brings it along. */
export function findModels(): string | null {
  const folder = join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'models')
  if (existsSync(join(folder, 'ears', 'vad.onnx'))) return folder
  console.warn(`No voice models in ${folder}. Run "npm run models".`)
  return null
}
