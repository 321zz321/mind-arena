/* =====================================================================
   זירת הבינה — procedural fighter model built from a fighter spec.
   Forward = +x. Limbs swing in the x–y plane (rotation about z):
   for a hanging limb, +z rotation swings it forward.
   ===================================================================== */
import * as THREE from 'three';

const POSE_KEYS = ['chestZ', 'chestY', 'headZ', 'uaLZ', 'uaLX', 'faLZ', 'uaRZ', 'uaRX', 'faRZ',
  'thLZ', 'shLZ', 'thRZ', 'shRZ', 'lift', 'bodyZ', 'bodyX', 'glow'];

const BASE = { chestZ: -0.14, chestY: 0.25, headZ: 0.1, uaLZ: 0.55, uaLX: 0.12, faLZ: 2.0, uaRZ: 0.75, uaRX: 0.12, faRZ: 2.15,
  thLZ: 0.42, shLZ: -0.62, thRZ: -0.28, shRZ: -0.38, lift: 0, bodyZ: 0, bodyX: 0, glow: 0.35 };
const P = o => ({ ...BASE, ...o });
export const POSES = {
  idle: P({}),
  idleB: P({ chestZ: -0.2, uaLZ: 0.6, faLZ: 2.1, thLZ: 0.48, shLZ: -0.78, thRZ: -0.22, shRZ: -0.5 }),
  guard: P({ chestZ: -0.3, chestY: 0.1, headZ: 0.25, uaLZ: 0.38, faLZ: 2.55, uaRZ: 0.42, faRZ: 2.6, uaLX: 0.25, uaRX: 0.25, thLZ: 0.5, shLZ: -0.9, thRZ: -0.3, shRZ: -0.6, glow: 0.7 }),
  stepA: P({ thLZ: 0.75, shLZ: -0.5, thRZ: -0.45, shRZ: -0.2, chestZ: -0.2 }),
  stepB: P({ thLZ: 0.05, shLZ: -0.9, thRZ: 0.25, shRZ: -0.9, chestZ: -0.2 }),
  hop: P({ lift: 0.75, thLZ: 0.9, shLZ: -1.6, thRZ: 0.6, shRZ: -1.4, chestZ: 0.15, uaLZ: -0.3, faLZ: 1.2, uaRZ: -0.4, faRZ: 1.2 }),
  jabWind: P({ chestY: 0.4, uaLZ: 0.3, faLZ: 2.4 }),
  jabHit: P({ chestZ: -0.28, chestY: -0.15, uaLZ: 1.62, uaLX: 0.02, faLZ: 0.05, thLZ: 0.6, shLZ: -0.5, bodyX: 0.25, glow: 1 }),
  heavyWind: P({ chestZ: 0.12, chestY: 0.75, uaRZ: -0.7, faRZ: 2.3, uaLZ: 0.9, faLZ: 1.6, thLZ: 0.55, shLZ: -0.8, glow: 0.8 }),
  heavyHit: P({ chestZ: -0.5, chestY: -0.55, uaRZ: 1.7, uaRX: 0.02, faRZ: 0.1, uaLZ: -0.2, faLZ: 1.6, thLZ: 0.85, shLZ: -0.4, thRZ: -0.55, shRZ: -0.1, bodyX: 0.55, glow: 1.6 }),
  sweepWind: P({ chestZ: 0.05, thLZ: 0.9, shLZ: -1.7, thRZ: 0.1, shRZ: -1.5, uaLZ: 0.9, uaRZ: 0.2 }),
  sweepHit: P({ chestZ: 0.35, chestY: -0.3, thLZ: 1.35, shLZ: -0.05, thRZ: 0.35, shRZ: -1.9, uaLZ: -0.4, faLZ: 1.0, uaRZ: 0.9, faRZ: 1.4, bodyX: 0.2, glow: 1.2 }),
  grabReach: P({ chestZ: -0.55, chestY: 0, uaLZ: 1.45, faLZ: 0.35, uaRZ: 1.4, faRZ: 0.45, uaLX: 0.05, uaRX: 0.05, thLZ: 0.8, shLZ: -0.5, bodyX: 0.45, glow: 1 }),
  grabThrow: P({ chestZ: 0.35, chestY: -0.9, uaLZ: 2.6, faLZ: 0.3, uaRZ: 2.5, faRZ: 0.3, thLZ: 0.4, shLZ: -0.4, thRZ: -0.4, shRZ: -0.3, bodyX: 0.2, glow: 1.3 }),
  pulseWind: P({ chestZ: 0.1, chestY: 0.6, uaLZ: -0.5, faLZ: 1.6, uaRZ: -0.6, faRZ: 1.6, glow: 1.6 }),
  pulseHit: P({ chestZ: -0.25, chestY: 0, uaLZ: 1.55, faLZ: 0.05, uaRZ: 1.5, faRZ: 0.08, uaLX: -0.05, uaRX: -0.05, thLZ: 0.6, shLZ: -0.6, glow: 2.2 }),
  surgeWind: P({ lift: -0.05, chestZ: 0.25, chestY: 0.2, uaLZ: 2.9, faLZ: 0.4, uaRZ: 2.9, faRZ: 0.4, uaLX: 0.4, uaRX: 0.4, thLZ: 0.9, shLZ: -1.6, thRZ: 0.2, shRZ: -1.4, glow: 3 }),
  surgeHit: P({ lift: 0.1, chestZ: -0.7, chestY: 0, uaLZ: 1.2, faLZ: 0.1, uaRZ: 1.25, faRZ: 0.1, thLZ: 1.0, shLZ: -0.4, thRZ: -0.6, shRZ: -0.1, bodyX: 0.8, glow: 3.2 }),
  hurt: P({ chestZ: 0.45, chestY: -0.2, headZ: 0.5, uaLZ: -0.3, faLZ: 0.8, uaRZ: 0.2, faRZ: 1.1, thLZ: 0.1, shLZ: -0.4, thRZ: -0.15, shRZ: -0.3, bodyX: -0.15, glow: 0.1 }),
  hurtLow: P({ chestZ: -0.4, headZ: -0.2, thLZ: 0.9, shLZ: -1.8, thRZ: 0.5, shRZ: -1.6, uaLZ: 0.8, faLZ: 0.6, uaRZ: 0.6, faRZ: 0.5, glow: 0.1 }),
  block: P({ chestZ: -0.05, chestY: 0.1, headZ: 0.25, uaLZ: 0.42, faLZ: 2.6, uaRZ: 0.48, faRZ: 2.6, uaLX: 0.25, uaRX: 0.25, thLZ: 0.35, shLZ: -0.9, thRZ: -0.4, shRZ: -0.6, bodyX: -0.1, glow: 1.4 }),
  ko: P({ bodyZ: 1.45, lift: -0.55, chestZ: 0.2, headZ: 0.4, uaLZ: 2.6, faLZ: 0.3, uaRZ: 2.0, faRZ: 0.6, thLZ: 0.5, shLZ: -0.3, thRZ: 0.2, shRZ: -0.2, glow: 0 }),
  fall: P({ bodyZ: 2.4, lift: 0.2, uaLZ: 3.0, faLZ: 0.2, uaRZ: 2.6, faRZ: 0.2, thLZ: 1.2, shLZ: -0.4, thRZ: 0.6, shRZ: -0.3, glow: 0 }),
  win: P({ chestZ: 0.1, headZ: -0.2, uaLZ: 2.9, faLZ: 0.6, uaRZ: 0.5, faRZ: 2.3, uaLX: 0.3, thLZ: 0.2, shLZ: -0.2, thRZ: -0.2, shRZ: -0.2, glow: 2 }),
  sad: P({ chestZ: -0.6, headZ: -0.6, uaLZ: 0.15, faLZ: 0.2, uaRZ: 0.1, faRZ: 0.2, uaLX: 0.05, uaRX: 0.05, thLZ: 0.2, shLZ: -0.3, thRZ: -0.1, shRZ: -0.2, glow: 0.05 }),
};

