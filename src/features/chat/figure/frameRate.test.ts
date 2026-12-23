import { slowDeviceWatch } from './frameRate'

const run = (seconds: (frame: number) => number, frames = 200) => {
  const isSlow = slowDeviceWatch()
  return Array.from({ length: frames }, (_, frame) => isSlow(seconds(frame))).filter(Boolean).length
}

describe('slowDeviceWatch', () => {
  it('gives up once on a device that stays slow, and never on a smooth one', () => {
    expect(run(() => 1 / 15)).toBe(1)
    expect(run(() => 1 / 60)).toBe(0)
    expect(run(() => 1 / 30)).toBe(0)
  })

  it('forgives a slow start and a single pause', () => {
    expect(run((frame) => (frame < 30 ? 0.4 : 1 / 60))).toBe(0)
    expect(run((frame) => (frame === 50 ? 1 : 1 / 60))).toBe(0)
  })
})
