import {
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  type Material,
  type MeshPhysicalMaterialParameters,
  type WebGLRenderer,
} from 'three'
import { damp, mix } from './mind'

const { PI, sin, cos } = Math

export const physical = (color: string, options: MeshPhysicalMaterialParameters = {}) =>
  new MeshPhysicalMaterial({ color, roughness: 0.4, ...options })

export const led = () =>
  new MeshStandardMaterial({ color: '#9fb4d6', emissive: '#4aa3ff', roughness: 0.5 })

export function part(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Every surface is drawn here, so the figure downloads no pictures. */
function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 8
  return texture
}

/** The fine grain of moulded plastic, as a height map. */
export function plasticGrain() {
  const texture = paint(256, 256, (g) => {
    const image = g.createImageData(256, 256)
    for (let i = 0; i < image.data.length; i += 4) {
      image.data.fill(110 + Math.random() * 60, i, i + 3)
      image.data[i + 3] = 255
    }
    g.putImageData(image, 0, 0)
  })
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(2, 2)
  return texture
}

/** A circuit board: bundles of copper traces that turn once on their way. */
export function circuitBoard(base: string, trace: string, bundles: number) {
  const size = 1024
  const texture = paint(size, size, (g) => {
    g.fillStyle = base
    g.fillRect(0, 0, size, size)
    g.strokeStyle = g.fillStyle = trace
    g.lineWidth = 2.4
    for (let i = 0; i < bundles; i += 1) {
      const [x, y] = [Math.random() * size, Math.random() * size]
      const way = Math.random() < 0.5 ? 1 : -1
      const first = mix(40, 200, Math.random())
      const turn = mix(20, 110, Math.random())
      const last = mix(40, 220, Math.random())
      const lines = 1 + Math.floor(Math.random() * 5)
      for (let line = 0; line < lines; line += 1) {
        const top = y + line * 7
        g.beginPath()
        g.moveTo(x, top)
        g.lineTo(x + way * first, top)
        g.lineTo(x + way * (first + turn), top + turn)
        g.lineTo(x + way * (first + turn + last), top + turn)
        g.stroke()
      }
      g.beginPath()
      g.arc(x, y, 4, 0, 7)
      g.fill()
    }
  })
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** A photo studio around the figure: what its glass, metal and plastic reflect. */
export function studio(renderer: WebGLRenderer) {
  const scene = new Scene()
  scene.background = new Color('#7d8590')
  const lamp = (
    [width, height]: [number, number],
    at: [number, number, number],
    power: number,
    color: string,
  ) => {
    const light = new MeshBasicMaterial({
      color: new Color(color).multiplyScalar(power),
      side: DoubleSide,
    })
    const mesh = new Mesh(new PlaneGeometry(width, height), light)
    mesh.position.set(...at)
    mesh.lookAt(0, 0, 0)
    scene.add(mesh)
  }
  lamp([9, 5], [-2, 9, 4], 9, '#ffffff')
  lamp([2, 9], [-9, 1, 5], 7, '#e8f1ff')
  lamp([1.2, 9], [9, 0, 4], 10, '#dbe8ff')
  lamp([9, 7], [5, 4, 10], 1.5, '#fff6ea')
  const floor = new Mesh(new PlaneGeometry(40, 40), new MeshBasicMaterial({ color: '#8a9099' }))
  floor.rotation.x = -PI / 2
  floor.position.y = -7
  scene.add(floor)

  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0.015)
  generator.dispose()
  scene.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose()
      object.material.dispose()
    }
  })
  return target
}

function roundedSquare<T extends Path>(path: T, half: number, radius: number): T {
  const q = half - radius
  path.moveTo(-q, -half)
  path.lineTo(q, -half)
  path.absarc(q, -q, radius, -PI / 2, 0)
  path.absarc(q, q, radius, 0, PI / 2)
  path.absarc(-q, q, radius, PI / 2, PI)
  path.absarc(-q, -q, radius, PI, PI * 1.5)
  return path
}

/** A square frame with round corners, outside and in. */
export function frameShape(outer: [number, number], inner: [number, number]) {
  const shape = roundedSquare(new Shape(), ...outer)
  shape.holes.push(roundedSquare(new Path(), ...inner))
  return shape
}

