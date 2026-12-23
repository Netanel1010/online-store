/** Frames that are not judged: the first ones wait for the graphics card to get ready. */
const WARM_UP = 30
const SAMPLE = 60
/** Below about 24 frames a second the figure is a burden and not a pleasure. */
const SLOWEST_AVERAGE = 1 / 24

/** Watches the first seconds and says, once, that the device cannot keep up. */
export function slowDeviceWatch() {
  let count = 0
  let total = 0
  return (seconds: number): boolean => {
    count += 1
    if (count <= WARM_UP || count > WARM_UP + SAMPLE) return false
    total += seconds
    return count === WARM_UP + SAMPLE && total / SAMPLE > SLOWEST_AVERAGE
  }
}
