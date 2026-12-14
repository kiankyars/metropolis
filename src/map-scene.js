import * as T from 'three'
import { gunzipSync } from 'fflate'
import { unit, layers, elevation, elevationMap, measure, clamp } from './map-geo'
import { trees } from './sky-trees'
import { towers } from './sky-towers'
import { streetLights } from './sky-lights'
import { solarLight, solarShadows, drawFlat } from './sky-daylight'
import { bloom } from './sky-bloom'
import { bridges } from './sky-bridges'
import { sky, terrainVertex, terrainFragment } from './sky-atmosphere'

function plane(tile, tiles, uniforms) {
  const { w, h, x, z, steps } = tile
  const geometry = new T.PlaneGeometry(w, h, steps, Math.round((steps * h) / w))
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const u = x + w / 2 + pos.getX(i),
      v = z + h / 2 - pos.getY(i)
    pos.setXYZ(i, u, elevation(tiles, u, v), v)
  }
  const level = tiles.indexOf(tile)
  // Omit faces under more detailed tiles, retaining the crossfade at each edge.
  if (level < tiles.length - 1) {
    const indices = geometry.index.array,
      visible = []
    const overlays = tiles.slice(level + 1)
    for (let i = 0; i < indices.length; i += 6) {
      const a = indices[i],
        u = pos.getX(a),
        v = pos.getZ(a)
      const covered = overlays.some(
        (t) =>
          u > t.x + 0.04 * t.w &&
          u < t.x + 0.96 * t.w - w / steps &&
          v > t.z + 0.04 * t.h &&
          v < t.z + 0.96 * t.h - w / steps,
      )
      if (!covered) for (let j = i; j < i + 6; j++) visible.push(indices[j])
    }
    geometry.setIndex(visible)
  }
  const raster = new T.Texture(tile.image)
  raster.anisotropy = 4
  raster.needsUpdate = true
  const material = new T.ShaderMaterial({
    vertexShader: terrainVertex,
    fragmentShader: terrainFragment,
    uniforms: { ...uniforms, tile: { value: raster }, feather: { value: level === 0 ? 0.145 : 0.03 } },
    transparent: true,
    depthTest: level >= 2,
  })
  const ground = new T.Mesh(geometry, material)
  ground.renderOrder = level - 10
  return ground
}

function unpack(bytes, tile, isBlock) {
  const raw = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
  const result = []
  const scale = unit / 4096
  for (let i = 0; i < raw.length;) {
    const n = raw[i++]
    const h = isBlock ? raw[i++] : 0,
      base = isBlock ? raw[i++] : 0
    const pts = []
    for (let j = 0; j < n; j++) {
      pts.push([tile.x + (raw[i++] - 256) * scale, tile.z + (raw[i++] - 256) * scale])
    }
    result.push(isBlock ? { h, base, pts } : measure(pts))
  }
  return result
}

async function raster(url, limit = Infinity) {
  const image = new Image()
  image.src = url
  await image.decode()
  const scale = limit / Math.max(image.width, image.height)
  if (scale >= 1) return image
  const small = document.createElement('canvas')
  small.width = Math.round(image.width * scale)
  small.height = Math.round(image.height * scale)
  small.getContext('2d').drawImage(image, 0, 0, small.width, small.height)
  return small
}
async function binary(url) {
  const resp = await fetch(url)
  if (!resp.ok) throw Error(url)
  const bytes = new Uint8Array(await resp.arrayBuffer())
  return bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes
}

