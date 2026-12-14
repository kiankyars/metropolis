import * as T from 'three'
import { sunlight, shadows } from './sky-daylight'

// Colors in this scene are authored directly in display space.
export const haze = `
${sunlight}
uniform float density;
vec3 nightSky(vec3 ray) {
  float west = pow(max(0., dot(ray.xz, vec2(-.941,.338))), 5.);
  return mix(vec3(.177,.305,.456), vec3(.506,.346,.409), west);
}
float solarGlow(vec3 ray){
  return pow(max(0.,dot(ray,sun)),5.);
}
vec3 solarHalo(vec3 ray){
  float low=goldenHour();
  vec3 apparent=normalize(sun+vec3(0.,.009*low,0.));
  float d=length(ray-apparent);
  float bloom=.192*exp(-d*18.)+.071*exp(-d*4.);
  return mix(vec3(.63,.82,.98),vec3(.97,.491,.153),low)*bloom;
}
vec3 horizon(vec3 ray){
  float glow=solarGlow(ray);
  vec3 blue=mix(vec3(.777,.897,.961),vec3(.998,.849,.675),glow*goldenHour());
  vec3 dusk=mix(vec3(.949,.613,.594),vec3(1.,.768,.428),glow);
  return mix(dusk,blue,day);
}
vec3 aerial(vec3 color, vec3 point) {
  vec3 ray = point - cameraPosition;
  float optical = length(ray) * density;
  float fog = 1. - exp(-optical*(.56+optical*.56));
  float high = smoothstep(.1,1.,point.y);
  vec3 dir=normalize(ray);
  vec3 close=vec3(.048,.12,.217)*(1.-day-twilight)+vec3(.36,.66,.87)*day+
    mix(vec3(.482,.371,.557),vec3(1.,.508,.298),solarGlow(dir))*twilight;
  vec3 farColor=mix(nightSky(dir),horizon(dir)+solarHalo(dir),day+twilight);
  float aerialFog=fog*(1.-.4*high*(1.-fog));
  aerialFog*=1.-.36*day*(1.-fog*fog);
  return mix(color,mix(close,farColor,fog),aerialFog);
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
uniform float seconds;
float vapor(vec2 q){
  mat2 r=mat2(1.65,1.21,-1.21,1.65);
  float f=.53*value(q);
  q=r*q; f+=.265*value(q);
  q=r*q; f+=.13*value(q);
  q=r*q; f+=.065*value(q);
  q=r*q; f+=.034*value(q);
  return f;
}
vec3 daylightSky(vec3 ray){
  float h=max(0.,ray.y);
  float glow=solarGlow(ray);
  float warmth=goldenHour();
  float u=exp(-6.*h);
  float v=exp(-14.*h);
  vec3 blue=mix(vec3(.102,.427,.817),vec3(.55,.803,.974),u);
  blue=mix(blue,vec3(.957,.759,.594),warmth*glow*u);
  vec3 dusk=mix(vec3(.138,.212,.454),vec3(.69,.414,.581),exp(-8.*h));
  dusk+=vec3(.45,.18,.008)*glow*u;
  vec3 color=mix(dusk,blue,day);
  color=mix(color,horizon(ray),v);
  // Project two cloud decks onto the sky, with a warm rim toward the sun.
  vec2 coord=ray.xz/(h+.054)+seconds*vec2(.002,.0005);
  float veil=vapor(coord*vec2(.35,2.35)+4.);
  float cloud=vapor(coord*.79+veil*.53);
  float mist=smoothstep(.53,.84,veil)*smoothstep(.001,.063,h);
  float body=smoothstep(.493,.694,cloud)*smoothstep(.011,.073,h);
  float feather=smoothstep(.622,.821,cloud);
  vec3 silver=mix(vec3(.993,.588,.43),vec3(1.,.976,.93),day);
  vec3 shade=mix(vec3(.426,.354,.551),vec3(.636,.809,.96),day);
  vec3 rim=mix(silver,shade,feather*(1.-.62*glow));
  color=mix(color,rim,.24*mist+.61*body);
  vec3 apparent=normalize(sun+vec3(0.,.009*warmth,0.));
  float d=length(ray-apparent);
  color+=solarHalo(ray);
  float disk=1.-smoothstep(.0103,.0118,d);
  color=mix(color,vec3(1.,1.,.922),disk);
  return color;
}
void main(){
  vec3 ray = normalize(direction);
  vec3 openWater=vec3(.009,.045,.093);
  openWater=mix(openWater,vec3(.103,.472,.661),day)+twilight*vec3(.142,.158,.239);
  if(ray.y<-.24){gl_FragColor=vec4(openWater,1.);return;}
  float h = max(0.,ray.y);
  vec3 gradient = mix(vec3(.012,.029,.067),vec3(.058,.138,.253),exp(-9.*h));
  vec3 color = mix(gradient,nightSky(ray),exp(-27.*h));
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
  if(day+twilight>0.)color=mix(color,daylightSky(ray),day+twilight);
  color += (hash(gl_FragCoord.xy)-.5)/255.;
  gl_FragColor = vec4(mix(openWater,color,smoothstep(-.24,-.02,ray.y)),1.);
}`

