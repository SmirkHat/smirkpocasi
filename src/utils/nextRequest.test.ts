import { describe, expect, it } from 'vitest'
import { nextRequest, retryAfterFailure } from './nextRequest'

describe('when the page asks again', () => {
  it('asks twice soon after a failure and then leaves it to the regular refresh', () => {
    const waits = [0, 1, 2, 3].map(retryAfterFailure)
    expect(waits).toEqual([3000, 15_000, null, null])
  })

  it('completes a partial answer once', () => {
    expect(nextRequest({ partial: true }, false)).toEqual({ afterMs: 2500, isFollowUp: true })
    expect(nextRequest({ partial: true }, true)).toBeNull()
  })

  it('comes back in a minute for stations or warnings that are missing', () => {
    expect(nextRequest({ stationsMissing: true }, false)).toEqual({ afterMs: 60_000, isFollowUp: false })
    expect(nextRequest({ warningsMissing: true }, true)).toEqual({ afterMs: 60_000, isFollowUp: false })
  })

  it('does not ask again after a whole answer', () => {
    expect(nextRequest({}, false)).toBeNull()
  })
})
