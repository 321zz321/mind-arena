/* =====================================================================
   זירת הבינה — the arena: a fighting stage floating over a lit pool,
   surrounded by a crowd. Also: particles, projectiles, camera shake.
   ===================================================================== */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const EDGE = 8, DEPTH = 6.4;

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}

function floorTexture(colA, colB) {
  return canvasTex(2048, 820, (g, w, h) => {
    g.fillStyle = '#15171d'; g.fillRect(0, 0, w, h);
    const tile = 64;
    for (let x = 0; x < w; x += tile) for (let y = 0; y < h; y += tile) {
      const v = 22 + ((x * 7 + y * 13) % 9);
      g.fillStyle = `rgb(${v},${v + 2},${v + 7})`; g.fillRect(x + 2, y + 2, tile - 4, tile - 4);
    }
    // center emblem
    g.save(); g.translate(w / 2, h / 2);
    g.strokeStyle = 'rgba(229,186,114,.55)'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(0, -260); g.lineTo(260, 0); g.lineTo(0, 260); g.lineTo(-260, 0); g.closePath(); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 330, 0, Math.PI * 2); g.stroke();
    g.restore();
    // start marks
    const sx = x => w / 2 + (x / EDGE) * (w / 2);
    for (const [x, c] of [[-3, colA], [3, colB]]) { g.fillStyle = c; g.globalAlpha = 0.6; g.fillRect(sx(x) - 6, h * 0.2, 12, h * 0.6); g.globalAlpha = 1; }
    // danger zones near the ends
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 0 : w - 120;
      for (let k = 0; k < 18; k++) {
        g.fillStyle = k % 2 ? '#1a1a1a' : '#e8a33a';
        g.beginPath();
        const y = k * (h / 18);
        g.moveTo(x0, y); g.lineTo(x0 + 120, y + 40); g.lineTo(x0 + 120, y + 40 + h / 36); g.lineTo(x0, y + h / 36); g.fill();
      }
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x0, 0, 120, h);
    }
    // grime
    for (let k = 0; k < 6000; k++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
}

function waterMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFlash: { value: new THREE.Color('#000000') } },
    vertexShader: `
      uniform float uTime; varying vec3 vPos; varying float vH;
      void main(){
        vec3 p = position;
        float h = sin(p.x*0.7+uTime*1.3)*0.05 + sin(p.y*0.9-uTime*1.1)*0.05 + sin((p.x+p.y)*1.7+uTime*2.1)*0.025;
        p.z += h; vH = h;
        vec4 w = modelMatrix * vec4(p,1.0); vPos = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uFlash; varying vec3 vPos; varying float vH;
      float n(vec2 p){ return sin(p.x)*sin(p.y); }
      void main(){
        vec2 q = vPos.xz;
        // distance to the stage rectangle
        vec2 d2 = abs(q) - vec2(${(EDGE + 0.3).toFixed(1)}, ${(DEPTH / 2 + 0.2).toFixed(1)});
        float d = length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0);
        float caust = 0.0;
        for (int i=0;i<3;i++){ float fi=float(i); caust += abs(n(q*(1.3+fi*0.7)+vec2(uTime*(0.6+fi*0.2), -uTime*0.5)))*0.33; }
        caust = pow(1.0-caust, 6.0);
        vec3 deep = vec3(0.01,0.06,0.11);
        vec3 shallow = vec3(0.02,0.32,0.42);
        float nearStage = exp(-max(d,0.0)*0.35);
        vec3 col = mix(deep, shallow, nearStage*0.8 + vH*2.0);
        col += vec3(0.25,0.85,1.0) * caust * (0.12 + nearStage*0.45);
        // underwater light pools along the edges
        col += vec3(0.1,0.55,1.0) * exp(-max(d,0.0)*1.6) * 0.6;
        col += uFlash * exp(-max(d,0.0)*0.25);
        // fake sky reflection streaks
        col += vec3(0.6,0.7,0.9) * pow(max(0.0, sin(q.x*0.25 + vH*20.0 + uTime*0.4)), 30.0) * 0.12;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/* ----------------------------- particles ----------------------------- */
class Particles {
  constructor(scene, max = 2400) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.grav = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const sprite = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
    this.mat = new THREE.PointsMaterial({ size: 0.16, map: sprite, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; scene.add(this.points);
    this.geo = geo; this.cursor = 0;
  }
  burst(p, color, count = 60, speed = 5, gravity = 9, life = 0.8, spread = [1, 1, 1], dir = null) {
    const c = new THREE.Color(color);
    for (let k = 0; k < count; k++) {
      const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      v.x *= spread[0]; v.y *= spread[1]; v.z *= spread[2];
      if (dir) v.addScaledVector(dir, speed * 0.6);
      this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
      const m = 0.6 + Math.random() * 0.6;
      this.col[i * 3] = c.r * m; this.col[i * 3 + 1] = c.g * m; this.col[i * 3 + 2] = c.b * m;
      this.life[i] = life * (0.5 + Math.random() * 0.7); this.grav[i] = gravity;
    }
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -999; continue; }
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const fade = Math.min(1, this.life[i] * 3);
      this.col[i * 3] *= 0.995 + 0.005 * fade; this.col[i * 3 + 1] *= 0.995 + 0.005 * fade; this.col[i * 3 + 2] *= 0.995 + 0.005 * fade;
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -999;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

/* ------------------------------ arena ------------------------------ */
export function createArena(canvas, fighters) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#06080d');
  scene.fog = new THREE.FogExp2('#06080d', 0.022);
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 200);
  camera.position.set(0, 3, 13);

  const colA = fighters[0].colors.glow, colB = fighters[1].colors.glow;

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight('#8fa6ff', '#0a1a22', 0.55));
  const key = new THREE.SpotLight('#fff3e0', 260, 40, 0.55, 0.5, 1.6);
  key.position.set(2, 16, 8); key.target.position.set(0, 0, 0); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.camera.near = 4; key.shadow.camera.far = 40;
  scene.add(key, key.target);
  const rimA = new THREE.SpotLight(colA, 60, 30, 0.5, 0.6, 1.5); rimA.position.set(-12, 7, -4); rimA.target.position.set(-2, 1, 0); scene.add(rimA, rimA.target);
  const rimB = new THREE.SpotLight(colB, 60, 30, 0.5, 0.6, 1.5); rimB.position.set(12, 7, -4); rimB.target.position.set(2, 1, 0); scene.add(rimB, rimB.target);
  const fill = new THREE.DirectionalLight('#6fa8ff', 0.6); fill.position.set(-4, 5, 10); scene.add(fill);

  // ---------- stage ----------
  const floorTex = floorTexture(colA, colB);
  const stage = new THREE.Group(); scene.add(stage);
  const top = new THREE.Mesh(new THREE.BoxGeometry(EDGE * 2, 0.7, DEPTH),
    [new THREE.MeshStandardMaterial({ color: '#2a2e36', metalness: 0.6, roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: '#2a2e36', metalness: 0.6, roughness: 0.5 }),
      new THREE.MeshStandardMaterial({ map: floorTex, metalness: 0.35, roughness: 0.55 }), new THREE.MeshStandardMaterial({ color: '#1b1e24' }),
      new THREE.MeshStandardMaterial({ color: '#23262d', metalness: 0.6, roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: '#23262d', metalness: 0.6, roughness: 0.5 })]);
  top.position.y = -0.35; top.receiveShadow = true; top.castShadow = true; stage.add(top);
  // support pillars into the water
  for (const x of [-6, -2, 2, 6]) for (const z of [-2.4, 2.4]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 4, 16), new THREE.MeshStandardMaterial({ color: '#30343c', metalness: 0.7, roughness: 0.4 }));
    p.position.set(x, -2.6, z); stage.add(p);
  }
  // neon rails along the long sides (low, decorative) and danger edges at the ends
  const neon = (color, w, h, d, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1 })); m.position.set(x, y, z); stage.add(m); return m; };
  neon(colA, EDGE, 0.05, 0.05, -EDGE / 2, 0.02, DEPTH / 2 + 0.02); neon(colB, EDGE, 0.05, 0.05, EDGE / 2, 0.02, DEPTH / 2 + 0.02);
  neon(colA, EDGE, 0.05, 0.05, -EDGE / 2, 0.02, -DEPTH / 2 - 0.02); neon(colB, EDGE, 0.05, 0.05, EDGE / 2, 0.02, -DEPTH / 2 - 0.02);
  const edgeL = neon('#ff5a36', 0.06, 0.06, DEPTH, -EDGE - 0.02, 0.02, 0), edgeR = neon('#ff5a36', 0.06, 0.06, DEPTH, EDGE + 0.02, 0.02, 0);
  // corner posts with lights
  for (const x of [-EDGE, EDGE]) for (const z of [-DEPTH / 2, DEPTH / 2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 1.4, 12), new THREE.MeshStandardMaterial({ color: '#3a3f48', metalness: 0.8, roughness: 0.3 }));
    post.position.set(x, 0.7, z); post.castShadow = true; stage.add(post);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: x < 0 ? colA : colB, emissive: x < 0 ? colA : colB, emissiveIntensity: 3 }));
    cap.position.set(x, 1.45, z); stage.add(cap);
  }

  // ---------- pool ----------
  const water = new THREE.Mesh(new THREE.PlaneGeometry(60, 34, 160, 90), waterMaterial());
  water.rotation.x = -Math.PI / 2; water.position.y = -0.95; scene.add(water);
  const rimMat = new THREE.MeshStandardMaterial({ color: '#c9d2da', roughness: 0.6, map: canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#d7dde3'; g.fillRect(0, 0, w, h); g.strokeStyle = '#9aa6b1'; g.lineWidth = 3; for (let k = 0; k <= w; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, h); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(w, k); g.stroke(); } }, [24, 2]) });
  for (const [w, d, x, z] of [[62, 2, 0, -17.5], [62, 2, 0, 17.5], [2, 37, -31, 0], [2, 37, 31, 0]]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), rimMat); r.position.set(x, -0.6, z); r.receiveShadow = true; scene.add(r);
  }
  // underwater lamps
  for (let k = -3; k <= 3; k++) for (const z of [-14, 14]) {
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.4, 16), new THREE.MeshBasicMaterial({ color: '#7fe6ff' }));
    l.rotation.x = -Math.PI / 2; l.position.set(k * 7, -0.9, z); scene.add(l);
  }

  // ---------- stands + crowd ----------
  const standMat = new THREE.MeshStandardMaterial({ color: '#14171d', roughness: 0.9 });
  for (let row = 0; row < 7; row++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(80, 0.6, 1.6), standMat);
    s.position.set(0, row * 0.75, -19.5 - row * 1.6); scene.add(s);
    for (const side of [-1, 1]) { const t = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 46), standMat); t.position.set(side * (33.5 + row * 1.6), row * 0.75, -4); scene.add(t); }
  }
  const seats = [];
  for (let row = 0; row < 7; row++) {
    for (let k = 0; k < 70; k++) seats.push([-38 + k * 1.1 + (row % 2) * 0.5, row * 0.75 + 0.3, -19.5 - row * 1.6]);
    for (const side of [-1, 1]) for (let k = 0; k < 30; k++) seats.push([side * (33.5 + row * 1.6), row * 0.75 + 0.3, -24 + k * 1.4]);
  }
  const crowdGeo = new THREE.CapsuleGeometry(0.22, 0.45, 3, 8).translate(0, 0.45, 0);
  const crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), seats.length);
  const palette = ['#3b4252', '#4c566a', '#5e3a3a', '#2e4a62', '#4a3b62', '#5a5a3a', '#7a2f2f', '#2f6a7a', colA, colB];
  const dummy = new THREE.Object3D(); const phase = [];
  seats.forEach((s, i) => {
    dummy.position.set(s[0] + (Math.random() - 0.5) * 0.2, s[1], s[2]); dummy.scale.setScalar(0.85 + Math.random() * 0.3); dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix); crowd.setColorAt(i, new THREE.Color(palette[Math.floor(Math.random() * palette.length)]).multiplyScalar(0.7));
    phase.push(Math.random() * 6.28);
  });
  scene.add(crowd);
  // phone lights / sparkles in the crowd
  const sparkGeo = new THREE.BufferGeometry(); const sp = [];
  for (let k = 0; k < 260; k++) { const s = seats[Math.floor(Math.random() * seats.length)]; sp.push(s[0], s[1] + 1.1, s[2] + 0.3); }
  sparkGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: '#fff6d8', size: 0.12, transparent: true, opacity: 0.8 }));
  scene.add(sparks);

  // ---------- big screen ----------
  const screenCanvas = document.createElement('canvas'); screenCanvas.width = 1024; screenCanvas.height = 384;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(16, 6), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  screen.position.set(0, 10.5, -27); scene.add(screen);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(16.6, 6.6, 0.3), new THREE.MeshStandardMaterial({ color: '#0d0f14', metalness: 0.8, roughness: 0.3 }));
  frame.position.set(0, 10.5, -27.2); scene.add(frame);
  function drawScreen(text = 'זירת הבינה', sub = '') {
    const g = screenCanvas.getContext('2d'), w = 1024, h = 384;
    const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, colA); gr.addColorStop(0.5, '#0b0e14'); gr.addColorStop(1, colB);
    g.fillStyle = '#0b0e14'; g.fillRect(0, 0, w, h); g.globalAlpha = 0.35; g.fillStyle = gr; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    g.direction = 'rtl'; g.textAlign = 'center'; g.fillStyle = '#fff';
    g.font = '900 96px Heebo, Arial'; g.fillText(text, w / 2, h / 2 + 10);
    g.font = '600 44px Heebo, Arial'; g.fillStyle = '#e5ba72'; g.fillText(sub, w / 2, h / 2 + 90);
    screenTex.needsUpdate = true;
  }
  drawScreen('זירת הבינה', `${fighters[0].name}  ·  ${fighters[1].name}`);
  // hanging light rig
  const rig = new THREE.Mesh(new THREE.TorusGeometry(9, 0.12, 8, 64), new THREE.MeshStandardMaterial({ color: '#2a2e36', metalness: 0.9, roughness: 0.3 }));
  rig.rotation.x = Math.PI / 2; rig.scale.set(1.2, 0.55, 1); rig.position.set(0, 12, 0); scene.add(rig);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.5, 10), new THREE.MeshStandardMaterial({ color: '#fff', emissive: k % 2 ? colA : colB, emissiveIntensity: 2.5 }));
    b.position.set(Math.cos(a) * 10.8, 11.7, Math.sin(a) * 4.95); scene.add(b);
  }
  // ---------- post ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const particles = new Particles(scene);
  const projectiles = [];
  const flashes = [];

  // camera state
  const cam = { focus: new THREE.Vector3(0, 1.2, 0), dist: 12.5, yaw: 0, height: 2.6, shake: 0, mode: 'side', override: null, t: 0 };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize); resize();

  return {
    scene, camera, renderer, particles, drawScreen,
    edges: [edgeL, edgeR],
    add(obj) { scene.add(obj); },
    shake(a) { cam.shake = Math.max(cam.shake, a); },
    flashWater(color, strength = 1) { flashes.push({ c: new THREE.Color(color), s: strength }); },
    projectile(from, to, color, ms, onArrive) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      m.scale.setScalar(1.6); const halo = new THREE.PointLight(color, 6, 5, 2); m.add(halo);
      m.position.copy(from); scene.add(m);
      projectiles.push({ m, from: from.clone(), to: to.clone(), t: 0, dur: ms / 1000, color, onArrive });
    },
    setCamera(mode, opts = {}) { cam.mode = mode; Object.assign(cam, opts); },
    update(dt, f0, f1, crowdExcite = 0) {
      cam.t += dt;
      water.material.uniforms.uTime.value += dt;
      // water flash decays
      const fl = water.material.uniforms.uFlash.value; fl.multiplyScalar(Math.exp(-dt * 3));
      while (flashes.length) { const f = flashes.pop(); fl.r += f.c.r * f.s; fl.g += f.c.g * f.s; fl.b += f.c.b * f.s; }
      particles.update(dt);
      for (let k = projectiles.length - 1; k >= 0; k--) {
        const p = projectiles[k]; p.t += dt; const u = Math.min(1, p.t / p.dur);
        p.m.position.lerpVectors(p.from, p.to, u); p.m.position.y += Math.sin(u * Math.PI) * 0.15;
        if (Math.random() < 0.8) particles.burst(p.m.position, p.color, 3, 1, 0, 0.35);
        if (u >= 1) { scene.remove(p.m); p.m.geometry.dispose(); projectiles.splice(k, 1); p.onArrive && p.onArrive(); }
      }
      // crowd bob
      const ex = 0.04 + crowdExcite * 0.35;
      for (let i = 0; i < seats.length; i += 1) {
        const s = seats[i]; const y = s[1] + Math.max(0, Math.sin(cam.t * (4 + crowdExcite * 6) + phase[i])) * ex;
        dummy.position.set(s[0], y, s[2]); dummy.scale.setScalar(0.85 + (phase[i] % 0.3)); dummy.updateMatrix(); crowd.setMatrixAt(i, dummy.matrix);
      }
      crowd.instanceMatrix.needsUpdate = true;
      sparks.material.opacity = 0.5 + Math.sin(cam.t * 7) * 0.2 + crowdExcite * 0.3;
      // edge danger pulses when someone is near
      [edgeL, edgeR].forEach((e, k) => {
        const near = Math.min(Math.abs(f0.x - (k ? EDGE : -EDGE)), Math.abs(f1.x - (k ? EDGE : -EDGE)));
        e.material.emissiveIntensity = 2 + Math.max(0, 2.5 - near) * (2 + Math.sin(cam.t * 14) * 1.5);
      });
      // camera
      const mid = (f0.x + f1.x) / 2, gap = Math.abs(f1.x - f0.x);
      let focus, pos;
      if (cam.override) { ({ focus, pos } = cam.override(cam.t)); }
      else {
        focus = new THREE.Vector3(mid, 1.25 + Math.min(f0.y, f1.y) * 0.3, 0);
        const dist = 7.2 + gap * 0.5;
        const sway = Math.sin(cam.t * 0.17) * 0.18;
        pos = new THREE.Vector3(mid + Math.sin(sway) * dist * 0.6, 3.1 + gap * 0.1, Math.cos(sway) * dist + 1);
      }
      cam.focus.lerp(focus, 1 - Math.exp(-dt * 4));
      camera.position.lerp(pos, 1 - Math.exp(-dt * 3));
      const sh = cam.shake; cam.shake *= Math.exp(-dt * 7);
      camera.lookAt(cam.focus.x + (Math.random() - 0.5) * sh * 0.3, cam.focus.y + (Math.random() - 0.5) * sh * 0.3, cam.focus.z);
      composer.render();
    },
  };
}
