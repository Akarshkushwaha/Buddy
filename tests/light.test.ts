import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gradeAt } from '@shared/grade'
import { contrast, lightAt, mix, skyBehindWords } from '@/lib/light'

const css = readFileSync('src/renderer/src/styles.css', 'utf8')
/** The fixed colours of one half of the day, as they stand in styles.css. */
const fixed = (selector: string) =>
  Object.fromEntries([...css.slice(css.indexOf(selector)).split('}')[0]!.matchAll(/(--[\w-]+): (#\w{6})/g)].map(([, name, value]) => [name, value]))
const day = fixed(':root {')
const night = { ...day, ...fixed(":root[data-light='night'] {") }
const hours = Array.from({ length: 96 }, (_, n) => n / 4)

describe.each(['system', 'light', 'dark'] as const)('paper: %s', (theme) => {
  it.each(['--ink', '--ink-2', '--ink-3', '--accent', '--late', '--done'])('%s can be read on it at every hour', (ink) => {
    for (const hour of hours) {
      const light = lightAt(hour, theme)
      const color = light.colors[ink as '--ink'] ?? (light.night ? night : day)[ink]!
      for (const paper of ['--sheet', '--paper', '--wash'] as const) {
        expect(contrast(color, light.colors[paper]!), `${ink} on ${paper} at ${hour}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('over the town', () => {
  it('keeps the words in the sky readable at every hour', () => {
    for (const hour of hours) {
      const { colors } = lightAt(hour)
      const share = parseInt(colors['--sky-cloud-share']!) / 100
      const behind = mix(skyBehindWords(gradeAt(hour)), colors['--sky-cloud']!, share)
      expect(contrast(colors['--sky-ink']!, behind), `at ${hour}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('keeps the boards of the signpost readable at every hour', () => {
    for (const hour of hours) {
      const { shade, lamps } = gradeAt(hour)
      expect(contrast('#2a1830', mix('#f0c78d', shade, lamps * 0.26)), `at ${hour}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('turns to dark paper in the evening and back in the morning', () => {
    expect([3, 5, 7, 13, 18, 20, 22].map((hour) => lightAt(hour).night)).toEqual([true, true, false, false, false, true, true])
  })
})
