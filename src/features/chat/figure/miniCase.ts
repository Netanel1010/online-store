import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { ChatTheme } from '../useChatTheme'
import { slowDeviceWatch } from './frameRate'
import { damp, Face, Mind, SMILE, type Mood, type Senses } from './mind'
import {
  circuitBoard,
  Fan,
  fanKit,
  frameShape,
  led,
  part,
  physical,
  plasticGrain,
  studio,
} from './parts'

const { PI, sin } = Math

/** A light case for the dark window and a dark one for the light window, so it always stands out. */
const BODY: Record<ChatTheme, string> = { dark: '#cdd4de', light: '#242a35' }

interface Options {
  theme: ChatTheme
  /** The first frame is on the canvas. */
  onReady: () => void
  /** It cannot be drawn here, or not fast enough: the picture stays instead. */
  onFail: () => void
}

/** A light in the case: where in the wave it lies, how strong it is, and the blades it lights. */
type Lit = [
  light: MeshStandardMaterial,
  place: number,
  power: number,
  blades?: MeshPhysicalMaterial,
]

function build(scene: Scene, theme: ChatTheme, face: Face) {
  const body = new Group()
  const lit: Lit[] = []
  const grain = plasticGrain()
  const skin = physical(BODY[theme], {
    roughness: 0.5,
    bumpMap: grain,
    bumpScale: 0.35,
    clearcoat: 0.15,
    clearcoatRoughness: 0.5,
  })
  const black = physical('#090a0d', { roughness: 0.9 })

  const shell = new ExtrudeGeometry(frameShape([1.16, 0.17], [1.05, 0.09]), {
    depth: 1.15,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 4,
    curveSegments: 14,
  })
  const board = physical('#ffffff', {
    map: circuitBoard('#1a202c', '#40506d', 150),
    roughness: 0.5,
    clearcoat: 0.4,
  })
  body.add(part(shell, skin, 0, 0, -0.6), part(new BoxGeometry(2.2, 2.2, 0.06), board, 0, 0, -0.55))
  const foot = new CylinderGeometry(0.1, 0.12, 0.12, 24)
  for (const x of [-0.85, 0.85]) {
    for (const z of [-0.4, 0.4]) body.add(part(foot, black, x, -1.22, z))
  }
  // The air slots of the top and the sides are seen when it turns its head.
  const topSlot = new BoxGeometry(0.05, 0.012, 0.8)
  const sideSlot = new BoxGeometry(0.012, 0.05, 0.8)
  for (let i = 0; i < 9; i += 1) {
    const at = -0.64 + i * 0.16
    body.add(part(topSlot, black, at, 1.188, 0))
    body.add(part(sideSlot, black, -1.188, at, 0), part(sideSlot, black, 1.188, at, 0))
  }

  // The cooler of the processor, whose screen holds the eyes.
  const head = new Group()
  head.position.set(-0.27, 0.32, 0.02)
  const profile = [
    [0, -0.5],
    [0.6, -0.5],
    [0.62, -0.46],
    [0.62, 0.12],
    [0.6, 0.17],
    [0.565, 0.18],
    [0.55, 0.16],
    [0, 0.16],
  ].map(([x, y]) => new Vector2(x, y))
  const metal = physical('#2a2f3b', { metalness: 0.9, roughness: 0.25 })
  const rim = led()
  const screen = physical('#000000', {
    envMap: scene.environment,
    envMapIntensity: 0.22,
    emissive: '#ffffff',
    emissiveMap: face.texture,
    emissiveIntensity: 1.05,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  })
  head.add(
    part(new LatheGeometry(profile, 72).rotateX(PI / 2), metal),
    part(new TorusGeometry(0.59, 0.028, 10, 72), rim, 0, 0, 0.17),
    part(new CircleGeometry(0.55, 64), screen, 0, 0, 0.168),
  )
  lit.push([rim, 0.2, 1.7])
  body.add(head)

  const stick = new RoundedBoxGeometry(0.1, 1.05, 0.4, 3, 0.02)
  const stickLight = new RoundedBoxGeometry(0.1, 1.05, 0.09, 3, 0.04)
  const stickBody = physical('#262c38', { metalness: 0.9, roughness: 0.3 })
  for (let i = 0; i < 3; i += 1) {
    const x = 0.52 + i * 0.18
    const light = led()
    body.add(part(stick, stickBody, x, 0.4, -0.3), part(stickLight, light, x, 0.4, -0.06))
    lit.push([light, 0.4 + i * 0.07, 1.4])
  }

  const card = physical('#2a303c', { metalness: 0.45, roughness: 0.42, clearcoat: 0.4 })
  body.add(part(new RoundedBoxGeometry(1.98, 0.68, 0.36, 5, 0.06), card, 0, -0.65, 0))
  const kit = fanKit()
  const fans = [-0.6, 0, 0.6].map((x, i) => {
    const fan = new Fan(kit)
    fan.group.scale.setScalar(0.27)
    fan.group.position.set(x, -0.65, 0.17)
    body.add(fan.group)
    lit.push([fan.ring, 0.1 + i * 0.14, 1.6, fan.blades])
    return fan
  })

  const glass = new Mesh(
    new PlaneGeometry(2.12, 2.12),
    physical('#dfeaff', {
      transparent: true,
      opacity: 0.07,
      roughness: 0.02,
      clearcoat: 1,
      depthWrite: false,
    }),
  )
  glass.position.z = 0.55
  body.add(glass)

  for (const [color, power, reach, x, y, z] of [
    ['#dfe9ff', 5, 4, -0.75, 0.95, 0.42],
    ['#cfe0ff', 3, 3, 0.8, -0.2, 0.45],
  ] as const) {
    const lamp = new PointLight(color, power, reach)
    lamp.position.set(x, y, z)
    body.add(lamp)
  }
  scene.add(body)
  return { body, head, skin, fans, lit }
}

