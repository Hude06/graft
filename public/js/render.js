// Pixel renderer: low-res scene pass → depth outlines → palette quantize + ordered dither → nearest upscale.
import * as THREE from 'three';

// One palette for everything. Ramps: ink/stone, moss, earth, water, ember, gold, dusk, flesh.
export const PALETTE = [
  '#120e16', '#241e2b', '#3b3342', '#5a5260', '#82797f', '#ada296', '#d6cdb3', '#f1ead2',
  '#17251d', '#21382a', '#304f32', '#45693b', '#628745', '#8ca352', '#bbc26a',
  '#2a1c19', '#432d23', '#61412d', '#855b3a', '#ad7e4f', '#d0a86c',
  '#141d30', '#1d3150', '#2a4b6e', '#3f6d8c', '#6597a8', '#a1c7c4',
  '#4f1a26', '#80292f', '#b34a37', '#dc7d45', '#f0b65a', '#f7e08a',
  '#33213f', '#57386a', '#86557f',
  '#b97c6c', '#e0a98e',
];
export const PAL = PALETTE.map(h => new THREE.Color(h)); // linear

function srgbToOklab(c) {
  const r = c.r, g = c.g, b = c.b; // linear
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const PAL_LAB = PAL.map(srgbToOklab);
// Snap any (linear) color to the closest palette color. Used for model materials.
export function snapColor(color) {
  const t = srgbToOklab(color); let best = 0, bd = 1e9;
  PAL_LAB.forEach((p, i) => { const d = (p[0] - t[0]) ** 2 + (p[1] - t[1]) ** 2 + (p[2] - t[2]) ** 2; if (d < bd) { bd = d; best = i; } });
  return PAL[best].clone();
}
export const pal = (hex) => new THREE.Color(hex);

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res;
uniform float near; uniform float far; uniform float outline; uniform float dither;
uniform vec3 pal[${PALETTE.length}]; uniform vec3 palLab[${PALETTE.length}];
uniform float flash; uniform vec3 flashColor; uniform float vignette;
varying vec2 vUv;
float linDepth(vec2 uv){ float z = texture2D(tDepth, uv).x; return (near * far) / (far - z * (far - near)); }
vec3 toLab(vec3 c){
  float l = pow(max(0.0, 0.4122214708*c.r + 0.5363325363*c.g + 0.0514459929*c.b), 1.0/3.0);
  float m = pow(max(0.0, 0.2119034982*c.r + 0.6806995451*c.g + 0.1073969566*c.b), 1.0/3.0);
  float s = pow(max(0.0, 0.0883024619*c.r + 0.2817188376*c.g + 0.6299787005*c.b), 1.0/3.0);
  return vec3(0.2104542553*l + 0.793617785*m - 0.0040720468*s, 1.9779984951*l - 2.428592205*m + 0.4505937099*s, 0.0259040371*l + 0.7827717662*m - 0.808675766*s);
}
float bayer(vec2 p){
  int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0)); int i = x + y * 4;
  float m[16]; m[0]=0.;m[1]=8.;m[2]=2.;m[3]=10.;m[4]=12.;m[5]=4.;m[6]=14.;m[7]=6.;m[8]=3.;m[9]=11.;m[10]=1.;m[11]=9.;m[12]=15.;m[13]=7.;m[14]=13.;m[15]=5.;
  for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0 - 0.47;
  return 0.0;
}
vec3 lin2srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
void main(){
  vec2 px = 1.0 / res;
  vec2 cell = floor(vUv * res);
  vec2 uv = (cell + 0.5) / res;
  vec3 col = texture2D(tColor, uv).rgb;
  // depth outline: darken the near side of a silhouette
  float d = linDepth(uv);
  float dl = linDepth(uv - vec2(px.x, 0.0)), dr = linDepth(uv + vec2(px.x, 0.0));
  float du = linDepth(uv + vec2(0.0, px.y)), dd = linDepth(uv - vec2(0.0, px.y));
  float thr = 0.06 * d + 0.18;
  float edge = 0.0;
  if (d < far * 0.9) edge = step(thr, max(max(dl - d, dr - d), max(du - d, dd - d)));
  col = mix(col, col * 0.42, edge * outline * smoothstep(far * 0.75, far * 0.2, d));
  col = mix(col, flashColor, flash);
  vec2 q = uv - 0.5; col *= 1.0 - vignette * dot(q, q) * 1.3;
  // ordered dither in linear space, then nearest palette color in OKLab
  col = max(col, 0.0);
  col += bayer(cell) * dither * (0.02 + col * 0.16);
  vec3 lab = toLab(max(col, 0.0));
  float bd = 1e9; vec3 best = vec3(0.0);
  for (int i = 0; i < ${PALETTE.length}; i++) {
    vec3 pl = palLab[i];
    vec3 dv = lab - pl; dv.x *= 1.35;
    float dd2 = dot(dv, dv);
    if (dd2 < bd) { bd = dd2; best = pal[i]; }
  }
  gl_FragColor = vec4(lin2srgb(best), 1.0);
}`;

export class PixelRenderer {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.targetHeight = 300; this.outline = 1; this.dither = 1;
    this.rt = null;
    this.post = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2() }, near: { value: 0.1 }, far: { value: 400 },
        outline: { value: 1 }, dither: { value: 1 }, pal: { value: PAL.map(c => new THREE.Vector3(c.r, c.g, c.b)) }, palLab: { value: PAL_LAB.map(l => new THREE.Vector3(...l)) },
        flash: { value: 0 }, flashColor: { value: new THREE.Color('#dc7d45') }, vignette: { value: 0.35 },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post);
    this.quad.frustumCulled = false;
    this.postScene = new THREE.Scene(); this.postScene.add(this.quad);
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.resize();
  }
  setQuality(h) { this.targetHeight = h; this.resize(); }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    const scale = Math.max(1, Math.round(h / this.targetHeight));
    const lw = Math.ceil(w / scale), lh = Math.ceil(h / scale);
    this.scale = scale; this.lw = lw; this.lh = lh;
    if (this.rt) { this.rt.dispose(); this.rt.depthTexture.dispose(); }
    this.rt = new THREE.WebGLRenderTarget(lw, lh, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    this.rt.depthTexture = new THREE.DepthTexture(lw, lh); this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.post.uniforms.tColor.value = this.rt.texture; this.post.uniforms.tDepth.value = this.rt.depthTexture;
    this.post.uniforms.res.value.set(lw, lh);
  }
  render(scene, camera) {
    const u = this.post.uniforms;
    u.near.value = camera.near; u.far.value = camera.far; u.outline.value = this.outline; u.dither.value = this.dither;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    // draw the low-res buffer at low res into the corner, then nearest-scale it up via CSS-free blit
    this.renderer.setViewport(0, 0, this.lw * this.scale, this.lh * this.scale);
    this.renderer.render(this.postScene, this.postCam);
  }
}
