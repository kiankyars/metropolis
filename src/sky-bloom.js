import * as T from 'three'

const vertexShader = `
  varying vec2 texCoord;
  void main(){
    texCoord=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }`

// Separate the lights before downsampling to avoid blurring the entire city.
const extract = `
  varying vec2 texCoord;
  uniform sampler2D image;
  vec3 bright(vec2 d){
    vec3 c=texture2D(image,texCoord+d).rgb;
    return max(c-.29,0.)*smoothstep(.505,.86,max(max(c.r,c.g),c.b));
  }
  void main(){
    vec2 p=.5/vec2(textureSize(image,0));
    gl_FragColor=vec4((bright(p)+bright(-p)+bright(vec2(p.x,-p.y))+bright(vec2(-p.x,p.y)))*.25,1.);
  }`
const composite = `
  varying vec2 texCoord;
  uniform sampler2D image;
  uniform sampler2D glow;
  uniform float day;
  uniform float twilight;
  vec3 blur(float level){
    vec2 pixel=exp2(level)/vec2(textureSize(glow,0));
    vec2 p=vec2(.55,.28)*pixel,q=vec2(.28,-.55)*pixel;
    return (textureLod(glow,texCoord+p,level).rgb+textureLod(glow,texCoord-p,level).rgb+
            textureLod(glow,texCoord+q,level).rgb+
            textureLod(glow,texCoord-q,level).rgb)*.25;
  }
  void main(){
    vec3 color=texture2D(image,texCoord).rgb;
    vec3 radiance=.62*blur(.45)+.86*blur(1.96)+1.18*blur(3.52);
    color+=(1.-color)*radiance*(1.-.95*day-.64*twilight);
    gl_FragColor=vec4(color,1.);
  }`

export function bloom(renderer, { day, twilight }) {
  const frame = new T.WebGLRenderTarget(1, 1)
  const glow = new T.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const geometry = new T.PlaneGeometry(2, 2)
  function pass(fragmentShader) {
    const material = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      depthWrite: false,
      depthTest: false,
      uniforms: { day, twilight, image: { value: frame.texture }, glow: { value: glow.texture } },
    })
    const mesh = new T.Mesh(geometry, material)
    mesh.frustumCulled = false
    return mesh
  }
  const filter = pass(extract),
    blend = pass(composite)
  return {
    resize({ x, y }) {
      frame.samples = x * y < 2500000 ? 4 : 0
      frame.setSize(x, y)
      glow.setSize(Math.ceil(x / 2), Math.ceil(y / 2))
    },
    render(scene, camera) {
      renderer.setRenderTarget(frame)
      renderer.render(scene, camera)
      renderer.setRenderTarget(glow)
      renderer.render(filter, camera)
      renderer.setRenderTarget(null)
      renderer.render(blend, camera)
    },
    dispose() {
      geometry.dispose()
      filter.material.dispose()
      blend.material.dispose()
      glow.dispose()
      frame.dispose()
    },
  }
}
