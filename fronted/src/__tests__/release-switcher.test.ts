import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReleaseSwitcher } from '../release-switcher'

afterEach(() => vi.useRealTimers())
describe('room release switching', () => {
  it('retries a transient failure and reloads into the correct channel without another navigation', async () => {
    vi.useFakeTimers()
    let room = 'BETA01'
    const select = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ release: { id: 'stable-release' } })
    const reload = vi.fn()
    const switcher = createReleaseSwitcher('beta-release', () => room, select, reload)
    room = 'NORM01'; switcher.check()
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(select).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledOnce()
    switcher.dispose()
  })
  it('does not reload when moving between rooms on the same release', async () => {
    vi.useFakeTimers()
    let room = 'NORM01'
    const reload = vi.fn()
    const switcher = createReleaseSwitcher('stable-release', () => room, async () => ({ release: { id: 'stable-release' } }), reload)
    room = 'NORM02'; switcher.check()
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).not.toHaveBeenCalled()
    switcher.dispose()
  })
  it('rechecks the latest room when the user changes rooms during a pending lookup', async () => {
    vi.useFakeTimers()
    let room = 'NORM01'
    let complete!: (value: { release: { id: string } }) => void
    const select = vi.fn().mockImplementationOnce(() => new Promise(resolve => { complete = resolve })).mockResolvedValue({ release: { id: 'beta-release' } })
    const reload = vi.fn()
    const switcher = createReleaseSwitcher('stable-release', () => room, select, reload)
    room = 'NORM02'; switcher.check()
    room = 'BETA01'; switcher.check()
    complete({ release: { id: 'stable-release' } })
    await vi.advanceTimersByTimeAsync(0)
    expect(select).toHaveBeenLastCalledWith('BETA01')
    expect(reload).toHaveBeenCalledOnce()
    switcher.dispose()
  })
})
