import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const up = new THREE.Vector3(0, 1, 0);

// Un cycle comprend les deux appuis. Cadence en radians par seconde réelle à ×1,
// indépendante de l'accélération interne de l'horloge de simulation.
export function skierCycleRate({ speed = 5, effort = 0.7 }) {
  return 2 * Math.PI * (0.42 + 0.6 * clamp(effort, 0, 1)) * clamp(speed / 6, 0.75, 1.15);
}

// Repère local : +Z vers l'avant, +Y vers le haut. Les articulations sont
// placées explicitement pour garder les mains sur les bâtons et les skis aux pieds.
export function skierPose({ phase = 0, pose = 'ski', grade = 0, turn = 0, speed = 5, effort = 0.7, recoil = 0, reloading = false }) {
  const prone = pose === 'prone';
  const standing = pose === 'standing';
  const downhill = grade < -2 && !prone && !standing;
  const oneTime = grade > 2 || speed < 4;
  const moving = speed > 0.5;
  const skating = !prone && !standing && !downhill && moving;
  const intensity = clamp(effort, 0, 1);
  const stroke = 0.55 + intensity * 0.45;
  const wave = skating ? Math.sin(phase) : 0;
  const push = skating ? Math.cos(phase) : 0;
  // Un double planté par pas (1 temps) ou pour deux pas (2 temps).
  const poleWave = skating ? Math.sin(oneTime ? phase * 2 : phase) : 0;
  const lean = clamp(turn, -0.3, 0.3);
  const hip = prone ? [0, 0.32, -0.35] : [wave * 0.14 * stroke - lean * 0.8, downhill ? 0.87 : 1.03, -0.07];
  // L'inclinaison fait pivoter le buste autour des hanches, sans l'allonger.
  const bend = downhill ? 1.14 : standing ? 0.10 :
    0.40 + clamp(grade, 0, 25) * 0.012 + (skating ? intensity * 0.18 + poleWave * 0.10 * stroke : 0);
  const lateral = -lean * 0.65;
  const torsoLengthFixed = 0.8;
  const sagittal = Math.sqrt(torsoLengthFixed ** 2 - lateral ** 2);
  const shoulder = prone ? [0, 0.48, 0.62] : [
    hip[0] + lateral, hip[1] + Math.cos(bend) * sagittal, hip[2] + Math.sin(bend) * sagittal,
  ];
  const head = prone ? [0, 0.58, 0.98] : [shoulder[0], shoulder[1] + 0.32, shoulder[2] + 0.08];
  // Décaler la carabine suivant la normale du dos, même en position de descente.
  const torsoY = shoulder[1] - hip[1], torsoZ = shoulder[2] - hip[2];
  const torsoLength = Math.hypot(torsoY, torsoZ);
  const backRifle = [shoulder[0], hip[1] + torsoY * 0.65 + torsoZ / torsoLength * 0.43,
    hip[2] + torsoZ * 0.65 - torsoY / torsoLength * 0.43];
  const sides = [-1, 1].map((side) => {
    const foot = prone ? [side * 0.23, 0.13, -1.02] : [side * (0.25 + Math.max(0, wave * side) * 0.42 * stroke), 0.13 + (skating ? Math.max(0, -push * side) * 0.08 * stroke : 0), skating ? push * side * 0.42 * stroke : -0.06];
    const legHip = [hip[0] + side * 0.18, hip[1], hip[2]];
    const knee = prone ? [side * 0.22, 0.23, -0.69] : [(legHip[0] + foot[0]) / 2, (legHip[1] + foot[1]) / 2 - 0.06, (legHip[2] + foot[2]) / 2 + (downhill ? 0.4 : 0.23)];
    const armShoulder = [shoulder[0] + side * 0.26, shoulder[1], shoulder[2]];
    let elbow, hand, poleTip;
    if (prone || standing) {
      // Main droite sur la détente, gauche sous le fût ; coudes au tapis en couché.
      hand = [side < 0 ? 0.13 : 0.29, prone ? 0.56 : 1.64, side < 0 ? 1.18 : 0.63];
      elbow = [side * (prone ? 0.4 : 0.33), prone ? 0.16 : side < 0 ? 1.26 : 1.56, prone ? 0.72 : 0.23];
      poleTip = [side * 0.65, 0.08, -0.9];
      if (reloading && side > 0) {
        hand = [0.34, prone ? 0.66 : 1.74, prone ? 0.78 : 0.48];
        elbow = [0.52, prone ? 0.35 : 1.5, 0.3];
      }
    } else {
      if (skating) {
        // Retour aérien, planté devant les chaussures, puis poussée vers l'arrière.
        const polePhase = oneTime ? phase * 2 : phase;
        const recovery = Math.max(0, Math.cos(polePhase));
        const angle = -0.20 + poleWave * (0.25 + intensity * 0.30);
        const lift = recovery * (0.10 + intensity * 0.14);
        hand = [shoulder[0] + side * 0.43,
          0.07 + 1.5 * Math.cos(angle) + lift,
          0.23 + poleWave * (0.28 + intensity * 0.20)];
        poleTip = [hand[0], 0.07 + lift, hand[2] + 1.5 * Math.sin(angle)];
      } else {
        hand = [shoulder[0] + side * 0.43, downhill ? 0.85 : 1.03, downhill ? 0.83 : 0.23];
        const vertical = Math.min(1.48, hand[1] - 0.07);
        poleTip = [hand[0], hand[1] - vertical, hand[2] - Math.sqrt(1.5 ** 2 - vertical ** 2)];
      }
      // Deux segments de bras de taille constante, coude fléchi vers l'extérieur.
      const direction = new THREE.Vector3(...hand).sub(new THREE.Vector3(...armShoulder));
      const distance = Math.min(direction.length(), 0.899);
      direction.normalize();
      const corrected = new THREE.Vector3(...armShoulder).addScaledVector(direction, distance);
      const shift = corrected.clone().sub(new THREE.Vector3(...hand));
      hand = corrected.toArray();
      poleTip = new THREE.Vector3(...poleTip).add(shift).toArray();
      const bendDirection = new THREE.Vector3(side, 0, -0.35);
      bendDirection.addScaledVector(direction, -bendDirection.dot(direction)).normalize();
      elbow = new THREE.Vector3(...armShoulder).addScaledVector(direction, distance / 2)
        .addScaledVector(bendDirection, Math.sqrt(0.45 ** 2 - (distance / 2) ** 2)).toArray();

    }
    return { hip: legHip, knee, foot, shoulder: armShoulder, elbow, hand, poleTip,
      skiYaw: prone || standing ? side * 0.035 : downhill ? -lean * 0.4 : side * (0.09 + Math.max(0, wave * side) * 0.26 * stroke), side };
  });
  return { hip, shoulder, head, sides, prone, standing, downhill,
    technique: prone ? 'prone' : standing ? 'standing' : downhill ? 'downhill' : !moving ? 'idle' : oneTime ? 'skate-1' : 'skate-2',
    rifle: prone ? [0.23, 0.56, 0.96 - recoil * 0.1] : standing ? [0.23, 1.64, 0.69 - recoil * 0.1] : backRifle,
    riflePitch: -Math.atan2(torsoY, torsoZ) };
}

