import * as T from 'three'
import { clamp } from './map-geo.js'

function smooth(a, b, x) {
  const f = clamp((x - a) / (b - a))
  return f * f * (3 - 2 * f)
}

// San Francisco, 15 November 2026 PST. The service clock can run past midnight.
// Local solar noon is about 11:54. Positive x is east, positive z is south.
const radians = Math.PI / 180
const latitude = 37.775 * radians
const declination = -18.65 * radians
const equator = Math.cos(declination)
const polar = Math.sin(declination)

export function solarLight(minutes = 1200) {
  const angle = ((minutes - 714) * radians) / 4
  const meridian = equator * Math.cos(angle)
  const sun = new T.Vector3(
    -equator * Math.sin(angle),
    Math.cos(latitude) * meridian + Math.sin(latitude) * polar,
    Math.sin(latitude) * meridian - Math.cos(latitude) * polar,
  )
  const altitude = Math.asin(sun.y) / radians
  const daylight = smooth(-13, -2.5, altitude)
  const day = smooth(-1, 12, altitude)
  return { day, twilight: daylight - day, daylight, sun }
}

export const sunlight = `
uniform float day;
uniform float twilight;
uniform vec3 sun;
float goldenHour(){return 1.-smoothstep(.01,.32,sun.y);}
float sunlit(){return smoothstep(-.044,.065,sun.y);}
vec3 sunColor(){return mix(vec3(1.,.96,.86),vec3(1.,.49,.16),goldenHour());}
`

export const shadows = `
uniform highp sampler2DShadow shade;
uniform mat4 lightMatrix;
uniform float shadowStrength;
float visibility(vec3 point) {
  if(shadowStrength==0.)return 1.;
  vec3 p=(lightMatrix*vec4(point,1.)).xyz;
  float edge=max(abs(p.x-.5),abs(p.y-.5));
  if(edge>=.5)return 1.;
  return mix(1.,texture(shade,p),shadowStrength*(1.-smoothstep(.37,.5,edge)));
}
`

// Fixed world-space coverage avoids shimmering during camera orbits. Reuse the
// depth pass while the sun and focal neighbourhood are unchanged.
export function solarShadows(renderer, compact) {
  const size = compact ? 1024 : 2048
  const depth = new T.DepthTexture(size, size)
  depth.compareFunction = T.LessEqualCompare
  depth.minFilter = depth.magFilter = T.LinearFilter
  const target = new T.WebGLRenderTarget(size, size, { depthTexture: depth })
  renderer.initRenderTarget(target)
  const camera = new T.OrthographicCamera(-4, 4, 4, -4, 1, 40)
  camera.layers.set(1)
  const depthOnly = new T.MeshDepthMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1.4,
    polygonOffsetUnits: 4,
    side: T.DoubleSide,
  })
  depthOnly.forceSinglePass = true
  const matrix = new T.Matrix4()
  const bias = new T.Matrix4().makeScale(0.5, 0.5, 0.5).setPosition(0.5, 0.5, 0.499955)
  const shadowStrength = { value: 0 }
  const center = new T.Vector3(Infinity, 0, Infinity)
  const direction = new T.Vector3()
  return {
    uniforms: { shade: { value: depth }, lightMatrix: { value: matrix }, shadowStrength },
    render(world, { x, z, span }, sun) {
      shadowStrength.value = smooth(0, 0.065, sun.y) * (1 - smooth(7, 18, span))
      if (!shadowStrength.value) return
      if (Math.hypot(center.x - x, center.z - z) < 1 && direction.distanceToSquared(sun) < 1e-6) return
      center.set(x, 0, z)
      direction.copy(sun)
      // The buildings use exaggerated heights. Compress their shadow lengths to match.
      camera.position.copy(sun)
      camera.position.y = Math.max(0.24, sun.y * 1.62)
      camera.position.setLength(20).add(center)
      camera.lookAt(center)
      camera.updateMatrixWorld()
      matrix.copy(bias).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)
      world.overrideMaterial = depthOnly
      renderer.setRenderTarget(target)
      renderer.render(world, camera)
      world.overrideMaterial = null
    },
    dispose() {
      depthOnly.dispose()
      target.dispose()
    },
  }
}

// The source rasters encode the shore, parks, streets and relief in a night
// palette. Recolour each tile once for Canvas 2D, then crossfade as time passes.
function dayTile(image) {
  const c = document.createElement('canvas')
  const scale = Math.min(1, 2048 / Math.max(image.width, image.height))
  c.width = Math.round(image.width * scale)
  c.height = Math.round(image.height * scale)
  const ctx = c.getContext('2d')
  ctx.drawImage(image, 0, 0, c.width, c.height)
  const data = ctx.getImageData(0, 0, c.width, c.height)
  const pixels = data.data
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2]
    const land = smooth(27, 38, b + 0.15 * (r - 5))
    const park = smooth(12, 21, g - r) * (1 - smooth(8, 14, b - g))
    const road = smooth(31, 90, r)
    const hill = clamp((g - 32) * 3, -31, 18)
    pixels[i] = 42 + land * (131 + hill - 79 * park + 44 * road)
    pixels[i + 1] = 130 + land * (46 + hill - 28 * park + 42 * road)
    pixels[i + 2] = 171 + land * (hill - 70 * park + 31 * road)
  }
  ctx.putImageData(data, 0, 0)
  return c
}

export function drawFlat(ctx, tiles, { x, z, angle, span, pitch }, screen, { day, twilight }) {
  const { w, h, cx, cy, dpr } = screen
  const light = day + 0.55 * twilight
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#071422'
  ctx.fillRect(0, 0, w, h)
  ctx.globalAlpha = light
  ctx.fillStyle = '#2a82ab'
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(h / span, (h / span) * Math.cos(pitch))
  ctx.rotate(angle)
  ctx.translate(-x, -z)
  for (const tile of tiles) {
    if (light < 1) {
      ctx.globalAlpha = 1
      ctx.drawImage(tile.image, tile.x, tile.z, tile.w, tile.h)
    }
    if (light > 0) {
      ctx.globalAlpha = light
      tile.dayImage ??= dayTile(tile.image)
      ctx.drawImage(tile.dayImage, tile.x, tile.z, tile.w, tile.h)
    }
  }
  ctx.restore()
  if (twilight > 0) {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#ffaf80ae')
    sky.addColorStop(0.5, '#dc738e45')
    sky.addColorStop(1, '#3f498047')
    ctx.fillStyle = sky
    ctx.globalAlpha = twilight
    ctx.fillRect(0, 0, w, h)
  }
  ctx.globalAlpha = 1
}
