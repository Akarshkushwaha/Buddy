import { useEffect } from 'react'
import { type Grade, gradeAt } from '@shared/grade'
import type { Settings } from '@shared/types'
import { call, useNow } from './api'

/** Everything drawn over the town takes its colours from the light of the hour, as the town itself does. */
export interface Light {
  /** Cream words on dark paper instead of plum words on light paper. */
  night: boolean
  colors: Record<`--${string}`, string>
}

const PLUM = '#2a1830'
const CREAM = '#fff6e2'

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

export function mix(a: string, b: string, share: number): string {
  const to = channels(b)
  return `#${channels(a).map((v, i) => Math.round(v + (to[i]! - v) * share).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.04045 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

/** The sky behind the handwriting. The shares were fitted to pictures of the drawn town at 21 hours of the day. */
export const skyBehindWords = ({ skyTop, skyLow, haze }: Grade) => mix(mix(skyTop, skyLow, 0.88), haze, 0.15)

/** How much of a cloud has to lie behind the words before they can be read easily. */
function cloudShare(sky: string, cloud: string, ink: string): number {
  for (let share = 0; share < 1; share += 0.05) if (contrast(mix(sky, cloud, share), ink) >= 8) return share
  return 1
}

export function lightAt(hour: number, theme: Settings['theme'] = 'system'): Light {
  const grade = gradeAt(hour)
  const sky = skyBehindWords(grade)
  const darkSky = contrast(sky, CREAM) > contrast(sky, PLUM)
  const night = theme === 'system' ? darkSky : theme === 'dark'

  // Paper that stays dark or light against the hour takes its tint from midnight or noon.
  const { shade, sun } = night === darkSky ? grade : gradeAt(night ? 0 : 12)
  const sheet = night ? mix('#3d2b45', shade, 0.32) : mix('#fff8ea', sun, 0.14)
  const toward = night ? '#d9b8c4' : '#8a4f1c'
  const skyInk = darkSky ? CREAM : PLUM
  const cloud = darkSky ? grade.shade : mix(grade.skyLow, '#ffffff', 0.5)
  return {
    night,
    colors: {
      '--ink': night ? '#fff0db' : PLUM,
      '--sheet': sheet,
      '--paper': mix(sheet, night ? '#000000' : '#ffffff', night ? 0.2 : 0.6),
      '--wash': mix(sheet, toward, 0.09),
      '--line': mix(sheet, toward, 0.22),
      '--sky-top': grade.skyTop,
      '--sky-low': grade.skyLow,
      '--sky-ink': skyInk,
      '--sky-cloud': cloud,
      '--sky-cloud-share': `${Math.round(cloudShare(sky, cloud, skyInk) * 100)}%`,
      '--shade': grade.shade,
      '--haze': grade.haze,
      '--sun': grade.sun,
      '--lamps': grade.lamps.toFixed(2),
    },
  }
}

export function useHour(): number {
  const now = new Date(useNow())
  return now.getHours() + now.getMinutes() / 60
}

/** Puts the light of the hour on the page. Call it once per window. */
export function useLight(theme: Settings['theme'] = 'system'): Light {
  const light = lightAt(useHour(), theme)
  useEffect(() => {
    const page = document.documentElement
    page.dataset.light = light.night ? 'night' : 'day'
    for (const [name, color] of Object.entries(light.colors)) page.style.setProperty(name, color)
  }, [light])
  return light
}

/** Windows draws its own buttons over the town and has to be told in which colour. */
export function useWindowButtons(color: string): void {
  useEffect(() => void call('app.windowButtons', color).catch(() => {}), [color])
}
