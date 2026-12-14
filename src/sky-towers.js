import * as T from 'three'
import earcut from 'three/src/extras/lib/earcut.js'
import { elevation } from './map-geo'
import { shadows } from './sky-daylight'
import { haze } from './sky-atmosphere'

const vertexShader = `
attribute vec4 wall;
varying vec3 vWorld;
varying vec4 vWall;
void main(){
  vWall=wall;
  vWorld=position;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragmentShader = `
${haze}
${shadows}
uniform float seconds;
varying vec3 vWorld;
varying vec4 vWall;
float rand(vec2 n) {
  vec3 p = fract(vec3(n.xyx)*vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
void main() {
  vec2 cell = vWall.xy;
  float id = abs(vWall.w);
  float floors = vWall.z;
  float face = fract(id);
  float building = floor(id);
  float tint = rand(vec2(building,1.));
  float height = smoothstep(3.,46.,floors);
  vec2 footprint=fwidth(cell);
  float t = cell.y/floors;
  float exposure=day+twilight;
  vec3 normal=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  vec3 view=normalize(cameraPosition-vWorld);
  if(dot(view,normal)<0.)normal=-normal;
  float direct=max(0.,dot(normal,sun));
  float lit=exposure>0.?visibility(vWorld):1.;
  vec3 beam=sunColor()*(.113+.62*direct)*lit*sunlit();
  if(vWall.w<0.){
    float tone=.46+tint*.86 + .25*height;
    vec3 roof=vec3(.132,.195,.262)*tone;
    if(tint>.93 && height>.1)roof+=vec3(.23,.11,.042);
    vec3 paint=mix(vec3(.53,.531,.52),vec3(.986,.965,.905),tint);
    if(tint>.91)paint*=vec3(1.,.67,.51);
    vec3 sunlight=paint*(vec3(.56,.62,.69)+beam);
    vec3 afterglow=paint*(vec3(.29,.288,.412)+beam)+roof*.63;
    roof=roof*(1.-exposure)+day*sunlight+twilight*afterglow;
    gl_FragColor=vec4(aerial(roof,vWorld),1.);
    return;
  }
  vec2 room=floor(cell);
  float floorLight=rand(vec2(building,room.y));
  float windowLight=rand(room+building);
  float roomLit=step(.84-.26*floorLight+.1*tint,windowLight);
  float strip=step(.865,floorLight);
  vec2 f=abs(fract(cell)-.5);
  vec2 aa=clamp(footprint*.45,.04,.5);
  vec2 aperture=vec2(.28+.10*tint,.235+.145*floorLight);
  vec2 mask=1.-smoothstep(aperture-aa,aperture+aa,f);
  float coverage=mask.x*mask.y;
  float width=max(footprint.x,footprint.y);
  float lights=max(roomLit,.82*strip)*mix(coverage,.415,smoothstep(.55,1.65,width));
  lights=mix(lights,.04+.14*floorLight,smoothstep(1.2,3.6,width));
  vec3 gold=mix(vec3(1.,.522,.15),vec3(1.,.88,.67),floorLight);
  vec3 ice=mix(vec3(.32,.714,1.),vec3(.88,.955,1.),windowLight);
  vec3 panes=mix(gold,ice,step(.62-.21*height,tint));
  vec3 glass=mix(vec3(.007,.018,.044),vec3(.078,.127,.204),face);
  vec3 color=glass*(.62+.49*t)+panes*lights*(.54+.46*floorLight+.32*height);
  color+=vec3(.017,.079,.146)*height*t*t*(.28+face);
  if(floors>9.){
    float top=floors-cell.y;
    vec3 accent=mix(vec3(1.,.53,.19),vec3(.22,.75,1.),step(.43,tint));
    if(building==1.){
      float crown=smoothstep(.846,.90,t);
      color+=vec3(.022,.145,.21)*(.3+face)*t;
      float mist=.5+.25*sin(.32*cell.x+.53*cell.y-seconds*.34)
                 +.25*sin(.12*cell.x+.93*cell.y+seconds*.52);
      vec3 leds=mix(vec3(.052,.36,.81),vec3(.79,1.,1.),smoothstep(.90,1.,t+.051*mist));
      color=mix(color,leds*(.65+.39*face+.14*mist+.045*sin(cell.y*6.28)),crown);
    }else if(building==2.){
      color+=vec3(.35,.32,.26)*(.3+.7*face);
      color=mix(color,vec3(1.,.90,.63),smoothstep(.70,.83,t));
    }else if(building==3.){
      float r=fract(cell.x/10.);
      float brace=abs(abs(r-.5)-abs(fract(t*3.)-.5));
      color+=vec3(.34,.58,.74)*(1.-smoothstep(.015,.067,brace));
      color+=vec3(.79,.86,1.)*exp(-top*1.2);
    }else if(building==4.){
      color=vec3(1.,.73,.42)*(.31+.64*face);
      if(t>.79&&t<.94) color*=.27+.56*mask.x;
    }else if(building==5.){
      color+=vec3(.48,.265,.097)*(.55+.55*face);
      if(abs(t-.65)<.043)color=vec3(1.,.88,.58);
    }else if(building==6.){
      color+=vec3(1.,.73,.36)*(.18+.9*exp(-top*1.4));
      color+=vec3(.46,.37,.18)*step(.945,fract(cell.x*.34));
    }else{
      if(tint>.68 || tint<.18) color+=accent*exp(-top*1.45)*.95;
      if(tint>.87) color+=accent*.36*step(.952,fract(cell.x*.33));
    }
  }
  if(exposure>0.){
    // The street darkens the lowest floors. Glass catches the sky and a
    // narrow sun highlight that moves with the camera around each tower.
    float occlusion=.65+.35*smoothstep(0.,.22,vWorld.y);
    float sideLight=.644+.43*face;
    float glazing=smoothstep(.47,.66,tint)*height;
    if(building==1.||building==3.)glazing=1.;
    vec3 paint=mix(vec3(.989,.957,.897),vec3(.65,.66,.695),tint);
    if(tint>.24&&tint<.34)paint=vec3(.747,.488,.371);
    if(building==2.||building==4.||building==5.)paint=vec3(1.,.976,.882);
    if(building==6.)paint=vec3(.87,.78,.615);
    vec3 reflected=reflect(-view,normal);
    float spec=pow(max(0.,dot(reflected,sun)),145.)*lit*sunlit();
    float edge=pow(1.-abs(dot(view,normal)),3.);
    float reflection=clamp(.133+.46*face+.33*t+.36*reflected.y+.294*edge,0.,1.);
    vec3 pane=mix(vec3(.026,.092,.154),vec3(.532,.816,.978),reflection);
    pane+=spec*sunColor()*1.08;
    float grain=.733+.211*floorLight+.152*windowLight;
    pane*=grain*(.79+.21*lit);
    float windows=mix(coverage,.37,smoothstep(.55,1.48,width));
    vec3 concrete=paint*(vec3(.567,.628,.716)*sideLight+beam);
    vec3 stone=mix(concrete,pane*.73,windows*(.83+.15*tint));
    vec3 curtain=mix(pane,concrete,.06+.134*(1.-mask.y));
    vec3 wall=mix(stone,curtain,glazing);
    if(building==1.){
      wall*=vec3(.69,.868,1.);
      wall+=.116*vec3(.818,.949,1.)*(1.-mask.y);
      wall=mix(wall,mix(pane,vec3(.582,.739,.852),.37),smoothstep(.855,.899,t));
    }else if(building==2.){
      wall=mix(wall,concrete,smoothstep(.61,.737,t));
    }else if(building==3.){
      float brace=abs(abs(fract(cell.x/10.)-.5)-abs(fract(t*3.)-.5));
      wall=mix(wall,vec3(.815,.91,.945),1.-smoothstep(.015,.062,brace));
    }else if(building==4.||building==5.){
      wall=(t>.76&&t<.94)?wall:concrete;
    }
    vec3 dusk=paint*vec3(.226,.213,.326)*sideLight+paint*beam;
    vec3 rose=mix(vec3(.327,.383,.644),vec3(.986,.531,.301),solarGlow(reflected));
    dusk=mix(dusk,rose*grain*(.31+.69*reflection)+spec*sunColor(),glazing*.81);
    color=color*(1.-day-.21*twilight)+(wall*day+dusk*twilight)*occlusion;
  }
  gl_FragColor=vec4(aerial(color,vWorld),1.);
}`

// Preserve the outline of small houses while dropping sub-pixel recesses.
function simplify(pts) {
  for (let i = pts.length - 1; i >= 0 && pts.length > 4; i--) {
    const n = pts.length
    const [x, z] = pts[i],
      [a, b] = pts[(i + n - 1) % n],
      [c, d] = pts[(i + 1) % n]
    const u = c - a,
      v = d - b,
      cross = (x - a) * v - (z - b) * u
    if (cross * cross < 0.002 ** 2 * (u * u + v * v)) pts.splice(i, 1)
  }
}

function mesh(blocks, tiles, beacons, material, clearance) {
  const size = blocks.reduce((n, b) => n + b.pts.length * (b.profile?.length - 1 || 1), 0)
  const p = new Float32Array(size * 15)
  const attr = new Float32Array(size * 20)
  const index = size * 5 > 65535 ? new Uint32Array(size * 9) : new Uint16Array(size * 9)
  let count = 0,
    idx = 0
  function vertex(x, y, z, u, v, t, id) {
    const a = count * 3,
      b = count * 4
    p[a] = x
    p[a + 1] = y
    p[a + 2] = z
    attr[b] = u
    attr[b + 1] = v
    attr[b + 2] = t
    attr[b + 3] = id
    count++
  }
  for (const { x, z, h, base, pts, id, profile } of blocks) {
    const n = pts.length
    const ground = elevation(tiles, x, z)
    const exaggeration = 0.0023 + 0.00112 * Math.min(1, h / 150)
    const high = ground + h * exaggeration
    const low = ground + base * exaggeration - (base ? 0 : 0.01)
    const floors = Math.max(1, Math.round((h - base) / 4))
    const spread = 1 + 0.29 * Math.min(1, h / 145)
    const levels = profile || [
      [0, spread],
      [1, spread],
    ]
    if (h > 36) clearance.push([x, z, high])
    if (h > 155) beacons.push([x, z, high])
    let u = 0
    for (let i = 0; i < n; i++) {
      const [ax, az] = pts[i],
        [bx, bz] = pts[(i + 1) % n]
      const dx = bx - ax,
        dz = bz - az
      const len = Math.hypot(dx, dz)
      if (!len) continue
      const shade = id + 0.49 + (0.41 * (0.7 * dx - 0.7 * dz)) / len
      const w = id === 3 ? 10 : Math.max(1, Math.round(len / 0.0044))
      for (let j = 1; j < levels.length; j++) {
        const a = count
        for (let k = j - 1; k <= j; k++) {
          const [t, s] = levels[k],
            y = low + t * (high - low)
          vertex(x + (ax - x) * s, y, z + (az - z) * s, u, t * floors, floors, shade)
          vertex(x + (bx - x) * s, y, z + (bz - z) * s, u + w, t * floors, floors, shade)
        }
        index[idx++] = a
        index[idx++] = a + 2
        index[idx++] = a + 1
        index[idx++] = a + 2
        index[idx++] = a + 3
        index[idx++] = a + 1
      }
      u += w
    }
    const offset = count,
      s = levels.at(-1)[1]
    for (const [a, b] of pts) vertex(x + (a - x) * s, high, z + (b - z) * s, 0, 0, floors, -id)
    const triangles = n === 4 ? [0, 1, 2, 0, 2, 3] : earcut(pts.flat())
    for (let i = triangles.length - 1; i >= 0; i--) index[idx++] = triangles[i] + offset
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(p, 3))
  geometry.setAttribute('wall', new T.BufferAttribute(attr, 4))
  geometry.setIndex(new T.BufferAttribute(index.subarray(0, idx), 1))
  const mesh = new T.Mesh(geometry, material)
  mesh.layers.enable(1)
  mesh.renderOrder = 1
  return mesh
}

function landmark(id, x, z, h, r, n, profile) {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n + 0.95
    return [x + r * Math.sin(a), z - r * Math.cos(a)]
  })
  return { id, x, z, h, base: 0, pts, profile }
}

export function towers(world, waterfront, blocks, tiles, beacons, uniforms, clearance) {
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
  })
  const districts = new Map()
  // Salesforce, Transamerica, 181 Fremont, Coit Tower and the Ferry Building
  // use tapered profiles in place of stacked, overlapping map footprints.
  const tall = [
    landmark(1, 2.0877, -4.0572, 326, 0.044, 32, [
      [0, 1],
      [0.28, 1],
      [0.63, 0.925],
      [0.83, 0.826],
      [0.96, 0.71],
      [1, 0.61],
    ]),
    landmark(2, 1.5727, -4.657, 260, 0.071, 4, [
      [0, 1],
      [0.71, 0.34],
      [0.71, 0.21],
      [1, 0.022],
    ]),
    landmark(3, 2.234, -4.055, 245, 0.033, 4, [
      [0, 1],
      [0.62, 0.97],
      [1, 0.82],
    ]),
    landmark(4, 1.304, -5.46, 64, 0.013, 16, [
      [0, 1],
      [0.76, 0.81],
      [0.78, 1.03],
      [1, 0.97],
    ]),
    landmark(5, 2.381, -4.688, 61, 0.017, 4, [
      [0, 1],
      [0.72, 1],
      [0.74, 1.1],
      [0.77, 0.83],
      [0.91, 0.76],
      [1, 0.23],
    ]),
  ]
  const landmarkSites = tall.slice(1)
  blocks.forEach((block, k) => {
    const { pts, h } = block
    let x = 0,
      z = 0
    for (const [a, b] of pts) {
      x += a
      z += b
    }
    x /= pts.length
    z /= pts.length
    if (
      h > 300 ||
      (h > 40 && landmarkSites.some((b) => Math.abs(x - b.x) < 0.007 && Math.abs(z - b.z) < 0.007))
    )
      return
    // Bridge towers and Sutro's steelwork are rendered as trusses.
    if (Math.abs(x - 5.47) < 0.01 && Math.abs(z + 6.896) < 0.01) return
    if (Math.abs(x + 5.038) < 0.025 && Math.abs(z + 6.757) < 0.02) return
    if (Math.abs(x + 2.834) < 0.012 && Math.abs(z + 0.211) < 0.012) return
    if (x > 3 && x < 4.6 && Math.abs(z + 3.736 + 1.181 * (x - 2.703)) < 0.01) return
    const embarcadero = h > 105 && x > 1.81 && x < 2.18 && Math.abs(z + 4.64) < 0.074
    block.x = x
    block.z = z
    block.id = embarcadero ? 6 : 7 + (k % 977)
    if (h > 14) return tall.push(block)
    simplify(pts)
    const key = Math.floor(x / 2) + 100 * Math.floor(z / 2)
    if (!districts.has(key)) districts.set(key, [])
    districts.get(key).push(block)
  })
  waterfront.add(mesh(tall, tiles, beacons, material, clearance))
  for (const group of districts.values()) world.add(mesh(group, tiles, beacons, material, clearance))
}
