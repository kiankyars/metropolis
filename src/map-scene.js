import * as T from 'three'
import earcut from 'three/src/extras/lib/earcut.js'
import {gunzipSync} from 'fflate'
import {point,unit,layers,elevation,elevationMap,measure,mix} from './map-geo'

const terrainVertex = `
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  vWorld = position;
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`
const terrainFragment = `
uniform sampler2D tile;
varying vec3 vWorld;
varying vec2 vUv;
void main(){
  vec3 base = texture2D(tile,vUv).rgb;
  float margin = min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y));
  float water = 1.-smoothstep(.028,.048,base.r);
  vec2 p = vWorld.xz;
  vec2 reflection = vec2(p.x - 2.9, p.y + 4.6);
  float scatter = .10 + .4*fract(52.982*fract(dot(floor(p*vec2(34.,126.)),vec2(.06711056,.00583715))));
  scatter += .12*sin(107.*p.y+14.*sin(p.x*5.)) + .12*cos(57.*p.y+17.*sin(p.x*3.));
  vec3 bay = vec3(.016,.054,.098) + vec3(.025,.15,.205)*exp(-.14*dot(reflection,reflection))*(.15+.6*scatter);
  bay += vec3(.02,.04,.06)*exp(-.007*dot(p,p))*scatter;
  base = mix(base, bay, water);
  base = max(vec3(.015,.036,.065), (base-vec3(.069,.098,.14))*vec3(1.23,1.19,1.08)+vec3(.063,.095,.15));
  gl_FragColor = vec4(base,smoothstep(.0,.03,margin));
}`
const towerVertex = `
attribute vec4 wall;
varying vec4 vWall;
void main(){
  vWall=wall;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const towerFragment = `
