import { describe, expect, it } from 'vitest'
import type { FrameStatus } from '../utils/radarPainter'

// The module also holds the hooks, and Leaflet's types are all it needs from the painter.
const { nextPlayable } = await import('./useRadar')

describe('playing the radar', () => {
  const statuses: FrameStatus[] = ['ready', 'failed', 'ready', 'loading']

  it('skips a picture that could not be loaded', () => {
    expect(nextPlayable(0, statuses)).toBe(2)
  })

  it('waits for a picture on its way instead of showing an empty map', () => {
    expect(nextPlayable(2, statuses)).toBeNull()
  })

  it('starts over after the last one', () => {
    expect(nextPlayable(3, statuses)).toBe(0)
  })

  it('stands still when nothing else can be shown', () => {
    expect(nextPlayable(0, ['ready', 'failed', 'failed'])).toBeNull()
    expect(nextPlayable(0, ['ready'])).toBeNull()
  })
})