function sun() {
  const light = new DirectionalLight('#ffffff', 2.8)
  light.position.set(-2.4, 3.4, 6)
  light.castShadow = true
  light.shadow.mapSize.set(1024, 1024)
  light.shadow.radius = 5
  light.shadow.normalBias = 0.025
  light.shadow.bias = -0.0004
  Object.assign(light.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, far: 14 })
  return light
}

/** A value on a spring: it goes a little too far and comes back, as things with a weight do. */
class Spring {
  value = 0
  velocity = 0
  private readonly stiffness: number
  private readonly damping: number
  constructor(stiffness: number, damping: number) {
    this.stiffness = stiffness
    this.damping = damping
  }
  step(target: number, dt: number) {
    this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * dt
    this.value += this.velocity * dt
    return this.value
  }
}

/**
 * The assistant as a small computer with a glass front. It looks at the pointer and at what is being
 * written, its fans speed up while it thinks, and it is glad about an answer.
 */
export function createMiniCase(holder: HTMLElement, { theme, onReady, onFail }: Options) {
  const canvas = document.createElement('canvas')
  canvas.className = 'size-full'
  // A device that would draw this without a graphics card says so here, and keeps the picture.
  const context = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  if (!context) throw new Error('No fast WebGL 2 here')

  const renderer = new WebGLRenderer({ canvas, context, alpha: true })
  renderer.toneMapping = NeutralToneMapping
  renderer.shadowMap.enabled = true
  const scene = new Scene()
  const surroundings = studio(renderer)
  scene.environment = surroundings.texture
  scene.environmentIntensity = 0.75
  scene.add(sun())
  const camera = new PerspectiveCamera(26, 1, 0.1, 60)
  camera.position.set(0, 0.35, 7.1)
  camera.lookAt(0, 0, 0)
  const face = new Face()
  const mind = new Mind()
  const { body, head, skin, fans, lit } = build(scene, theme, face)

  const senses: Senses = {
    mood: 'idle',
    sinceMood: 99,
    look: { x: 0, y: 0 },
    sinceSeen: 0,
    startled: 0,
  }
  const pitch = new Spring(90, 11)
  const yaw = new Spring(90, 11)
  const roll = new Spring(150, 9)
  const lift = new Spring(170, 11)
  const skinTarget = new Color(BODY[theme])
  const isSlow = slowDeviceWatch()
  let [time, wave, power, size, frame, last] = [0, 0, 0, 0, 0, 0]
  let shown = false

  const step = (dt: number) => {
    time += dt
    senses.sinceMood += dt
    senses.sinceSeen += dt
    senses.startled -= dt
    mind.step(dt, senses)
    const { gazeX, gazeY, rest, smile } = mind
    const thinking = senses.mood === 'thinking'
    const joy = senses.mood === 'happy' ? Math.max(0, 1 - senses.sinceMood / SMILE) : 0

    power = damp(power, 1 - rest * 0.6, 1.5, dt)
    fans.forEach((fan, i) => fan.turn((thinking ? 24 : 4 + i * 0.6) * power, dt))
    // Calm light while idle; while it thinks, a wave that runs through the parts.
    wave += dt * (thinking ? 0.95 : 0.07)
    for (const [light, place, strength, blades] of lit) {
      const pulse = thinking
        ? 0.25 + 1.5 * (0.5 + 0.5 * sin((place * 1.3 - wave) * PI * 2)) ** 3
        : 0.9 + 0.12 * sin(time * 1.3 + place * 6)
      light.emissive.setHSL(0.6 + 0.085 * sin((place - wave) * PI * 2), 1, 0.55)
      light.emissiveIntensity = strength * pulse * power * (1 + smile * 0.6)
      blades?.emissive.copy(light.emissive)
      if (blades) blades.emissiveIntensity = 0.3 * pulse * power
    }
    skin.color.lerp(skinTarget, 1 - Math.exp(-8 * dt))

    const wobble = sin(senses.sinceMood * 11) * 0.12 * joy + (thinking ? sin(time * 61) * 0.005 : 0)
    body.rotation.x = pitch.step(rest * 0.16 - gazeY * 0.24, dt)
    body.rotation.y = yaw.step(gazeX * 0.55 - 0.12, dt)
    body.rotation.z = roll.step(wobble, dt)
    body.position.y = lift.step(sin(time * 1.5) * 0.018, dt)
    head.rotation.y = damp(head.rotation.y, gazeX * 0.22, 9, dt)
    head.rotation.x = damp(head.rotation.x, -gazeY * 0.18, 9, dt)
    face.draw(mind)
  }

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw)
    const elapsed = last ? (now - last) / 1000 : 1 / 60
    last = now
    if (canvas.clientWidth !== size) {
      size = canvas.clientWidth
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.setSize(size, size, false)
    }
    if (size === 0) return
    step(Math.min(0.05, elapsed))
    renderer.render(scene, camera)
    if (!shown) {
      shown = true
      onReady()
    }
    if (isSlow(elapsed)) onFail()
  }

  const see = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect()
    const limit = (value: number) => Math.max(-1, Math.min(1, value))
    senses.look = {
      x: limit((x - box.left - box.width / 2) / 340),
      y: limit((box.top + box.height / 2 - y) / 300),
    }
    senses.sinceSeen = 0
  }
  const jolt = (strength: number) => {
    roll.velocity += strength * (Math.random() < 0.5 ? -0.5 : 0.5)
    lift.velocity += strength * 0.32
  }
  const onPointerMove = (event: PointerEvent) => see(event.clientX, event.clientY)
  const onPoke = () => {
    senses.startled = 0.5
    senses.sinceSeen = 0
    jolt(5)
  }
  canvas.addEventListener('webglcontextlost', onFail)
  canvas.addEventListener('pointerdown', onPoke)
  holder.append(canvas)

  const stop = () => {
    cancelAnimationFrame(frame)
    frame = last = 0
    window.removeEventListener('pointermove', onPointerMove)
  }

  return {
    /** Draws only while the window is open. */
    setActive(active: boolean) {
      if (active === frame > 0) return
      if (!active) return stop()
      senses.sinceSeen = 0
      window.addEventListener('pointermove', onPointerMove)
      frame = requestAnimationFrame(draw)
    },
    setMood(mood: Mood) {
      senses.mood = mood
      senses.sinceMood = senses.sinceSeen = 0
      if (mood === 'happy') jolt(3)
    },
    setTheme(next: ChatTheme) {
      skinTarget.set(BODY[next])
      senses.sinceSeen = 0
    },
    /** Something is being written there. */
    attend(element: HTMLElement) {
      const box = element.getBoundingClientRect()
      see(box.left + box.width * 0.6, box.top + box.height / 2)
      jolt(0.35)
    },
    dispose() {
      stop()
      canvas.removeEventListener('webglcontextlost', onFail)
      canvas.remove()
      surroundings.dispose()
      renderer.dispose()
      // Everything that is left on the graphics card goes with its context.
      renderer.forceContextLoss()
    },
  }
}

export type MiniCase = ReturnType<typeof createMiniCase>
