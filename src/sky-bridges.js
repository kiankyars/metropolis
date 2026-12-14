import * as T from 'three'
import { measure, mix, point } from './map-geo'
import { haze } from './sky-atmosphere'

export function bridges(beacons, traffic, height, { density, day, twilight, sun }, lamp) {
  const xyz = [],
    rgb = []
  const color = new T.Color()
  function beam(start, end, width, depth, tint) {
    const a = new T.Vector3(...start),
      b = new T.Vector3(...end)
    const line = b.clone().sub(a).normalize()
    const axis = Math.abs(line.y) > 0.999 ? new T.Vector3(0, 0, 1) : new T.Vector3(0, 1, 0)
    const right = line
      .clone()
      .cross(axis)
      .normalize()
      .multiplyScalar(width / 2)
    const up = right
      .clone()
      .cross(line)
      .normalize()
      .multiplyScalar(depth / 2)
    const corners = []
    for (const center of [a, b])
      for (const [u, v] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]) {
        corners.push(center.clone().addScaledVector(right, u).addScaledVector(up, v))
      }
    color.setHex(tint, T.LinearSRGBColorSpace)
    const face = (i, j, k, l, f) => {
      for (const n of [i, j, k, i, k, l]) {
        const { x, y, z } = corners[n]
        xyz.push(x, y, z)
        rgb.push(color.r * f, color.g * f, color.b * f)
      }
    }
    face(0, 1, 2, 3, 0.65)
    face(4, 5, 6, 7, 0.65)
    face(0, 1, 5, 4, 1.2)
    face(1, 2, 6, 5, 0.83)
    face(2, 3, 7, 6, 0.39)
    face(3, 0, 4, 7, 1)
  }

  function span(start, end, golden) {
    const [x, z] = start,
      dx = end[0] - x,
      dz = end[1] - z,
      length = Math.hypot(dx, dz)
    const at = (t, h, d = 0) => [x + dx * t - (d * dz) / length, h, z + dz * t + (d * dx) / length]
    const deck = golden ? 0.172 : 0.155,
      tower = golden ? 0.61 : 0.444
    const scheme = golden ? [0, 0.238, 0.824, 1] : [0, 0.178, 0.402, 0.522, 0.643, 0.866, 1]
    const steel = golden ? 0xf6612b : 0x557597
    const cable = golden ? 0xff9951 : 0xacdcf4
    const anchor = (t) => t === 0 || t === 1 || t === 0.522
    const approach = at(-0.108, height(x - dx * 0.108, z - dz * 0.108) + 0.008)
    const exit = at(1.07, height(x + dx * 1.07, z + dz * 1.07) - 0.009)
    const drive = [approach, at(0, deck), at(1, deck), exit]
    for (let i = 0; i < 3; i++) {
      beam(drive[i], drive[i + 1], 0.054, 0.017, 0x273441)
      if (i !== 1) {
        for (const offset of [-0.022, 0.022]) {
          const edge = ([a, b, c]) => [a - (offset * dz) / length, b + 0.009, c + (offset * dx) / length]
          beam(edge(drive[i]), edge(drive[i + 1]), 0.003, 0.003, 0xf7a046)
        }
      }
    }
    for (const t of scheme) {
      beam(at(t, -0.007), at(t, 0.018), 0.051, 0.091, 0x23364a)
      beam(at(t, 0.018), at(t, 0.026), 0.048, 0.085, 0x48556b)
      if (anchor(t)) {
        beam(at(t, 0.018), at(t, deck + 0.005), 0.035, 0.056, 0x2a3544)
        beam(at(t, deck - 0.011), at(t, deck + 0.008), 0.04, 0.059, 0x4a617d)
        for (const d of [-0.023, 0.023]) beam(at(t, 0.012, d), at(t, deck, d), 0.039, 0.006, 0x455873)
        continue
      }
      for (const d of [-0.031, 0.031]) {
        beam(at(t, 0.025, d), at(t, tower, d), 0.017, 0.013, steel)
        beam(at(t, deck, d), at(t, tower, d), 0.005, 0.015, cable)
        lamp(at(t, 0.031, d), 0xff9e31, 0.081)
        for (let k = 0; k < 3; k++) {
          const h = mix(0.03, deck, k / 3),
            next = mix(0.03, deck, (k + 1) / 3)
          beam(at(t, h, d), at(t, next, -d), 0.004, 0.004, steel)
        }
        const [a, b, c] = at(t, tower, d)
        beacons.push([a, c, b])
      }
      const n = golden ? 5 : 4
      for (let i = 0; i <= n; i++) {
        const y = mix(deck, tower - 0.012, i / n)
        beam(at(t, y, -0.034), at(t, y, 0.034), 0.015, 0.012, steel)
        if (!golden && i < n) {
          const next = mix(deck, tower - 0.012, (i + 1) / n)
          for (const d of [-0.028, 0.028]) beam(at(t, y, d), at(t, next, -d), 0.004, 0.004, steel)
        }
      }
    }
    for (const d of [-0.026, 0.026]) {
      beam(at(0, deck + 0.01, d), at(1, deck + 0.01, d), 0.003, 0.003, 0xf7983a)
      beam(at(0, deck - 0.015, d), at(1, deck - 0.015, d), 0.004, 0.003, steel)
      const m = Math.floor(length / 0.022)
      for (let i = 0; i < m; i++) {
        const y = i % 2 ? deck - 0.015 : deck + 0.005
        beam(at(i / m, y, d), at((i + 1) / m, 2 * deck - 0.01 - y, d), 0.001, 0.002, steel)
      }
      for (let i = 1; i < scheme.length; i++) {
        const l = scheme[i - 1],
          r = scheme[i]
        const n = Math.round(((r - l) * length) / 0.022)
        let prev
        for (let j = 0; j <= n; j++) {
          const u = j / n,
            t = mix(l, r, u)
          const sag = anchor(l) ? u : anchor(r) ? 1 - u : 2 * u - 1
          const y = deck + 0.034 + (tower - deck - 0.04) * sag * sag
          const top = at(t, y, d)
          if (prev) beam(prev, top, 0.004, 0.004, cable)
          beam(at(t, deck, d), top, 0.0013, 0.0013, steel)
          lamp(top, cable, 0.019)
          if (!golden)
            for (let h = deck + 0.021; h < y; h += 0.009) {
              lamp(at(t, h, d * 1.034), 0xd6f4ff, 0.013, true)
            }
          if (j % 2 === 0) lamp(at(t, deck + 0.014, d), 0xffb354, 0.059)
          prev = top
        }
      }
    }
    for (let i = 0; i < 48; i++) {
      const lane = i % 2 ? 0.011 : -0.011
      const road = [0, 1].map((t) => [x + dx * t - (lane * dz) / length, z + dz * t + (lane * dx) / length])
      traffic.push({ ...measure(i % 2 ? road : road.reverse()), height: deck + 0.013 })
    }
  }

  function eastSpan() {
    const at = (u, y, d = 0) => [5.47 + 0.81 * u - 0.59 * d, y, -6.896 - 0.59 * u - 0.81 * d]
    beam(at(0, 0), at(0, 0.427), 0.024, 0.026, 0x8cb0ce)
    beam(at(-0.39, 0.092), at(0.435, 0.092), 0.076, 0.012, 0x5f7994)
    for (const d of [-0.036, 0.036]) {
      beam(at(-0.39, 0.1, d), at(0.435, 0.1, d), 0.004, 0.003, 0xfdb355)
      for (const extent of [-0.23, 0.385]) {
        let prev = at(0, 0.421)
        for (let i = 1; i <= 20; i++) {
          const t = i / 20
          const top = at(t * extent, 0.102 + 0.319 * (1 - t) ** 2, d * Math.sqrt(t))
          beam(prev, top, 0.003, 0.003, 0xabe0ff)
          beam(at(t * extent, 0.098, d), top, 0.001, 0.001, 0x6c85a1)
          prev = top
        }
      }
    }
    beacons.push([5.47, -6.896, 0.427])
  }

  function landmarks() {
    const ground = height(1.5727, -4.657)
    for (const sign of [-1, 1]) {
      const x = 1.5727 + 0.019 * sign,
        z = -4.657 - 0.003 * sign
      beam([x, ground + 0.43, z], [x, ground + 0.66, z], 0.009, 0.019, 0xb2b3a4)
    }
    const mast = height(2.234, -4.055) + 0.838
    beam([2.249, mast - 0.09, -4.066], [2.249, mast + 0.09, -4.066], 0.002, 0.002, 0x9edbff)
    lamp([2.249, mast + 0.09, -4.066], 0xff3016, -0.055)
    for (let j = -7; j <= 7; j++) lamp([2.415 + 0.016 * j, 0.021, -4.719 + 0.016 * j], 0xffae54, 0.055)
    for (let j = 0; j < 5; j++) {
      const a = j * 0.58 + 0.89
      const x = 2.755 + 0.132 * Math.cos(a),
        z = -2.789 - 0.132 * Math.sin(a)
      beam([x, 0, z], [x, 0.136, z], 0.004, 0.004, 0x5e6e7a)
      for (let k = -1; k <= 1; k++) lamp([x + 0.008 * k, 0.138, z], 0xcbe7ff, 0.083)
    }
  }

  function sutro() {
    const x = -2.834,
      z = -0.211,
      h = height(x, z)
    const leg = (i, t, r) => [x + r * Math.sin(2.094 * i), h + t, z + r * Math.cos(2.094 * i)]
    const rings = [
      [0, 0.052],
      [0.22, 0.028],
      [0.46, 0.044],
      [0.51, 0.045],
    ]
    for (let i = 0; i < 3; i++) {
      for (let j = 1; j < rings.length; j++) {
        const a = leg(i, ...rings[j - 1]),
          b = leg(i, ...rings[j])
        beam(a, b, 0.007, 0.007, 0x93413b)
        beam(b, leg(i + 1, ...rings[j]), 0.007, 0.007, 0xa6a8b2)
        beam(a, leg(i + 1, ...rings[j]), 0.003, 0.003, 0x697582)
      }
      beam(leg(i, 0.51, 0.045), leg(i, 0.68, 0.045), 0.005, 0.005, 0xe89e8d)
      const [a, b, c] = leg(i, 0.68, 0.045)
      beacons.push([a, c, b])
    }
  }

  span(point(-122.38995, 37.7869), point(-122.3668, 37.8085), false)
  span(point(-122.4774, 37.8093), point(-122.4791, 37.8291), true)
  eastSpan()
  sutro()
  landmarks()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      vertexColors: true,
      uniforms: { density, day, twilight, sun },
      transparent: true,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
      ${haze}
      varying vec3 vColor;
      void main(){
        float orange=step(color.b*1.47,color.r);
        vec3 steel=mix(vec3(.291,.347,.384)+color*.682,vec3(.656,.157,.073)*(.4+color.r),orange);
        if(orange>.5&&position.x>0.)steel=vec3(.72,.723,.716);
        steel*=vec3(.734,.805,.853)+sunColor()*.493*max(0.,dot(-normal,sun));
        vec3 warm=mix(color,vec3(.491,.413,.48)+.284*color,.5);
        vColor=aerial(color*(1.-day-twilight)+day*steel+twilight*warm,position);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: 'varying vec3 vColor;void main(){gl_FragColor=vec4(vColor,1.);}',
    }),
  )
  mesh.layers.enable(1)
  mesh.renderOrder = 3
  return mesh
}