/* ------------------------- textures ------------------------- */
function patternTexture(kind, base, accent, glow) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  const em = document.createElement('canvas'); em.width = em.height = 256;
  const e = em.getContext('2d'); e.fillStyle = '#000'; e.fillRect(0, 0, 256, 256);
  if (kind === 'stripes') {
    g.fillStyle = accent; for (let y = 0; y < 256; y += 64) g.fillRect(0, y + 20, 256, 18);
    e.fillStyle = glow; for (let y = 0; y < 256; y += 64) e.fillRect(0, y + 36, 256, 3);
  } else if (kind === 'panels') {
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4;
    for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
    for (let y = 0; y <= 256; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
    g.fillStyle = accent; for (let k = 0; k < 10; k++) g.fillRect((k * 53) % 240, (k * 97) % 240, 10, 10);
  } else if (kind === 'circuit') {
    e.strokeStyle = glow; e.lineWidth = 3; g.strokeStyle = accent; g.lineWidth = 5;
    let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    for (let k = 0; k < 14; k++) {
      let x = rnd() * 256, y = rnd() * 256;
      [g, e].forEach(ctx => { ctx.beginPath(); ctx.moveTo(x, y); });
      for (let j = 0; j < 4; j++) {
        if (j % 2) x += (rnd() - 0.5) * 120; else y += (rnd() - 0.5) * 120;
        g.lineTo(x, y); e.lineTo(x, y);
      }
      g.stroke(); e.stroke();
      e.fillStyle = glow; e.beginPath(); e.arc(x, y, 5, 0, 7); e.fill();
    }
  }
  // subtle grime / brushed metal
  for (let k = 0; k < 1400; k++) { g.fillStyle = `rgba(${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},0.035)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 14, 1); }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const emissiveMap = new THREE.CanvasTexture(em); emissiveMap.colorSpace = THREE.SRGBColorSpace; emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap: kind === 'solid' || kind === 'panels' ? null : emissiveMap };
}

/* ------------------------- builder ------------------------- */
const BUILD = { slim: [0.86, 1.04, 0.86], standard: [1, 1, 1], heavy: [1.2, 0.97, 1.22] };

export function buildFighter(spec) {
  const C = spec.colors, B = spec.body;
  const tex = patternTexture(spec.pattern, C.primary, C.secondary, C.glow);
  const M = {
    main: new THREE.MeshStandardMaterial({ color: '#ffffff', map: tex.map, metalness: 0.55, roughness: 0.38,
      emissive: tex.emissiveMap ? '#ffffff' : '#000000', emissiveMap: tex.emissiveMap, emissiveIntensity: tex.emissiveMap ? 0.9 : 0 }),
    dark: new THREE.MeshStandardMaterial({ color: C.secondary, metalness: 0.7, roughness: 0.45 }),
    joint: new THREE.MeshStandardMaterial({ color: new THREE.Color(C.secondary).multiplyScalar(0.6), metalness: 0.85, roughness: 0.3 }),
    glow: new THREE.MeshStandardMaterial({ color: C.glow, emissive: C.glow, emissiveIntensity: 2.2, roughness: 0.3 }),
    cloth: new THREE.MeshStandardMaterial({ color: C.secondary, roughness: 0.85, side: THREE.DoubleSide }),
  };
  const glowMats = [M.glow];
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
  const pivot = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const heavy = B.build === 'heavy', slim = B.build === 'slim';
  const limbR = heavy ? 0.12 : slim ? 0.075 : 0.095;

  const root = new THREE.Group();
  const body = pivot(root);                          // whole-body tilt (ko / fall)
  const hips = pivot(body, 0, 1.0, 0);
  const sc = BUILD[B.build]; body.scale.set(sc[0], sc[1], sc[2]);

  // ---------- pelvis + torso ----------
  hips.add(mesh(new THREE.SphereGeometry(0.2, 20, 14).scale(1, 0.7, 1.25), M.joint));
  const chest = pivot(hips, 0, 0.08, 0);
  if (B.torso === 'plated') {
    chest.add(mesh(new THREE.BoxGeometry(0.42, 0.42, 0.56), M.main, 0, 0.5, 0));
    for (let k = 0; k < 3; k++) chest.add(mesh(new THREE.BoxGeometry(0.34, 0.08, 0.42), M.dark, 0.02, 0.12 + k * 0.1, 0));
    chest.add(mesh(new THREE.BoxGeometry(0.06, 0.18, 0.3), M.glow, 0.22, 0.52, 0));
  } else if (B.torso === 'core') {
    chest.add(mesh(new THREE.CylinderGeometry(0.27, 0.18, 0.62, 20), M.main, 0, 0.4, 0));
    chest.add(mesh(new THREE.SphereGeometry(0.1, 18, 14), M.glow, 0.22, 0.5, 0));
    chest.add(mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 24).rotateY(Math.PI / 2), M.dark, 0.23, 0.5, 0));
  } else if (B.torso === 'ribbed') {
    for (let k = 0; k < 5; k++) chest.add(mesh(new THREE.TorusGeometry(0.2 + k * 0.012, 0.045, 8, 22).rotateX(Math.PI / 2).scale(0.85, 1, 1.15), k % 2 ? M.dark : M.main, 0, 0.16 + k * 0.11, 0));
    chest.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 10), M.glow, 0, 0.4, 0));
  } else { // hooded
    chest.add(mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.66, 18), M.main, 0, 0.38, 0));
    chest.add(mesh(new THREE.ConeGeometry(0.34, 0.55, 18, 1, true), M.cloth, 0, -0.05, 0));
    chest.add(mesh(new THREE.SphereGeometry(0.27, 18, 12, 0, Math.PI * 2, 0, Math.PI / 1.7).rotateZ(0.9), M.cloth, -0.06, 0.86, 0));
  }

  // ---------- head ----------
  const neck = pivot(chest, 0, 0.72, 0);
  neck.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.12, 10), M.joint, 0, 0.04, 0));
  const head = pivot(neck, 0, 0.12, 0);
  const H = B.head;
  if (H === 'orb') {
    head.add(mesh(new THREE.SphereGeometry(0.17, 24, 18), M.main, 0, 0.13, 0));
    head.add(mesh(new THREE.TorusGeometry(0.17, 0.03, 8, 30, Math.PI).rotateY(-Math.PI / 2).rotateZ(0), M.glow, 0, 0.14, 0));
  } else if (H === 'visor') {
    head.add(mesh(new THREE.CapsuleGeometry(0.14, 0.12, 6, 16), M.main, 0, 0.16, 0));
    head.add(mesh(new THREE.BoxGeometry(0.06, 0.07, 0.26), M.glow, 0.13, 0.19, 0));
  } else if (H === 'box') {
    head.add(mesh(new THREE.BoxGeometry(0.3, 0.27, 0.3), M.main, 0, 0.15, 0));
    head.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), M.glow, 0.15, 0.18, 0.07));
    head.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), M.glow, 0.15, 0.18, -0.07));
    head.add(mesh(new THREE.BoxGeometry(0.02, 0.03, 0.14), M.dark, 0.155, 0.08, 0));
  } else if (H === 'horned') {
    head.add(mesh(new THREE.SphereGeometry(0.17, 22, 16), M.main, 0, 0.14, 0));
    for (const z of [-0.12, 0.12]) { const h = mesh(new THREE.ConeGeometry(0.05, 0.26, 12), M.dark, -0.02, 0.32, z); h.rotation.set(z > 0 ? 0.5 : -0.5, 0, -0.4); head.add(h); }
    head.add(mesh(new THREE.BoxGeometry(0.03, 0.04, 0.2), M.glow, 0.16, 0.16, 0));
  } else if (H === 'crest') {
    head.add(mesh(new THREE.SphereGeometry(0.16, 22, 16).scale(1.15, 1, 0.95), M.main, 0, 0.14, 0));
    head.add(mesh(new THREE.BoxGeometry(0.34, 0.16, 0.03).translate(-0.06, 0, 0), M.glow, 0, 0.3, 0));
    head.add(mesh(new THREE.BoxGeometry(0.04, 0.05, 0.18), M.glow, 0.17, 0.15, 0));
  } else { // mask
    head.add(mesh(new THREE.SphereGeometry(0.17, 22, 16).scale(0.9, 1.1, 1), M.dark, 0, 0.15, 0));
    head.add(mesh(new THREE.SphereGeometry(0.15, 22, 16, -Math.PI / 2.4, Math.PI / 1.2).scale(0.75, 1.1, 1), M.main, 0.04, 0.15, 0));
    for (const z of [-0.06, 0.06]) { const e = mesh(new THREE.BoxGeometry(0.02, 0.025, 0.07), M.glow, 0.165, 0.19, z); e.rotation.x = z > 0 ? -0.3 : 0.3; head.add(e); }
  }

  // ---------- arms ----------
  const arm = (side) => {
    const z = side * (heavy ? 0.36 : 0.31);
    const sh = pivot(chest, 0, 0.62, z);
    sh.add(mesh(new THREE.SphereGeometry(limbR * 1.35, 14, 10), M.dark));
    const ua = pivot(sh);
    ua.add(mesh(new THREE.CapsuleGeometry(limbR, 0.26, 4, 12), M.main, 0, -0.18, 0));
    const fa = pivot(ua, 0, -0.38, 0);
    fa.add(mesh(new THREE.SphereGeometry(limbR * 1.05, 12, 8), M.joint));
    const A = B.arms;
    if (A === 'gauntlets') {
      fa.add(mesh(new THREE.BoxGeometry(limbR * 2.6, 0.3, limbR * 2.6), M.dark, 0, -0.17, 0));
      fa.add(mesh(new THREE.BoxGeometry(0.2, 0.17, 0.2), M.main, 0, -0.4, 0));
      fa.add(mesh(new THREE.BoxGeometry(0.21, 0.03, 0.21), M.glow, 0, -0.27, 0));
    } else {
      fa.add(mesh(new THREE.CapsuleGeometry(limbR * 0.9, 0.24, 4, 12), M.main, 0, -0.17, 0));
      if (A === 'fists') fa.add(mesh(new THREE.SphereGeometry(limbR * 1.35, 14, 10), M.dark, 0, -0.38, 0));
      if (A === 'blades') {
        fa.add(mesh(new THREE.SphereGeometry(limbR * 1.1, 12, 8), M.dark, 0, -0.36, 0));
        const bl = mesh(new THREE.BoxGeometry(0.035, 0.55, 0.012), M.glow, 0.06, -0.42, 0); bl.rotation.z = 0.12; fa.add(bl);
      }
      if (A === 'claws') {
        fa.add(mesh(new THREE.SphereGeometry(limbR * 1.15, 12, 8), M.dark, 0, -0.36, 0));
        for (const dz of [-0.05, 0, 0.05]) { const c = mesh(new THREE.ConeGeometry(0.022, 0.18, 8), M.glow, 0.04, -0.5, dz); c.rotation.z = Math.PI + 0.35; fa.add(c); }
      }
    }
    return { sh, ua, fa };
  };
  const armL = arm(1), armR = arm(-1);

  // ---------- legs ----------
  const LEG = B.legs;
  const thLen = 0.48, shLen = 0.47;
  const leg = (side) => {
    const th = pivot(hips, 0, -0.05, side * 0.14);
    const r = LEG === 'pillars' ? limbR * 1.5 : LEG === 'springs' ? limbR * 0.75 : limbR * 1.1;
    th.add(mesh(new THREE.CapsuleGeometry(r, thLen - 2 * r * 0.4, 4, 12), M.main, 0, -thLen / 2, 0));
    const sh = pivot(th, 0, -thLen, 0);
    sh.add(mesh(new THREE.SphereGeometry(r * 1.1, 12, 8), LEG === 'springs' ? M.glow : M.joint));
    if (LEG === 'springs') {
      for (let k = 0; k < 5; k++) sh.add(mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 16).rotateX(Math.PI / 2), k % 2 ? M.glow : M.dark, 0, -0.08 - k * 0.07, 0));
      sh.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, shLen, 6), M.dark, 0, -shLen / 2, 0));
    } else sh.add(mesh(new THREE.CapsuleGeometry(r * 0.95, shLen - 2 * r * 0.4, 4, 12), M.main, 0, -shLen / 2, 0));
    const foot = LEG === 'pillars' ? new THREE.BoxGeometry(0.34, 0.1, 0.2) : new THREE.BoxGeometry(0.28, 0.07, 0.13);
    sh.add(mesh(foot, M.dark, 0.06, -shLen - 0.01, 0));
    return { th, sh };
  };
  const legL = leg(1), legR = leg(-1);

  // ---------- accessories ----------
  const anim = [];
  const acc = new Set(spec.accessories || []);
  if (acc.has('cape')) {
    const geo = new THREE.PlaneGeometry(0.62, 1.05, 6, 10).translate(0, -0.52, 0);
    const cape = mesh(geo, M.cloth); cape.rotation.y = Math.PI / 2; const holder = pivot(chest, -0.2, 0.72, 0); holder.add(cape);
    const pos = geo.attributes.position, orig = pos.array.slice();
    anim.push((t, speed) => {
      for (let k = 0; k < pos.count; k++) {
        const y = orig[k * 3 + 1], x = orig[k * 3];
        pos.array[k * 3 + 2] = orig[k * 3 + 2] + (-y) * (0.25 + speed * 0.4) + Math.sin(t * 3 + y * 4 + x * 3) * 0.05 * (-y);
      }
      pos.needsUpdate = true;
    });
  }
  if (acc.has('antenna')) {
    head.add(mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.32, 6), M.dark, -0.05, 0.42, 0.06));
    const tip = mesh(new THREE.SphereGeometry(0.035, 10, 8), M.glow, -0.05, 0.59, 0.06); head.add(tip);
    anim.push(t => { tip.scale.setScalar(1 + Math.sin(t * 6) * 0.25); });
  }
  if (acc.has('shoulder_spikes')) for (const a of [armL, armR]) for (let k = 0; k < 3; k++) {
    const s = mesh(new THREE.ConeGeometry(0.04, 0.2, 8), M.glow, -0.06 + k * 0.06, 0.14, 0); s.rotation.z = -0.3 + k * 0.3; a.sh.add(s);
  }
  if (acc.has('halo')) {
    const h = mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 40).rotateX(Math.PI / 2), M.glow, -0.03, 0.48, 0); head.add(h);
    anim.push(t => { h.position.y = 0.48 + Math.sin(t * 2) * 0.025; h.rotation.y = t; });
  }
  if (acc.has('scarf')) {
    neck.add(mesh(new THREE.TorusGeometry(0.11, 0.045, 8, 20).rotateX(Math.PI / 2), M.cloth, 0, 0.02, 0));
    const tailGeo = new THREE.PlaneGeometry(0.6, 0.12, 8, 1).translate(-0.3, 0, 0);
    const tail = mesh(tailGeo, M.cloth, -0.08, 0.02, 0.06); neck.add(tail);
    const pos = tailGeo.attributes.position, orig = pos.array.slice();
    anim.push((t, speed) => {
      for (let k = 0; k < pos.count; k++) { const x = orig[k * 3]; pos.array[k * 3 + 1] = orig[k * 3 + 1] + Math.sin(t * 7 + x * 9) * 0.06 * -x - (1 - speed) * 0.25 * x * x * 4; }
      pos.needsUpdate = true;
    });
  }
  if (acc.has('thrusters')) for (const z of [-0.12, 0.12]) {
    chest.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.32, 12), M.dark, -0.26, 0.5, z));
    const fl = mesh(new THREE.ConeGeometry(0.06, 0.22, 10).rotateX(Math.PI), M.glow, -0.26, 0.24, z); chest.add(fl);
    anim.push((t, speed) => { fl.scale.set(1, 0.6 + speed * 1.4 + Math.sin(t * 30) * 0.15, 1); });
  }
  if (acc.has('tail')) {
    let parent = hips, segs = [];
    for (let k = 0; k < 7; k++) { const p = pivot(parent, k ? -0.11 : -0.18, k ? 0 : -0.02, 0); p.add(mesh(new THREE.SphereGeometry(0.06 - k * 0.006, 10, 8), k === 6 ? M.glow : k % 2 ? M.dark : M.main)); segs.push(p); parent = p; }
    anim.push(t => segs.forEach((s, k) => { s.rotation.z = 0.18 + Math.sin(t * 2.4 - k * 0.6) * 0.18; s.rotation.y = Math.sin(t * 1.7 - k * 0.5) * 0.15; }));
  }
  if (acc.has('crown')) for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2; head.add(mesh(new THREE.ConeGeometry(0.03, 0.12, 6), M.glow, Math.cos(a) * 0.13, 0.36, Math.sin(a) * 0.13));
  }

  // glow light that follows the fighter (subtle rim / impact flash)
  const light = new THREE.PointLight(C.glow, 1.2, 4, 2); light.position.set(0.3, 1.4, 0); root.add(light);

  // ---------- pose system ----------
  const cur = { ...POSES.idle }, target = { ...POSES.idle };
  let sharp = 10, t = 0;
  const api = {
    root, spec, light, materials: M,
    facing: 1, x: 0, targetX: 0, xSpeed: 6, y: 0, targetY: 0, ySpeed: 6,
    moveSpeed: 0, alive: true, idle: true,
    pose(name, k = 10) { Object.assign(target, POSES[name] || POSES.idle); sharp = k; },
    poseRaw(obj, k = 10) { Object.assign(target, obj); sharp = k; },
    handWorld(side = 'L') {
      const v = new THREE.Vector3(0, -0.4, 0); (side === 'L' ? armL.fa : armR.fa).localToWorld(v); return v;
    },
    chestWorld() { const v = new THREE.Vector3(0, 0.45, 0); chest.localToWorld(v); return v; },
    update(dt) {
      t += dt;
      const a = 1 - Math.exp(-sharp * dt);
      for (const k of POSE_KEYS) cur[k] += (target[k] - cur[k]) * a;
      if (api.idle && api.alive) {   // breathing bob layered over stance
        const b = Math.sin(t * 3.2) * 0.04;
        cur.chestZ += (target.chestZ + b - cur.chestZ) * 0.2;
      }
      chest.rotation.set(0, cur.chestY, cur.chestZ);
      head.rotation.set(0, -cur.chestY * 0.6, cur.headZ);
      armL.ua.rotation.set(cur.uaLX, 0, cur.uaLZ); armL.fa.rotation.set(0, 0, cur.faLZ);
      armR.ua.rotation.set(-cur.uaRX, 0, cur.uaRZ); armR.fa.rotation.set(0, 0, cur.faRZ);
      legL.th.rotation.set(0, 0, cur.thLZ); legL.sh.rotation.set(0, 0, cur.shLZ);
      legR.th.rotation.set(0, 0, cur.thRZ); legR.sh.rotation.set(0, 0, cur.shRZ);
      // keep feet on the floor: hip height from the longer leg
      const reach = th => thLen * Math.cos(th.th) + shLen * Math.cos(th.th + th.sh);
      const legH = Math.max(reach({ th: cur.thLZ, sh: cur.shLZ }), reach({ th: cur.thRZ, sh: cur.shRZ }));
      hips.position.y = legH + 0.06 + 0.05 + cur.lift;
      hips.position.x = cur.bodyX;
      body.rotation.z = cur.bodyZ;
      // world position
      const ax = 1 - Math.exp(-api.xSpeed * dt);
      const prev = api.x; api.x += (api.targetX - api.x) * ax;
      api.y += (api.targetY - api.y) * (1 - Math.exp(-api.ySpeed * dt));
      api.moveSpeed = Math.min(1, Math.abs(api.x - prev) / Math.max(dt, 1e-3) / 3);
      root.position.set(api.x, api.y, 0);
      root.rotation.y = api.facing > 0 ? 0 : Math.PI;
      for (const g of glowMats) g.emissiveIntensity = 0.8 + cur.glow * 1.4;
      light.intensity = 0.4 + cur.glow * 2.2;
      anim.forEach(f => f(t, api.moveSpeed));
    },
  };
  return api;
}
