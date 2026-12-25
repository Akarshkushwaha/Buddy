import { describe, expect, it } from 'vitest'
import type { BuddyActivity } from '../src/shared/types'
import { createBuddy, type Gait } from '../src/renderer/src/buddy/actor'
import { reaches } from '../src/renderer/src/buddy/moves'

const activities: BuddyActivity[] = ['idle', 'sleeping', 'listening', 'thinking', 'working', 'talking', 'asking', 'sorry']
const gaits: Gait[] = ['stand', 'walk', 'run', 'climb', 'hang', 'sit', 'peek', 'fall', 'carried']
const joints = ['head', 'cow3', 'gripL', 'gripR', 'legL3', 'legR3']

describe('Buddy', () => {
  it('keeps himself together through every activity in every gait, at any frame rate', () => {
    const buddy = createBuddy()
    for (const gait of gaits)
      for (const activity of activities) {
        buddy.setGait(gait, 1)
        buddy.setActivity(activity)
        buddy.react('done')
        for (const seconds of [1 / 60, 1 / 30, 1 / 12, 2, 0]) buddy.update(seconds)
        for (const joint of joints) expect(buddy.spot(joint).length(), `${joint}, ${gait}, ${activity}`).toBeLessThan(1.7)
      }
    buddy.dispose()
  })

  it('holds an edge where the constants say', () => {
    const buddy = createBuddy()
    buddy.setGait('climb', 1)
    for (let i = 0; i < 90; i++) buddy.update(1 / 30)
    // A hand is off the edge only while it reaches up, and never both at once.
    const off = ['armL3', 'armR3'].map((joint) => Math.abs(buddy.spot(joint).x - reaches.climbX))
    expect(Math.min(...off)).toBeLessThan(0.02)
    buddy.dispose()
  })
})
