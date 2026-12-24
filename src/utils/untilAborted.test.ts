import { describe, expect, it } from 'vitest'
import { untilAborted } from './untilAborted'

const never = new Promise<string>(() => {})

describe('untilAborted', () => {
  it('passes the result and the failure through', async () => {
    const { signal } = new AbortController()
    await expect(untilAborted(Promise.resolve('ok'), signal)).resolves.toBe('ok')
    await expect(untilAborted(Promise.reject(new Error('no')), signal)).rejects.toThrow('no')
  })

  it('gives up with the reason of the signal, even when it fired earlier', async () => {
    const controller = new AbortController()
    const waiting = untilAborted(never, controller.signal)
    controller.abort(new Error('late'))
    await expect(waiting).rejects.toThrow('late')
    await expect(untilAborted(never, controller.signal)).rejects.toThrow('late')
  })
})
