import * as T from 'three'

// Colors in this scene are authored directly in display space.
export const haze = `
uniform float density;
vec3 twilight(vec3 ray) {
  float west = pow(max(0., dot(ray.xz, vec2(-.941,.338))), 5.);
  return mix(vec3(.177,.305,.456), vec3(.506,.346,.409), west);
}
vec3 aerial(vec3 color, vec3 point) {
  vec3 ray = point - cameraPosition;
  float optical = length(ray) * density;
  float fog = 1. - exp(-optical*(.56+optical*.56));
  float high = smoothstep(.1,1.,point.y);
  return mix(color,mix(vec3(.048,.12,.217),twilight(normalize(ray)),fog),fog*(1.-.4*high*(1.-fog)));
}`

const noise = `
float hash(vec2 p) {
  vec3 t = fract(p.xyx*vec3(.1031,.1030,.0973));
  t += dot(t, t.yzx + 33.33);
  return fract((t.x + t.y) * t.z);
}
float value(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
`

const skyFragment = `
varying vec3 direction;
${haze}
${noise}
void main(){
  vec3 ray = normalize(direction);
  vec3 openWater=vec3(.009,.045,.093);
  if(ray.y<-.24){gl_FragColor=vec4(openWater,1.);return;}
  float h = max(0.,ray.y);
  vec3 gradient = mix(vec3(.012,.029,.067),vec3(.058,.138,.253),exp(-9.*h));
  vec3 color = mix(gradient,twilight(ray),exp(-27.*h));
  vec2 p = vec2(atan(ray.z,ray.x),h);
  vec2 q = vec2(ray.x*5.+ray.z*4.,65.*h);
  float band = value(q) + .56*value(q*2.78) + .23*value(q*6.73);
  float clouds = smoothstep(.8,1.45,band)*exp(-12.*h)*smoothstep(.001,.029,h);
  color = mix(color,color*.53 + vec3(.018,.026,.058),clouds);
  vec2 cell = p*102.;
  float star = hash(floor(cell));
  float dist = length(fract(cell)-.2-.6*vec2(hash(floor(cell)+1.),hash(floor(cell)-1.)));
  float size = max(.035,fwidth(p.y)*45.);
  color += smoothstep(.88,1.,star)*smoothstep(.018,.16,h)
           *exp(-dist*dist/(size*size))*vec3(.69,.81,1.);
  vec3 moon = normalize(vec3(-.831,.115,.556));
  float d = length(ray-moon);
  float disk = 1.-smoothstep(.0102,.0112,d);
  color += vec3(.32,.47,.65)*(.66*exp(-d*110.)+.19*exp(-d*21.));
  color = mix(color,vec3(1.,.965,.89)*(.985-.235*value(p*300.)),disk);
  color += (hash(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor = vec4(mix(openWater,color,smoothstep(-.24,-.02,ray.y)),1.);
}`

export function sky() {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      vertexShader: `
      varying vec3 direction;
      void main(){
        vec2 f = vec2(projectionMatrix[0].x,projectionMatrix[1].y);
        direction = vec3((position.xy+projectionMatrix[2].xy)/f,-1.)*mat3(viewMatrix);
        gl_Position = vec4(position.xy,1.,1.);
      }`,
      fragmentShader: skyFragment,
      depthWrite: false,
      depthTest: false,
    }),
  )
  mesh.frustumCulled = false
  mesh.renderOrder = -20
  return mesh
}

export const terrainVertex = `
varying vec3 vWorld;
varying vec2 vUv;
uniform float density;
void main(){
  vWorld=position;
  vUv=uv;
  float farHills = smoothstep(7.,21.,distance(cameraPosition,position))*min(1.,density*22.);
  float ridge = .75+.16*sin(position.x*3. + position.z)+.09*sin(position.z*5.);
  vWorld.y *= 1.+.68*farHills*ridge;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(vWorld,1.);
}`

export const terrainFragment = `
uniform sampler2D tile;
uniform float seconds;
uniform float feather;
uniform sampler2D reflection;
uniform vec2 resolution;
varying vec3 vWorld;
varying vec2 vUv;
${haze}
${noise}

vec3 bay(vec3 ray) {
  float grazing = 1.-abs(ray.y);
  vec2 uv = gl_FragCoord.xy/resolution;
  vec2 p = gl_FragCoord.xy + viewMatrix[0].z*vec2(-550.,120.)+seconds*vec2(.21,.54);
  float chop = value(p*vec2(.067,.57))-.5;
  float ripples = value(p*vec2(.27,.86))-.5;
  float swell = value(p*vec2(.021,.106))-.5;
  vec2 scatter = vec2(.005*swell+.005*ripples,.064*chop+.033*ripples+.034*swell);
  vec3 mirror = texture2D(reflection,uv+scatter).rgb;
  mirror += .51*texture2D(reflection,uv+scatter*1.9).rgb;
  mirror += .36*texture2D(reflection,uv+vec2(scatter.x,.06*chop+.09*swell-.025)).rgb;
  vec3 water = vec3(.009,.045,.093)+vec3(.025,.089,.147)*pow(grazing,4.)*(1.+.38*chop);
  water += vec3(.011,.018,.027)*(swell+chop+ripples);
  vec2 glint = normalize(ray.xz)+vec2(.831,-.556);
  water += vec3(.104,.15,.184)*exp(-dot(glint,glint)*370.)*max(0.,.18+chop+2.*ripples)*grazing;
  return water + mirror * max(.05,.50+chop*.83+ripples*.54)*grazing;
}

void main(){
  vec3 base = texture2D(tile,vUv).rgb;
  float margin = min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y));
  vec3 ray = normalize(vWorld-cameraPosition);
  float water = (1.-smoothstep(.027,.062,base.r))*(1.-smoothstep(.002,.02,vWorld.y));
  vec2 b = vWorld.xz-vec2(2.703,-3.736);
  if(b.x>.24 && b.x<2.03 && abs(b.y+1.181*b.x)<.08)water=1.;
  vec2 g = vWorld.xz-vec2(-4.995,-6.232);
  if(g.y<-.15 && g.y>-1.87 && abs(g.x-.068*g.y)<.05)water=1.;
  float lamps = max(0.,base.r-.082);
  float sparkle = hash(floor(vWorld.xz*54.));
  vec3 land = max(vec3(.007,.019,.042),(base-vec3(.067,.103,.15))*vec3(1.08,1.07,1.08)+vec3(.029,.057,.098));
  land += vec3(1.,.55,.13)*lamps*(.12+1.22*sparkle*sparkle);
  if(water>0.)land=mix(land,bay(ray),water);
  gl_FragColor=vec4(aerial(land,vWorld),smoothstep(.0,feather,margin));
}`