/** One blade: it widens, sweeps back and flattens towards its tip, as real ones do. */
function bladeGeometry(from: number, to: number) {
  const [along, across] = [14, 8]
  const positions: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  for (const side of [1, -1]) {
    for (let i = 0; i <= along; i += 1) {
      for (let j = 0; j <= across; j += 1) {
        const u = i / along
        const v = j / across - 0.5
        const r = mix(from, to, u)
        const width = mix(0.66, 0.6, u) * (1 - 0.1 * u ** 6)
        const angle = -0.32 * u + 0.62 * u * u + v * width
        const thickness = 0.018 * Math.sqrt(Math.max(0, 1 - 4 * v * v))
        const z = -v * width * r * mix(1.05, 0.42, u) + 0.1 * (0.25 - v * v) + side * thickness
        positions.push(cos(angle) * r, sin(angle) * r, z)
        uvs.push(u, j / across)
      }
    }
  }
  const row = across + 1
  const back = (along + 1) * row
  for (let i = 0; i < along; i += 1) {
    for (let j = 0; j < across; j += 1) {
      const a = i * row + j
      const b = a + row
      index.push(a, b, a + 1, b, b + 1, a + 1)
      index.push(back + a, back + a + 1, back + b, back + b, back + a + 1, back + b + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

const BLADES = 9

/** What the fans have in common, made once. */
export function fanKit() {
  const glow = paint(256, 8, (g) => {
    const line = g.createLinearGradient(0, 0, 256, 0)
    line.addColorStop(0, '#0a1a4a')
    line.addColorStop(0.55, '#2a55c8')
    line.addColorStop(1, '#b9d6ff')
    g.fillStyle = line
    g.fillRect(0, 0, 256, 8)
  })
  glow.colorSpace = SRGBColorSpace
  // What blades look like when they turn faster than the eye follows.
  const blur = paint(256, 256, (g) => {
    const wheel = g.createConicGradient(0, 128, 128)
    for (let i = 0; i <= BLADES * 2; i += 1) {
      wheel.addColorStop(i / (BLADES * 2), i % 2 ? 'rgba(130,175,255,.62)' : 'rgba(40,90,230,.5)')
    }
    g.fillStyle = wheel
    g.beginPath()
    g.arc(128, 128, 128, 0, 7)
    g.arc(128, 128, 48, 0, 7, true)
    g.fill()
  })
  blur.colorSpace = SRGBColorSpace
  return {
    glow,
    blur,
    blade: bladeGeometry(0.36, 0.935),
    ring: new TorusGeometry(1, 0.045, 10, 64),
    hub: new CylinderGeometry(0.38, 0.38, 0.36, 40).rotateX(PI / 2),
    hubMaterial: physical('#1d2129', { roughness: 0.5 }),
  }
}

export class Fan {
  readonly group = new Group()
  readonly ring = led()
  readonly blades: MeshPhysicalMaterial
  private readonly rotor = new Group()
  private readonly haze: Mesh<CircleGeometry, MeshBasicMaterial>
  private speed = 0

  constructor(kit: ReturnType<typeof fanKit>) {
    this.blades = physical('#8ea6d4', {
      roughness: 0.3,
      clearcoat: 0.5,
      emissiveMap: kit.glow,
      side: DoubleSide,
    })
    for (let i = 0; i < BLADES; i += 1) {
      const blade = part(kit.blade, this.blades)
      blade.rotation.z = (i / BLADES) * PI * 2
      this.rotor.add(blade)
    }
    this.haze = new Mesh(
      new CircleGeometry(0.94, 48),
      new MeshBasicMaterial({ map: kit.blur, transparent: true, opacity: 0, depthWrite: false }),
    )
    this.haze.position.z = 0.12
    this.group.add(
      this.rotor,
      this.haze,
      part(kit.ring, this.ring, 0, 0, 0.2),
      part(kit.hub, kit.hubMaterial),
    )
  }

  turn(speed: number, dt: number) {
    this.speed = damp(this.speed, speed, 1.6, dt)
    this.rotor.rotation.z += this.speed * dt
    this.haze.rotation.z += this.speed * 2.3 * dt
    this.haze.material.opacity = Math.max(0, Math.min(0.8, (this.speed - 7) / 14))
  }
}
