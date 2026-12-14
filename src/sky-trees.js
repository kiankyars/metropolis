import * as T from 'three'
import { haze } from './sky-atmosphere'

// Scatter canopies using the raster's park and street channels. These are
// illustrative, like the moving headlights, rather than surveyed tree positions.
export function trees(tiles, height, { density, day, twilight, sun, resolution }) {
  const points = []
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let state = 686
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  for (const tile of tiles) {
    if (tile.name !== 'sf' && tile.name !== 'oak') continue
    canvas.width = Math.round(tile.w * 43)
    canvas.height = Math.round(tile.h * 43)
    const { width: w, height: h } = canvas
    ctx.drawImage(tile.image, 0, 0, w, h)
    const pixels = ctx.getImageData(0, 0, w, h).data
    for (let i = 0; i < w * h; i++) {
      const r = pixels[4 * i],
        g = pixels[4 * i + 1]
      const park = g - r > 17 && r < 25
      if (!park && (r < 26 || r > 39 || random() > 0.146)) continue
      const x = tile.x + (((i % w) + random()) * tile.w) / w
      const z = tile.z + ((Math.floor(i / w) + random()) * tile.h) / h
      // Keep the Bay Bridge approaches clear.
      if (x > 2.46 && x < 4.97 && Math.abs(z + 3.736 + 1.181 * (x - 2.703)) < 0.085) continue
      const floor = height(x, z)
      if (floor < 0.009 || (park && floor < 0.021)) continue
      points.push(x, floor + (park ? 0.011 : 0.008), z)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const mesh = new T.Points(
    geometry,
    new T.ShaderMaterial({
      uniforms: { density, day, twilight, sun, resolution },
      transparent: true,
      vertexShader: `
      ${haze}
      uniform vec2 resolution;
      varying vec3 leaf;
      varying vec3 light;
      varying float alpha;
      void main(){
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        float seed=fract(dot(position.xz,vec2(211.,39.)));
        float scale=(.012+.015*seed)*resolution.y/gl_Position.w;
        gl_PointSize=clamp(scale,1.,32.);
        alpha=smoothstep(.64,1.95,scale)*(day+.42*twilight);
        leaf=mix(vec3(.113,.289,.143),vec3(.358,.502,.219),seed);
        leaf=aerial(leaf*(.45+.55*day),position);
        light=mat3(viewMatrix)*sun;
      }`,
      fragmentShader: `
      varying vec3 leaf;
      varying vec3 light;
      varying float alpha;
      void main(){
        vec2 xy=(gl_PointCoord-.5)*vec2(2.32,-2.);
        float r=dot(xy,xy);
        if(r>1.||alpha<.01)discard;
        float incidence=max(0.,dot(light,vec3(xy,sqrt(1.-r))));
        gl_FragColor=vec4(leaf*(.66+.64*incidence+.18*xy.y),alpha*(1.-smoothstep(.62,1.,r)));
      }`,
    }),
  )
  mesh.renderOrder = 2
  return mesh
}
