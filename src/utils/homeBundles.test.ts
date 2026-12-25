import { describe, expect, it } from 'vitest'
import { bundleAge, pickBundle, withClientMeta } from './homeBundles'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const NOW = Date.parse('2026-12-24T22:00:00Z')
const PRAHA = { lat: 50.0755, lon: 14.4378 }
const north = (metres: number) => ({ ...PRAHA, lat: PRAHA.lat + metres / 111195 })

/** Received `age` ago; `skew` is how far the device clock is ahead of the server's. */
function bundle({ age = 0, skew = 0, ageAtReceipt = 0, place = PRAHA, stale = false, dateHeader = true } = {}) {
  const deviceReceivedAt = NOW - age
  const serverReceivedAt = deviceReceivedAt - skew
  const payload = {
    consensus: {},
    stale,
    requestLat: place.lat,
    requestLon: place.lon,
    updatedAt: new Date(serverReceivedAt - ageAtReceipt).toISOString(),
  }
  const headers = new Headers(dateHeader ? { Date: new Date(serverReceivedAt).toUTCString() } : {})
  return withClientMeta(payload, headers, deviceReceivedAt)
}

describe('bundleAge', () => {
  it('adds the time since receipt to the age the answer already had', () => {
    expect(bundleAge(bundle({ age: 10 * MINUTE, ageAtReceipt: 2 * MINUTE }), NOW)).toBe(12 * MINUTE)
  })

  it.each([-3 * HOUR, -HOUR, 6 * MINUTE, 5 * HOUR])('ignores a device clock that is off by %i ms', (skew) => {
    expect(bundleAge(bundle({ age: 50 * MINUTE, skew }), NOW)).toBe(50 * MINUTE)
    expect(bundleAge(bundle({ age: 0, skew }), NOW)).toBe(0)
  })

  it('counts the time an answer spent in a shared cache', () => {
    const headers = new Headers({ Date: new Date(NOW).toUTCString(), Age: '60' })
    const cached = withClientMeta({ updatedAt: new Date(NOW - MINUTE).toISOString() }, headers, NOW)
    expect(bundleAge(cached, NOW)).toBe(2 * MINUTE)
  })

  it('falls back to what the API promises when the server time is not readable', () => {
    const unreadable = { dateHeader: false }
    expect(bundleAge(bundle({ ...unreadable, ageAtReceipt: MINUTE }), NOW)).toBe(MINUTE)
    expect(bundleAge(bundle({ ...unreadable, skew: 6 * MINUTE }), NOW)).toBe(90 * 1000)
    expect(bundleAge(bundle({ ...unreadable, skew: 6 * MINUTE, stale: true }), NOW)).toBe(5 * MINUTE)
    expect(bundleAge(bundle({ ...unreadable, skew: -HOUR }), NOW)).toBe(0)
  })

  it('treats a bundle from the future as old, whoever stored it', () => {
    expect(bundleAge(bundle({ age: -10 * MINUTE }), NOW)).toBe(Infinity)
    expect(bundleAge({ updatedAt: new Date(NOW + 10 * MINUTE).toISOString() }, NOW)).toBe(Infinity)
    expect(bundleAge(bundle({ age: -300 }), NOW)).toBe(0)
  })

  it('still reads bundles stored by older versions, and distrusts broken ones', () => {
    expect(bundleAge({ updatedAt: new Date(NOW - HOUR).toISOString() }, NOW)).toBe(HOUR)
    expect(bundleAge({}, NOW)).toBe(Infinity)
    expect(bundleAge(null, NOW)).toBe(Infinity)
    expect(bundleAge({ clientMeta: { receivedAt: 'x', ageAtReceiptMs: 0 } }, NOW)).toBe(Infinity)
  })
})

describe('pickBundle', () => {
  it('finds the weather of the same place after a walk, but not of another town', () => {
    const stored = bundle({ age: HOUR })
    expect(pickBundle([stored], north(500), 12 * HOUR, NOW)).toBe(stored)
    expect(pickBundle([stored], north(1500), 12 * HOUR, NOW)).toBe(stored)
    expect(pickBundle([stored], north(2500), 12 * HOUR, NOW)).toBeNull()
  })

  it('refuses bundles past the age limit', () => {
    expect(pickBundle([bundle({ age: 13 * HOUR })], PRAHA, 12 * HOUR, NOW)).toBeNull()
    expect(pickBundle([bundle({ age: 6 * MINUTE })], PRAHA, 5 * MINUTE, NOW)).toBeNull()
  })

  it('prefers the exact position, then the youngest', () => {
    const here = bundle({ age: 3 * HOUR })
    const near = bundle({ age: 2 * HOUR, place: north(500) })
    const nearest = bundle({ age: HOUR, place: north(900) })
    expect(pickBundle([near, nearest, here], PRAHA, 12 * HOUR, NOW)).toBe(here)
    expect(pickBundle([near, nearest], PRAHA, 12 * HOUR, NOW)).toBe(nearest)
  })

  it('skips empty and damaged entries', () => {
    expect(pickBundle([null, undefined, {}, { requestLat: 50 }], PRAHA, HOUR, NOW)).toBeNull()
    expect(pickBundle([bundle()], null, HOUR, NOW)).toBeNull()
  })
})