export function createArticulatedSkier(teamMaterial) {
  const group = new THREE.Group();
  group.name = 'articulated-skier';
  const dark = new THREE.MeshStandardMaterial({ color: '#162033', roughness: 0.65 });
  const skin = new THREE.MeshStandardMaterial({ color: '#e5b996', roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: '#8b9aaa', metalness: 0.6, roughness: 0.35 });
  const glasses = new THREE.MeshStandardMaterial({ color: '#38bdf8', metalness: 0.45, roughness: 0.18 });
  const limbGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
  const nodeGeo = new THREE.SphereGeometry(1, 8, 6);
  const mesh = (geometry, material) => { const m = new THREE.Mesh(geometry, material); group.add(m); return m; };
  const limb = (radius, material = teamMaterial) => { const m = mesh(limbGeo, material); m.userData.radius = radius; return m; };
  const torso = limb(0.25);
  const hips = mesh(nodeGeo, teamMaterial); hips.scale.set(0.28, 0.19, 0.22);
  const head = mesh(nodeGeo, skin); head.scale.set(0.19, 0.23, 0.2);
  const hat = mesh(nodeGeo, teamMaterial); hat.scale.set(0.2, 0.14, 0.21);
  const goggles = mesh(new THREE.BoxGeometry(0.32, 0.095, 0.08), glasses);
  const sides = [-1, 1].map(() => ({
    thigh: limb(0.13), shin: limb(0.095), upperArm: limb(0.09), forearm: limb(0.075), pole: limb(0.018, steel),
    knee: mesh(nodeGeo, teamMaterial), elbow: mesh(nodeGeo, teamMaterial),
    hand: mesh(nodeGeo, dark), boot: mesh(new THREE.BoxGeometry(0.2, 0.19, 0.38), dark),
    ski: mesh(new THREE.BoxGeometry(0.14, 0.055, 2.45), dark),
  }));
  const rifle = new THREE.Group(); group.add(rifle);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.17, 0.65), dark); stock.position.z = -0.35;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 6), steel); barrel.rotation.x = Math.PI / 2; barrel.position.z = 0.31;
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.07, 0.14), dark); sight.position.set(0, 0.12, 0.12);
  rifle.add(stock, barrel, sight);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), new THREE.MeshBasicMaterial({ color: '#fef08a' }));
  flash.position.z = 0.72; flash.visible = false; rifle.add(flash);
  return { group, torso, hips, head, hat, goggles, sides, rifle, flash, phase: 0, points: new Map(), initialized: false };
}

