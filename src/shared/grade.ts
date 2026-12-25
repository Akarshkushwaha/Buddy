/** The colours of the light at one time of day. The town and Buddy himself are lit by the same grade. */
export interface Grade {
  /** Hour of the day at which it looks exactly like this. */
  hour: number
  skyTop: string
  skyLow: string
  /** Sun, or moon at night. */
  sun: string
  sunPower: number
  /** Shadows are never black or grey; they lean to this colour. */
  shade: string
  /** Distant things fade into this. */
  haze: string
  /** 0 to 1: how much windows and lamps glow. */
  lamps: number
}

export const grades: Grade[] = [
  { hour: 0, skyTop: '#0a1036', skyLow: '#27336f', sun: '#9db8ff', sunPower: 0.7, shade: '#1a1548', haze: '#1d2759', lamps: 1 },
  { hour: 5, skyTop: '#1c2a66', skyLow: '#8a6aa6', sun: '#b9b4ff', sunPower: 0.8, shade: '#2b2360', haze: '#54508f', lamps: 0.9 },
  { hour: 6.5, skyTop: '#5a78bf', skyLow: '#ffb58c', sun: '#ffb27c', sunPower: 1.6, shade: '#5b4a8e', haze: '#e9a99b', lamps: 0.35 },
  { hour: 9, skyTop: '#58b0e6', skyLow: '#e2f2e6', sun: '#fff0d2', sunPower: 2.3, shade: '#6a7ec0', haze: '#cfe8ea', lamps: 0 },
  { hour: 13, skyTop: '#3a9be0', skyLow: '#cdebf0', sun: '#fff8e8', sunPower: 2.6, shade: '#5f7cc4', haze: '#c2e4ef', lamps: 0 },
  { hour: 16.5, skyTop: '#6aa2cf', skyLow: '#ffdb9a', sun: '#ffbf66', sunPower: 2.3, shade: '#6f679f', haze: '#e6cba6', lamps: 0.1 },
  { hour: 18.25, skyTop: '#3a4c98', skyLow: '#ff9a72', sun: '#ff9448', sunPower: 1.8, shade: '#2b5cab', haze: '#7f6ea6', lamps: 0.75 },
  { hour: 19.5, skyTop: '#17225c', skyLow: '#b85f8d', sun: '#ff8f8a', sunPower: 0.7, shade: '#1f3373', haze: '#4c478c', lamps: 1 },
  { hour: 21.5, skyTop: '#0a1036', skyLow: '#27336f', sun: '#9db8ff', sunPower: 0.7, shade: '#1a1548', haze: '#1d2759', lamps: 1 },
]

function mixHex(a: string, b: string, t: number): string {
  // Mixing the squares keeps the middle bright instead of muddy.
  const part = (hex: string, i: number) => (parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255) ** 2
  return `#${[0, 1, 2]
    .map((i) => Math.round(Math.sqrt(part(a, i) * (1 - t) + part(b, i) * t) * 255).toString(16).padStart(2, '0'))
    .join('')}`
}

/** The light at a time of day, blended between the two nearest grades. `hour` runs from 0 to 24, with fractions. */
export function gradeAt(hour: number): Grade {
  const after = grades.findIndex((grade) => grade.hour > hour)
  if (after === -1) return { ...grades[0]!, hour }
  const a = grades[after - 1] ?? grades[0]!
  const b = grades[after]!
  const t = (hour - a.hour) / (b.hour - a.hour)
  const mix = (key: 'skyTop' | 'skyLow' | 'sun' | 'shade' | 'haze') => mixHex(a[key], b[key], t)
  const slide = (key: 'sunPower' | 'lamps') => a[key] + (b[key] - a[key]) * t
  return {
    hour,
    skyTop: mix('skyTop'),
    skyLow: mix('skyLow'),
    sun: mix('sun'),
    sunPower: slide('sunPower'),
    shade: mix('shade'),
    haze: mix('haze'),
    lamps: slide('lamps'),
  }
}