export function sky({ day, twilight, sun, seconds }) {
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
      uniforms: { day, twilight, sun, seconds },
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

${shadows}
vec3 bay(vec3 ray, float shade) {
  float grazing = 1.-abs(ray.y);
  vec2 uv = gl_FragCoord.xy/resolution;
  vec2 p = gl_FragCoord.xy + viewMatrix[0].z*vec2(-550.,120.)+seconds*vec2(.21,.54);
  float chop = value(p*vec2(.067,.57))-.5;
  float ripples = value(p*vec2(.27,.86))-.5;
  float swell = value(p*vec2(.021,.106))-.5;
  vec2 scatter = vec2(.005*swell+.005*ripples,.064*chop+.033*ripples+.034*swell);
  vec4 mirror = texture2D(reflection,uv+scatter);
  mirror += .51*texture2D(reflection,uv+scatter*1.9);
  mirror += .36*texture2D(reflection,uv+vec2(scatter.x,.06*chop+.09*swell-.025));
  vec3 water = vec3(.009,.045,.093)+vec3(.025,.089,.147)*pow(grazing,4.)*(1.+.38*chop);
  water += vec3(.011,.018,.027)*(swell+chop+ripples);
  vec2 glint = normalize(ray.xz)+vec2(.831,-.556);
  water += vec3(.104,.15,.184)*exp(-dot(glint,glint)*370.)*max(0.,.18+chop+2.*ripples)*grazing;
  water+=mirror.rgb*max(.05,.50+chop*.83+ripples*.54)*grazing;
  if(day+twilight==0.)return water;
  float r=.48*chop+.32*ripples+.32*swell;
  float fresnel=pow(grazing,3.)*(.88+.55*r);
  vec3 skyRay=vec3(ray.x,-ray.y,ray.z);
  float red=solarGlow(skyRay);
  vec3 daySea=mix(vec3(.011,.347,.454),vec3(.36,.707,.853),fresnel);
  vec3 duskSea=mix(vec3(.045,.114,.227),vec3(.51,.415,.612),fresnel);
  duskSea+=red*vec3(.481,.139,.012)*fresnel;
  vec3 sea=mix(duskSea,daySea,day);
  sea+=vec3(.102,.153,.177)*r;
  sea*=.63+.37*shade;
  sea+=.405*grazing*(mirror.rgb-sea*mirror.a);
  vec2 sunPath=normalize(ray.xz)-normalize(sun.xz);
  float lobe=dot(sunPath,sunPath);
  float path=exp(-lobe*126.-abs(ray.y+sun.y)*5.5);
  float spark=smoothstep(.165,.39,r+.11*path);
  sea+=vec3(1.,.81,.5)*path*(.23+1.74*spark)*shade;
  return mix(water,sea,day+twilight);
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
  if(day+twilight>0.){
    float lit=visibility(vWorld);
    vec3 normal=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
    float diffuse=max(0.,dot(normal,sun));
    // Recover vegetation, roads and the baked relief from the map palette.
    float green=smoothstep(.045,.089,base.g-base.r);
    float roads=smoothstep(.137,.257,base.r);
    float hill=smoothstep(.115,.393,vWorld.y);
    float woods=.53*value(vWorld.xz*3.51)+.47*value(vWorld.xz*15.24);
    float trees=value(vWorld.xz*65.)-.5;
    vec3 forest=mix(vec3(.516,.595,.323),vec3(.102,.302,.209),woods);
    float vegetation=max(green*(1.-roads)*smoothstep(.002,.024,vWorld.y),hill*.905);
    float relief=clamp((base.g-.131)*3.35,-.136,.113);
    vec3 blocks=vec3(.61,.584,.55)+relief+.079*(sparkle-.5);
    vec3 earth=mix(blocks,forest+trees*.126,vegetation);
    vec3 asphalt=mix(vec3(.38,.393,.412),vec3(.493,.501,.507),smoothstep(.22,.52,base.r));
    earth=mix(earth,asphalt+.025*(sparkle-.5),roads);
    vec3 light=vec3(.476,.55,.597)+sunColor()*(.145+.694*diffuse)*lit;
    vec3 sunset=earth*vec3(.312,.34,.489)+sunColor()*(.158+.68*diffuse)*lit*sunlit();
    land=land*(1.-day-twilight)+earth*light*day+twilight*(sunset+land*.53);
    if(water>0.)land=mix(land,bay(ray,lit),water);
  } else if(water>0.)land=mix(land,bay(ray,1.),water);
  gl_FragColor=vec4(aerial(land,vWorld),smoothstep(.0,feather,margin));
}`