varying vec4 vWall;
float rand(vec2 n) {
  vec3 p = fract(vec3(n.xyx)*vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
void main() {
  vec2 cell = vWall.xy;
  float id = abs(vWall.w);
  float height = vWall.z;
  float face = fract(id);
  float building = floor(id);
  float tint = rand(vec2(building,1.));
  if(vWall.w<0.){
    float tone=.5+tint*.6 + .38*height;
    vec3 roof=vec3(.194,.249,.314)*tone;
    if(tint>.94 && height>.34)roof+=vec3(.28,.20,.16);
    gl_FragColor=vec4(roof,1.);
    return;
  }
  vec2 windowIndex=floor(cell);
  float floorLight=rand(vec2(building,windowIndex.y));
  float win=rand(windowIndex+building);
  float lit=step(.65+.16*tint-.23*floorLight,win);
  float strip=step(.88,floorLight);
  vec2 f=abs(fract(cell)-.5);
  vec2 mask=1.-smoothstep(vec2(.29,.20),vec2(.46,.40),f);
  float coverage=clamp(max(fwidth(cell.x),fwidth(cell.y))*.36,0.,1.);
  float lights=max(lit,.66*strip)*mix(mask.x*mask.y,.38,coverage);
  lights=mix(lights,.12 + .12*floorLight,clamp(coverage*2.-1.,0.,1.));
  vec3 windowColor=mix(vec3(1.,.76,.46),vec3(.64,.86,1.),step(.58,tint));
  vec3 glass=mix(vec3(.035,.054,.078),vec3(.12,.174,.243),face);
  vec3 color=glass*(.8+height*.8)+windowColor*lights*(.47+.46*floorLight+.32*height);
  color+=vec3(.02,.062,.118)*pow(height,3.);
  gl_FragColor=vec4(color,1.);
}`

function plane(tile,tiles) {
  const {w,h,x,z,steps}=tile
  const geometry=new T.PlaneGeometry(w,h,steps,Math.round(steps*h/w))
  const pos=geometry.attributes.position
  for(let i=0;i<pos.count;i++){
    const u=x+w/2+pos.getX(i), v=z+h/2-pos.getY(i)
    pos.setXYZ(i,u,elevation(tiles,u,v),v)
  }
  const raster=new T.Texture(tile.image)
  raster.anisotropy=4
  raster.needsUpdate=true
  const material = new T.ShaderMaterial({
    vertexShader:terrainVertex,fragmentShader:terrainFragment,
    uniforms:{tile:{value:raster}},side:T.FrontSide,transparent:true,depthTest:false,
  })
  const ground=new T.Mesh(geometry,material)
  ground.renderOrder=tiles.indexOf(tile)-10
  return ground
}

function unpack(bytes,tile,isBlock){
  const raw=new Uint16Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/2)
  const result=[]
  const scale=unit/4096
  for(let i=0;i<raw.length;){
    const n=raw[i++]
    const h=isBlock?raw[i++]:0, base=isBlock?raw[i++]:0
    const pts=[]
    for(let j=0;j<n;j++){
      pts.push([tile.x+(raw[i++]-256)*scale,tile.z+(raw[i++]-256)*scale])
    }
    result.push(isBlock ? {h,base,pts} : measure(pts))
  }
  return result
}

function towers(blocks,tiles,beacons) {
  const size=blocks.reduce((n,b)=>n+b.pts.length,0)
  const p=new Float32Array(size*15)
  const attr=new Float32Array(size*20)
  const index=new Uint32Array(size*9)
  let count=0,idx=0
  function vertex(x,y,z,u,v,t,id){
    const a=count*3,b=count*4
    p[a]=x;p[a+1]=y;p[a+2]=z
    attr[b]=u;attr[b+1]=v;attr[b+2]=t;attr[b+3]=id
    count++
  }
  for(let k=0;k<blocks.length;k++){
    const {h,base,pts}=blocks[k]
    const n=pts.length
    let x=0,z=0
    for(const [a,b] of pts){x+=a;z+=b}
    x/=n;z/=n
    const ground=elevation(tiles,x,z)
    const exaggeration= .00263+.00148*Math.min(1,h/155)
    const high=ground+h*exaggeration
    const low=ground+base*exaggeration-(base?0:.012)
    const floors=(h-base+1)/4
    const variation=(k%521)+1
    if(h>155)beacons.push([x,z,high])
    const factor=Math.min(1,h/225)
    for(let i=0;i<n;i++){
      const [ax,az]=pts[i], [bx,bz]=pts[(i+1)%n]
      const dx=bx-ax,dz=bz-az
      const len=Math.hypot(dx,dz)
      if(!len)continue
      const shade=variation+.49+.41*(.7*dx-.7*dz)/len
      const w=Math.max(1,len/.0055)
      const a=count
      vertex(ax,low,az,0,0,0,shade)
      vertex(bx,low,bz,w,0,0,shade)
      vertex(ax,high,az,0,floors,factor,shade)
      vertex(bx,high,bz,w,floors,factor,shade)
      index[idx++]=a; index[idx++]=a+1; index[idx++]=a+2
      index[idx++]=a+2; index[idx++]=a+1; index[idx++]=a+3
    }
    const offset=count
    for(const [a,b] of pts) vertex(a,high,b,0,0,factor,-variation)
    const triangles=n===4?[0,1,2,0,2,3]:earcut(pts.flat())
    for(const i of triangles) index[idx++]=i+offset
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(p,3))
  geometry.setAttribute('wall',new T.BufferAttribute(attr,4))
  geometry.setIndex(new T.BufferAttribute(index.subarray(0,idx),1))
  const material=new T.ShaderMaterial({
    vertexShader:towerVertex,fragmentShader:towerFragment,side:T.DoubleSide,
    transparent:true,forceSinglePass:true
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.renderOrder=1
  return mesh
}

function bridges(beacons,traffic) {
  const xyz=[], rgb=[]
  const segment=(a,b,c)=>{
    xyz.push(...a,...b)
    const color=new T.Color(c)
    rgb.push(color.r,color.g,color.b,color.r,color.g,color.b)
  }
  function span(start,end,golden) {
    const [x,z]=start, dx=end[0]-x, dz=end[1]-z, length=Math.hypot(dx,dz)
    const at=(r,height,d=0)=>[x+dx*r-d*dz/length,height,z+dz*r+d*dx/length]
    const deck=.19, tower=golden?.73:.60
    const scheme=golden?[0,.19,.81,1]:[0,.115,.385,.5,.615,.885,1]
    const steel=golden?0xf07047:0x98aebf
    for(const d of [-.030,.030]){
      segment(at(0,deck,d),at(1,deck,d),0xffd89a)
      segment(at(0,deck-.018,d),at(1,deck-.018,d),0x72899c)
      for(let i=1;i<scheme.length-1;i++){
        const t=scheme[i]
        const center=t===.5
        const h=center?deck+.04:tower
        for(const offset of [-.009,.009]) segment(at(t+offset/length,-.005,d),at(t+offset/length,h,d),steel)
        for(let k=0;k<5;k++) segment(at(t,h-.028-k*.066,-d),at(t,h-.028-k*.066,d),steel)
        const [a,b,c]=at(t,h,d)
        beacons.push([a,c,b])
      }
      for(let i=0;i<scheme.length-1;i++){
        const l=scheme[i],r=scheme[i+1]
        const isAnchor=t=>t===0||t===1||t===.5
        const N=Math.round((r-l)*length/.038)
        let prev
        for(let j=0;j<=N;j++){
          const r0=j/N, t=mix(l,r,r0)
          const sag=isAnchor(l)?r0:isAnchor(r)?1-r0:(2*r0-1)
          const y=deck+.038+(tower-deck-.038)*sag*sag
          const top=at(t,y,d)
          if(prev)segment(prev,top,golden?0xe47240:0xe4f1f5)
          segment(at(t,deck,d),top,golden?0x9d432a:0x607689)
          prev=top
        }
      }
    }
    for(let i=0;i<32;i++)traffic.push({...measure(i%2?[start,end]:[end,start]),height:deck+.015})
  }
  span(point(-122.38995,37.7869),point(-122.3668,37.8085),false)
  span(point(-122.4774,37.8093),point(-122.4791,37.8291),true)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  const mesh=new T.LineSegments(geometry,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.86}))
  mesh.renderOrder=2
  return mesh
}

async function raster(url){
  const image=new Image()
  image.src=url
  await image.decode()
  return image
}
async function binary(url){
  const resp=await fetch(url)
  if(!resp.ok)throw Error(url)
  const bytes=new Uint8Array(await resp.arrayBuffer())
  return bytes[0]===31 && bytes[1]===139 ? gunzipSync(bytes) : bytes
}

export async function createScene(canvas) {
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:true})
  const renderer=gl?new T.WebGLRenderer({canvas,context:gl}):null
  const flat=!renderer&&canvas.getContext('2d')
  const camera=new T.PerspectiveCamera(26,1,.025,560)
  const world=new T.Scene()
  world.background=new T.Color(0x06111f)
  const traffic=[],beacons=[],blocks=[]
  const tiles=await Promise.all(layers.map(async tile=>{
    const base='/maps/'+tile.name
    const rich=['sf','oak','sfo'].includes(tile.name)
    const [image,dem,b,c]=await Promise.all([
      raster(base+'.webp'), raster(base+'-dem.png'),
      rich && binary(base+'-blocks.gz'),rich && binary(base+'-traffic.gz')
    ])
    return {...tile,image,dem:elevationMap(dem),b,c}
  }))
  for(const tile of tiles){
    if(!tile.b)continue
    if(renderer)blocks.push(...unpack(tile.b,tile,true))
    traffic.push(...unpack(tile.c,tile,false))
    delete tile.b;delete tile.c
  }
  const height=(x,z)=>renderer?elevation(tiles,x,z):0
  if(renderer){
    for(const tile of tiles)world.add(plane(tile,tiles))
    blocks.sort((a,b)=>b.h-a.h)
    world.add(towers(blocks,tiles,beacons),bridges(beacons,traffic))
  }
  const vector=new T.Vector3()
  let w,h,dpr,cx,cy,state
  function project(p,y=height(...p)) {
    if(flat){
      const {x,z,angle,span,pitch}=state
      const c=Math.cos(angle),s=Math.sin(angle),u=(p[0]-x)*h/span,v=(p[1]-z)*h/span
      return [cx+c*u-s*v,cy+(s*u+c*v)*Math.cos(pitch)]
    }
    vector.set(p[0],y,p[1]).project(camera)
    if(vector.z>1 || vector.z< -1)return [-1e5,-1e5]
    return [(vector.x+1)*w/2,(1-vector.y)*h/2]
  }
  function render(view,screen) {
    const {x,z,angle,pitch,span}=state=view
    if(w!==screen.w||h!==screen.h||dpr!==screen.dpr) {
      ;({w,h,dpr}=screen)
      if(renderer){
        renderer.setPixelRatio(dpr)
        renderer.setSize(w,h,false)
      }else{
        canvas.width=w*dpr;canvas.height=h*dpr
      }
    }
    ;({cx,cy}=screen)
    if(renderer) {
      const d=span/(2*Math.tan(camera.fov*Math.PI/360))
      const r=d*Math.sin(pitch)
      camera.position.set(x+r*Math.sin(angle),d*Math.cos(pitch)+.07,z+r*Math.cos(angle))
      camera.lookAt(x,.07,z)
      camera.setViewOffset(w,h,w/2-cx,h/2-cy,w,h)
      camera.updateMatrixWorld()
      renderer.render(world,camera)
    } else {
      flat.setTransform(dpr,0,0,dpr,0,0)
      flat.fillStyle='#071422'
      flat.fillRect(0,0,w,h)
      flat.translate(cx,cy)
      flat.scale(h/span,h/span*Math.cos(pitch))
      flat.rotate(angle)
      flat.translate(-x,-z)
      for(const tile of tiles)flat.drawImage(tile.image,tile.x,tile.z,tile.w,tile.h)
    }
  }
  function dispose(){
    world.traverse(obj=>{
      obj.geometry?.dispose()
      obj.material?.uniforms?.tile?.value.dispose()
      obj.material?.dispose()
    })
    renderer?.dispose()
  }
  return {height,project,render,dispose,beacons,traffic}
}