export function animateArticulatedSkier(rig, state, dt) {
  const rate = Math.max(0, state.rate ?? 1);
  const elapsed = Math.max(0, dt) * rate;
  if (rig.initialized && elapsed === 0) return;
  if (state.pose === 'ski' && state.speed > 0.5) rig.phase += elapsed * skierCycleRate(state);
  const target = skierPose({ ...state, phase: rig.phase + (state.seed || 0) });
  const blend = rig.initialized ? 1 - Math.exp(-elapsed * 10) : 1;
  const point = (name, value) => {
    let p = rig.points.get(name);
    if (!p) { p = new THREE.Vector3(...value); rig.points.set(name, p); }
    else p.lerp(new THREE.Vector3(...value), blend);
    return p;
  };
  const delta = new THREE.Vector3();
  const connect = (m, a, b) => {
    delta.subVectors(b, a);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.set(m.userData.radius, Math.max(0.001, delta.length()), m.userData.radius);
    m.quaternion.setFromUnitVectors(up, delta.normalize());
  };
  const hip = point('hip', target.hip), shoulder = point('shoulder', target.shoulder);
  // L’interpolation des positions ne doit pas non plus étirer le buste.
  const torsoSize = new THREE.Vector3(...target.shoulder).distanceTo(new THREE.Vector3(...target.hip));
  shoulder.sub(hip).setLength(torsoSize).add(hip);
  connect(rig.torso, hip, shoulder);
  rig.hips.position.copy(hip);
  rig.head.position.copy(point('head', target.head));
  rig.hat.position.copy(rig.head.position); rig.hat.position.y += 0.16;
  rig.goggles.position.copy(rig.head.position); rig.goggles.position.z += 0.19; rig.goggles.position.y += 0.04;
  target.sides.forEach((s, i) => {
    const part = rig.sides[i];
    const points = Object.fromEntries(['hip', 'knee', 'foot', 'shoulder', 'elbow', 'hand', 'poleTip'].map((k) => [k, point(`${i}:${k}`, s[k])]));
    connect(part.thigh, points.hip, points.knee); connect(part.shin, points.knee, points.foot);
    connect(part.upperArm, points.shoulder, points.elbow); connect(part.forearm, points.elbow, points.hand);
    part.knee.position.copy(points.knee); part.knee.scale.setScalar(0.12);
    part.elbow.position.copy(points.elbow); part.elbow.scale.setScalar(0.085);
    part.hand.position.copy(points.hand); part.hand.scale.setScalar(0.085);
    part.boot.position.copy(points.foot); part.boot.position.y += 0.04;
    part.ski.position.copy(points.foot); part.ski.position.y -= 0.08;
    part.ski.rotation.y += (s.skiYaw - part.ski.rotation.y) * blend;
    part.boot.rotation.y = part.ski.rotation.y;
    part.pole.visible = !target.prone && !target.standing;
    connect(part.pole, points.hand, points.poleTip);
  });
  rig.rifle.position.copy(point('rifle', target.rifle));
  const aim = target.prone || target.standing;
  const riflePitch = aim ? -0.025 + (state.recoil || 0) * 0.09 : target.riflePitch;
  rig.rifle.rotation.x += (riflePitch - rig.rifle.rotation.x) * blend;
  rig.rifle.rotation.z += ((aim ? 0 : -0.28) - rig.rifle.rotation.z) * blend;
  rig.flash.visible = aim && !!state.flash;
  rig.group.userData.technique = target.technique;
  rig.initialized = true;
}