export async function createScene(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true })
  const renderer = gl ? new T.WebGLRenderer({ canvas, context: gl }) : null
  const compact = window.innerWidth < 760 || (navigator.deviceMemory || 8) < 4
  const shadows = renderer && solarShadows(renderer, compact)
  const flat = !renderer && canvas.getContext('2d')
  const camera = new T.PerspectiveCamera(38, 1, 0.025, 560)
  const world = new T.Scene(),
    waterfront = new T.Group()
  const reflection = new T.WebGLRenderTarget(1, 1)
  const density = { value: 0 },
    resolution = { value: new T.Vector2() }
  const uniforms = {
    density,
    resolution,
    seconds: { value: 0 },
    reflection: { value: reflection.texture },
    day: { value: 0 },
    twilight: { value: 0 },
    sun: { value: new T.Vector3() },
    ...shadows?.uniforms,
  }
  const lights = renderer && bloom(renderer, uniforms)
  world.background = new T.Color(0x06111f)
  const traffic = [],
    beacons = [],
    blocks = [],
    clearance = []
  const tiles = await Promise.all(
    layers.map(async (tile) => {
      const base = '/maps/' + tile.name
      const rich = ['sf', 'oak', 'sfo'].includes(tile.name)
      const limit = compact ? (tile.name === 'sf' ? 3072 : 1792) : Infinity
      const [image, dem, b, c] = await Promise.all([
        raster(base + '.webp', limit),
        raster(base + '-dem.png'),
        renderer && rich && binary(base + '-blocks.gz'),
        rich && binary(base + '-traffic.gz'),
      ])
      return { ...tile, image, dem: elevationMap(dem), b, c }
    }),
  )
  for (const tile of tiles) {
    if (!tile.c) continue
    if (tile.b) blocks.push(...unpack(tile.b, tile, true))
    traffic.push(...unpack(tile.c, tile, false))
    delete tile.b
    delete tile.c
  }
  const height = (x, z) => (renderer ? elevation(tiles, x, z) : 0)
  if (renderer) {
    world.add(sky(uniforms), waterfront)
    for (const tile of tiles) world.add(plane(tile, tiles, uniforms))
    towers(world, waterfront, blocks, tiles, beacons, uniforms, clearance)
    const streets = streetLights(traffic, beacons, height, uniforms)
    waterfront.add(bridges(beacons, traffic, height, uniforms, streets.lamp))
    waterfront.add(...streets.meshes())
    traffic.length = beacons.length = blocks.length = 0
  }
  const projection = new T.Matrix4()
  let w, h, dpr, cx, cy, state, canopy
  function project(p, y = height(...p)) {
    if (flat) {
      const { x, z, angle, span, pitch } = state
      const c = Math.cos(angle),
        s = Math.sin(angle),
        u = ((p[0] - x) * h) / span,
        v = ((p[1] - z) * h) / span
      return [cx + c * u - s * v, cy + (s * u + c * v) * Math.cos(pitch)]
    }
    const m = projection.elements,
      x = p[0],
      z = p[1]
    const depth = m[3] * x + m[7] * y + m[11] * z + m[15]
    if (depth < camera.near || depth > camera.far) return [NaN, NaN, 0]
    return [
      ((1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / depth) * w) / 2,
      ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / depth) * h) / 2,
      depth,
    ]
  }
  function render(view, screen, time = 1200) {
    const solar = solarLight(time)
    const { x, z, angle, pitch, span } = (state = view)
    if (w !== screen.w || h !== screen.h || dpr !== screen.dpr) {
      ;({ w, h, dpr } = screen)
      if (renderer) {
        renderer.setPixelRatio(Math.min(dpr, Math.sqrt(3500000 / (w * h))))
        renderer.setSize(w, h, false)
        renderer.getDrawingBufferSize(resolution.value)
        lights.resize(resolution.value)
        reflection.setSize(Math.ceil(w * 0.42), Math.ceil(h * 0.4))
      } else {
        canvas.width = w * dpr
        canvas.height = h * dpr
      }
    }
    ;({ cx, cy } = screen)
    if (renderer) {
      const d = span / (2 * Math.tan((camera.fov * Math.PI) / 360))
      const r = d * Math.sin(pitch)
      const a = x + r * Math.sin(angle),
        b = z + r * Math.cos(angle)
      const aim = 0.07 + Math.max(0, height(x, z) - 0.04) * clamp(2 - span)
      let eye = Math.max(aim + d * Math.cos(pitch), height(a, b) + 0.09, 0.26)
      // Lift the eye smoothly over the nearest roofs on low, close orbits.
      if (eye < 1.4)
        for (const [u, v, roof] of clearance) {
          if (roof + 0.19 > eye) eye = Math.max(eye, roof + 0.19 - 1.6 * Math.hypot(a - u, b - v))
        }
      camera.position.set(a, eye, b)
      camera.lookAt(x, aim, z)
      camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h)
      camera.updateMatrixWorld()
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      uniforms.day.value = solar.day
      uniforms.twilight.value = solar.twilight
      uniforms.sun.value.copy(solar.sun)
      if (solar.daylight > 0 && !canopy) {
        canopy = trees(tiles, height, uniforms)
        world.add(canopy)
      }
      if (canopy) canopy.visible = solar.daylight > 0 && span < 15
      shadows.render(world, view, solar.sun)
      uniforms.seconds.value = performance.now() * 0.001
      density.value = 0.066 * Math.min(1, 4.3 / span) * Math.sin(pitch) ** 3
      renderer.setRenderTarget(reflection)
      renderer.setClearColor(0x000000, 0)
      // Mirror only the waterfront geometry, at a lower resolution.
      if (span < 23 && pitch > 0.85) {
        waterfront.scale.y = -1
        renderer.render(waterfront, camera)
        waterfront.scale.y = 1
      } else renderer.clear()
      lights.render(world, camera)
    } else {
      drawFlat(flat, tiles, view, screen, solar)
    }
  }
  function dispose() {
    world.traverse((obj) => {
      obj.geometry?.dispose()
      obj.material?.uniforms?.tile?.value.dispose()
      obj.material?.dispose()
    })
    shadows?.dispose()
    lights?.dispose()
    reflection.dispose()
    renderer?.dispose()
  }
  return { height, project, render, dispose, beacons, traffic }
}
