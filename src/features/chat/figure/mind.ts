import { CanvasTexture, SRGBColorSpace } from 'three'

export type Mood = 'idle' | 'thinking' | 'happy'

/** Moves `from` towards `to` by a share that does not depend on the frame rate. */
export const damp = (from: number, to: number, speed: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-speed * dt))
export const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** How long an answer is smiled about, in seconds. */
export const SMILE = 1.9
/** Without a pointer, a key or a message for this long, the figure dozes off. */
const DOZE_AFTER = 22

/** What the figure is told from outside. Times are in seconds. */
export interface Senses {
  mood: Mood
  sinceMood: number
  /** Where the pointer or the writing is, from -1 to 1 on both axes. */
  look: { x: number; y: number }
  sinceSeen: number
  startled: number
}

/** Where the figure looks, when it blinks, and when it falls asleep. */
export class Mind {
  gazeX = 0
  gazeY = 0
  open = 0
  smile = 0
  wide = 0
  rest = 0
  private aimX = 0
  private aimY = 0
  private nextGlance = 0
  private nextBlink = 2
  private blink = -1
  private awake = 0

  step(dt: number, { mood, sinceMood, look, sinceSeen, startled }: Senses) {
    const thinking = mood === 'thinking'
    const smiling = mood === 'happy' && sinceMood < SMILE
    const dozing = !thinking && sinceSeen > DOZE_AFTER
    this.rest = damp(this.rest, dozing ? 1 : 0, dozing ? 0.7 : 8, dt)

    this.nextGlance -= dt
    if (smiling) {
      this.aimX = 0
      this.aimY = 0.3
    } else if (!thinking && sinceSeen < 1.8) {
      this.aimX = look.x
      this.aimY = look.y
    } else if (this.nextGlance < 0) {
      const home = !thinking && Math.random() < 0.45
      this.aimX = home ? 0 : mix(-0.85, 0.85, Math.random())
      this.aimY = home
        ? 0
        : thinking
          ? mix(0.35, 0.95, Math.random())
          : mix(-0.6, 0.5, Math.random())
      this.nextGlance = thinking ? mix(0.25, 0.8, Math.random()) : mix(0.7, 2.6, Math.random())
    }
    // The eye jumps; the body, on its spring, follows after it.
    this.gazeX = damp(this.gazeX, this.aimX, 22, dt)
    this.gazeY = damp(this.gazeY, this.aimY, 22, dt)

    let lid = 1
    this.nextBlink -= dt
    if (this.nextBlink < 0 && this.blink < 0) this.blink = 0
    if (this.blink >= 0) {
      this.blink += dt / 0.19
      lid = this.blink < 0.4 ? 1 - this.blink / 0.4 : Math.min(1, (this.blink - 0.4) / 0.6)
      if (this.blink >= 1) {
        this.blink = -1
        // Now and then twice in a row, as people do.
        this.nextBlink = Math.random() < 0.22 ? 0.12 : mix(1.6, 5, Math.random())
      }
    }
    this.smile = damp(this.smile, smiling ? 1 : 0, 14, dt)
    this.wide = damp(this.wide, startled > 0 ? 1 : thinking ? 0.35 : 0, 16, dt)
    this.awake = damp(this.awake, 1, 2.4, dt)
    this.open = lid * this.awake * (1 - this.rest * 0.82)
  }
}

const SIZE = 384
const EYE = 1.12

/** The eyes, drawn on the small round screen that coolers of this kind carry. */
export class Face {
  readonly texture: CanvasTexture
  private readonly g: CanvasRenderingContext2D

  constructor() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = SIZE
    this.g = canvas.getContext('2d')!
    this.texture = new CanvasTexture(canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 8
  }

  draw({ gazeX, gazeY, open, smile, wide }: Mind) {
    const { g } = this
    const middle = SIZE / 2
    const back = g.createRadialGradient(middle, SIZE * 0.45, 0, middle, middle, SIZE * 0.75)
    back.addColorStop(0, '#122046')
    back.addColorStop(1, '#040817')
    g.fillStyle = back
    g.fillRect(0, 0, SIZE, SIZE)

    for (const side of [-1, 1]) {
      const rx = SIZE * 0.165 * EYE * (1 + wide * 0.12)
      const full = SIZE * 0.215 * EYE * (1 + wide * 0.14)
      const ry = Math.max(full * open, 4)
      const cx = middle + side * SIZE * 0.205 * EYE + gazeX * SIZE * 0.035
      const cy = middle - gazeY * SIZE * 0.04 + (full - ry) * 0.25
      g.save()
      g.beginPath()
      g.ellipse(cx, cy, rx, ry, 0, 0, 7)
      g.clip()

      const white = g.createRadialGradient(cx, cy - full * 0.2, 0, cx, cy, full * 1.1)
      white.addColorStop(0, '#fff')
      white.addColorStop(0.7, '#e9f1ff')
      white.addColorStop(1, '#93a9cf')
      g.fillStyle = white
      g.fillRect(cx - rx, cy - full, rx * 2, full * 2)

      const ix = cx + gazeX * rx * 0.42 - side * rx * 0.05
      const iy = cy - gazeY * full * 0.36
      const r = rx * 0.7
      const iris = g.createRadialGradient(ix, iy + r * 0.35, r * 0.1, ix, iy, r)
      iris.addColorStop(0, '#7fd0ff')
      iris.addColorStop(0.55, '#2b6bff')
      iris.addColorStop(0.88, '#1436a8')
      iris.addColorStop(1, '#081644')
      this.disc(ix, iy, r, iris)
      g.strokeStyle = 'rgba(190,230,255,.28)'
      g.lineWidth = SIZE * 0.003
      for (let i = 0; i < 26; i += 1) {
        const angle = (i / 26) * Math.PI * 2
        const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r]
        g.beginPath()
        g.moveTo(ix + x * 0.45, iy + y * 0.45)
        g.lineTo(ix + x * 0.86, iy + y * 0.86)
        g.stroke()
      }
      this.disc(ix, iy, r * (0.46 + wide * 0.1 + smile * 0.08), '#030611')

      // The shadow of the lid, the two reflections, and the cheek that comes up with a smile.
      g.fillStyle = `rgba(8,16,48,${0.3 * (1 - smile)})`
      g.beginPath()
      g.ellipse(cx, cy - ry * 1.05, rx * 1.2, ry * 0.5, 0, 0, 7)
      g.fill()
      this.disc(ix - r * 0.33, iy - r * 0.36, r * 0.24, '#fff')
      this.disc(ix + r * 0.36, iy + r * 0.36, r * 0.11, 'rgba(255,255,255,.75)')
      if (smile > 0.02) {
        g.fillStyle = '#0c1836'
        g.beginPath()
        g.ellipse(cx, cy + full * mix(2.3, 1.36, smile), rx * 1.45, full * 0.95, 0, 0, 7)
        g.fill()
      }
      g.restore()
    }
    this.texture.needsUpdate = true
  }

  private disc(x: number, y: number, r: number, fill: string | CanvasGradient) {
    this.g.fillStyle = fill
    this.g.beginPath()
    this.g.arc(x, y, r, 0, 7)
    this.g.fill()
  }
}
