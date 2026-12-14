import * as T from 'three'
import { along } from './map-geo'

const vertexShader = `
  attribute vec4 light;
  varying vec3 vColor;
  uniform float density;
  uniform vec2 resolution;
  uniform float seconds;
  uniform float day;
  uniform float twilight;
  #ifdef TRAFFIC
    attribute vec3 target;
    attribute vec4 phase;
    varying vec2 heading;
    varying vec3 paint;
  #endif
  void main(){
    vec3 p=position;
    float intensity=1.;
    #ifdef TRAFFIC
      float u=fract(phase.x+seconds*phase.y);
      if(u<phase.z||u>=phase.w){
        gl_Position=vec4(2.,0.,0.,1.);
        gl_PointSize=1.;
        return;
      }
      p=mix(position,target,(u-phase.z)/(phase.w-phase.z));
      intensity=.28+.72*sin(u*3.14159);
    #endif
    if(light.w<0.)intensity=.41+.74*pow(.5+.5*cos(seconds*3.1+p.x),4.);
    if(light.r<0.){
      float wave=.5+.27*sin(12.*p.x+15.*p.y-seconds*.9)+.23*sin(7.*p.z+36.*p.y+seconds*.51);
      intensity=.13+1.34*smoothstep(.44,.92,wave);
    }
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    float size=abs(light.w)*resolution.y/gl_Position.w;
    gl_PointSize=clamp(size,3.,42.);
    #ifdef TRAFFIC
      vec4 delta=projectionMatrix*modelViewMatrix*vec4(target-position,0.);
      vec2 axis=(delta.xy*gl_Position.w-gl_Position.xy*delta.w)*resolution;
      heading=axis/max(length(axis),.000001);
      paint=mix(vec3(.074,.117,.16),vec3(.982,.953,.892),step(.39,phase.x));
      if(phase.x>.8)paint=vec3(.672,.158,.085);
      intensity*=1.-.88*day-.2*twilight;
    #else
      intensity*=1.-day-.27*twilight;
    #endif
    vColor=intensity*abs(light.rgb)*exp(-.73*density*gl_Position.w)*min(1.,size*.21);
  }`

const fragmentShader = `
  varying vec3 vColor;
  #ifdef TRAFFIC
    varying vec2 heading;
    varying vec3 paint;
    uniform float day;
  #endif
  void main(){
    vec2 p=gl_PointCoord-.5;
    float d=dot(p,p);
    vec3 lamps=vColor*(1.95*exp(-d*305.)+.24*exp(-d*35.));
    #ifdef TRAFFIC
      vec2 uv=abs(vec2(dot(p,heading*vec2(1.,-1.)),dot(p,heading.yx)));
      float body=day*(1.-smoothstep(.072,.117,max(.59*uv.x,uv.y)));
      float window=1.-smoothstep(.016,.032,abs(uv.x-.079));
      vec3 roof=mix(paint,vec3(.205,.278,.314),window);
      gl_FragColor=vec4(lamps+body*roof,body);
    #else
      gl_FragColor=vec4(lamps,1.);
    #endif
  }`

function lights(points, tints, { density, resolution, seconds, day, twilight }, targets, phases) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('light', new T.Float32BufferAttribute(tints, 4))
  if (targets) {
    geometry.setAttribute('target', new T.Float32BufferAttribute(targets, 3))
    geometry.setAttribute('phase', new T.Float32BufferAttribute(phases, 4))
  }
  const material = new T.ShaderMaterial({
    uniforms: { density, resolution, seconds, day, twilight },
    transparent: true,
    // Premultiplied traffic adds its lamps at night and occludes the
    // street with opaque car roofs in daylight.
    premultipliedAlpha: !!targets,
    blending: targets ? T.NormalBlending : T.AdditiveBlending,
    depthWrite: false,
    defines: targets ? { TRAFFIC: 1 } : {},
    vertexShader,
    fragmentShader,
  })
  const mesh = new T.Points(geometry, material)
  mesh.renderOrder = 4
  return mesh
}

export function streetLights(traffic, beacons, height, uniforms) {
  const points = [],
    tints = [],
    starts = [],
    ends = [],
    cars = [],
    phases = []
  const color = new T.Color()
  // Negative radius marks a blinking beacon. Negative red marks the moving
  // bands of white lamps on the Bay Bridge suspension cables.
  function lamp(p, tint, size, wave = false) {
    color.setHex(tint, T.LinearSRGBColorSpace)
    points.push(...p)
    tints.push(wave ? -color.r : color.r, color.g, color.b, size)
  }
  function meshes() {
    for (const [x, z, y] of beacons) lamp([x, y + 0.003, z], 0xff3417, -0.078)
    // Each segment owns an interval of its road's trip, so headlights can move
    // and reflect on the GPU without per-frame projection or buffer updates.
    traffic.forEach(({ points: path, length, d, height: deck }, i) => {
      if (!length) return
      if (!deck) {
        const n = Math.floor(length / 0.083)
        for (let j = 0; j < n; j++) {
          const [x, z] = along(traffic[i], (j + 0.5) / n)
          const y = height(x, z)
          if (y > 0.003) lamp([x, y + 0.009, z], i % 5 ? 0xff9943 : 0x9ed7ff, 0.028 + 0.006 * (i % 4))
        }
      }
      color.setHex(
        deck ? (i % 2 ? 0xff512c : 0xcceaff) : [0xffbd68, 0xc5e5ff, 0xff7043, 0xffcc84][i % 4],
        T.LinearSRGBColorSpace,
      )
      let prev
      path.forEach(([x, z], j) => {
        const p = [x, deck ?? height(x, z) + 0.012, z]
        if (j > 0 && d[j] > d[j - 1] && p[1] > 0.013) {
          starts.push(...prev)
          ends.push(...p)
          phases.push(
            (i * 0.618034) % 1,
            (0.031 + 0.008 * (i % 5)) / length,
            d[j - 1] / length,
            d[j] / length,
          )
          cars.push(color.r, color.g, color.b, deck ? 0.051 : 0.057)
        }
        prev = p
      })
    })
    return [lights(points, tints, uniforms), lights(starts, cars, uniforms, ends, phases)]
  }
  return { lamp, meshes }
}
