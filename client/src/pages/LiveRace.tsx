import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { api, getToken } from '../api';
import { getSocket } from '../socket';
import { Bar, Loading } from '../ui';
import AthleteDetail from '../AthleteDetail';
import { fmtTime, RACE_ICONS, RACE_NAMES, segmentAt } from '../util';

const ELEV_SCALE = 0.55;
const WORLD_LEN = 300;
const TRACK_HALF = 6.5;

const KIND_COLORS: Record<string, string> = {
  climb: '#c7d2fe',
  flat: '#e0f2fe',
  descent: '#67e8f9',
  range: '#fecaca',
};

const KIND_LABEL: Record<string, string> = {
  climb: 'Montée',
  flat: 'Plat',
  descent: 'Descente',
  range: 'Pas de tir',
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function colorForTeam(teamId: string, myTeamId?: string | null): string {
  if (myTeamId && teamId === myTeamId) return '#facc15';
  return `hsl(${hashStr(teamId || 'x') % 360}, 68%, 58%)`;
}

function energyColor(e: number): string {
  if (e > 55) return '#34d399';
  if (e > 28) return '#fbbf24';
  return '#f87171';
}

function shortName(name: string): string {
  const parts = String(name || '').trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

function makeLabel(text: string, isMine: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 44px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = Math.min(360, ctx.measureText(text).width + 36);
  const x0 = (384 - tw) / 2;
  const r = 24;
  ctx.beginPath();
  ctx.moveTo(x0 + r, 12);
  ctx.lineTo(x0 + tw - r, 12);
  ctx.quadraticCurveTo(x0 + tw, 12, x0 + tw, 12 + r);
  ctx.lineTo(x0 + tw, 84 - r);
  ctx.quadraticCurveTo(x0 + tw, 84, x0 + tw - r, 84);
  ctx.lineTo(x0 + r, 84);
  ctx.quadraticCurveTo(x0, 84, x0, 84 - r);
  ctx.lineTo(x0, 12 + r);
  ctx.quadraticCurveTo(x0, 12, x0 + r, 12);
  ctx.closePath();
  ctx.fillStyle = isMine ? 'rgba(250,204,21,0.95)' : 'rgba(8,17,31,0.78)';
  ctx.fill();
  ctx.fillStyle = isMine ? '#1c1917' : '#e2e8f0';
  ctx.fillText(text, 192, 50, 350);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(7.6, 1.9, 1);
  sp.renderOrder = 20;
  return sp;
}

// ---------------------------------------------------------------------------
// Scène 3D : ruban de piste avec relief, sapins, montagnes, portiques et skieurs
// ---------------------------------------------------------------------------
function RaceScene({ course, entrants, myTeamId, snapshotRef, viewRef }: any) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !course || !entrants?.length) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1e36');
    scene.fog = new THREE.Fog('#0b1e36', 130, 560);

    const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 3000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 500);
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight('#dbeafe', '#0f172a', 1.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.8);
    sun.position.set(70, 140, 90);
    scene.add(sun);
    const rim = new THREE.DirectionalLight('#7dd3fc', 0.65);
    rim.position.set(-90, 40, -80);
    scene.add(rim);

    const segs: any[] = course.segments;
    const total: number = course.total;
    const zAt = (d: number) => (0.5 - Math.max(0, Math.min(total, d)) / total) * WORLD_LEN;
    const elevAt = (d: number) => {
      const dd = Math.max(0, Math.min(total, d));
      let lo = 0;
      let hi = segs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (dd < segs[mid].start + segs[mid].len) hi = mid;
        else lo = mid + 1;
      }
      const s = segs[lo];
      return (s.elev + ((dd - s.start) * s.grad) / 100) * ELEV_SCALE;
    };

    // --- Ruban de piste ---
    const topPos: number[] = [];
    const topCol: number[] = [];
    const wallPos: number[] = [];
    const wallCol: number[] = [];
    const pushTri = (arr: number[], carr: number[], c: THREE.Color, a: number[], b: number[], d: number[]) => {
      for (const v of [a, b, d]) {
        arr.push(v[0], v[1], v[2]);
        carr.push(c.r, c.g, c.b);
      }
    };
    for (const s of segs) {
      const d0 = s.start;
      const d1 = s.start + s.len;
      const y0 = elevAt(d0) + 0.08;
      const y1 = elevAt(d1) + 0.08;
      const z0 = zAt(d0);
      const z1 = zAt(d1);
      const base = new THREE.Color(KIND_COLORS[s.kind] || '#e2e8f0');
      const tx = TRACK_HALF;
      // dessus
      const p0 = [-tx, y0, z0];
      const p1 = [tx, y0, z0];
      const p2 = [tx, y1, z1];
      const p3 = [-tx, y1, z1];
      pushTri(topPos, topCol, base, p0, p1, p2);
      pushTri(topPos, topCol, base, p0, p2, p3);
      // joues latérales
      const dark = base.clone().multiplyScalar(0.5);
      const depth = 2.2;
      for (const side of [-1, 1]) {
        const x = side * tx;
        const a = [x, y0, z0];
        const b = [x, y1, z1];
        const c = [x, y1 - depth, z1];
        const d = [x, y0 - depth, z0];
        pushTri(wallPos, wallCol, dark, a, b, c);
        pushTri(wallPos, wallCol, dark, a, c, d);
      }
    }
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(topPos, 3));
    topGeo.setAttribute('color', new THREE.Float32BufferAttribute(topCol, 3));
    topGeo.computeVertexNormals();
    const topMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04, side: THREE.DoubleSide });
    scene.add(new THREE.Mesh(topGeo, topMat));
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
    wallGeo.computeVertexNormals();
    scene.add(new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })));

    // --- Pas de tir : tapis + fanions ---
    for (const s of segs) {
      if (s.kind !== 'range') continue;
      const d0 = s.start;
      const d1 = s.start + s.len;
      const mid = (d0 + d1) / 2;
      const z0 = zAt(d0);
      const z1 = zAt(d1);
      const lenZ = Math.max(1.5, Math.abs(z1 - z0));
      const mat = new THREE.Mesh(
        new THREE.BoxGeometry(TRACK_HALF * 2 - 0.8, 0.16, lenZ),
        new THREE.MeshStandardMaterial({ color: '#ef4444', transparent: true, opacity: 0.55, roughness: 0.6, emissive: '#7f1d1d', emissiveIntensity: 0.25 }),
      );
      mat.position.set(0, elevAt(mid) + 0.22, (z0 + z1) / 2);
      scene.add(mat);
      const flagColor = s.shoot === 'prone' ? '#38bdf8' : '#f472b6';
      for (const side of [-1, 1]) {
        const px = side * (TRACK_HALF + 0.9);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4.2, 6), new THREE.MeshStandardMaterial({ color: '#e2e8f0' }));
        post.position.set(px, elevAt(d0) + 2.1, z0);
        scene.add(post);
        const flag = new THREE.Mesh(
          new THREE.PlaneGeometry(1.7, 1.05),
          new THREE.MeshStandardMaterial({ color: flagColor, side: THREE.DoubleSide, emissive: flagColor, emissiveIntensity: 0.35 }),
        );
        flag.position.set(px + side * 0.85, elevAt(d0) + 3.55, z0);
        scene.add(flag);
      }
    }

    // --- Portiques départ / arrivée ---
    const addGate = (dist: number, color: string) => {
      const z = zAt(dist);
      const y = elevAt(dist);
      const postGeo = new THREE.BoxGeometry(0.3, 4.4, 0.3);
      const postMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0' });
      const l = new THREE.Mesh(postGeo, postMat);
      l.position.set(-TRACK_HALF - 0.6, y + 2.2, z);
      const r = new THREE.Mesh(postGeo, postMat);
      r.position.set(TRACK_HALF + 0.6, y + 2.2, z);
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(2 * TRACK_HALF + 1.6, 0.55, 0.4),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45 }),
      );
      bar.position.set(0, y + 4.55, z);
      scene.add(l, r, bar);
    };
    addGate(0, '#22d3ee');
    addGate(total, '#f59e0b');

    // --- Décor déterministe (montagnes, sapins) ---
    let seed = 987654321;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const mtnMatA = new THREE.MeshStandardMaterial({ color: '#1d3f6b', roughness: 1, flatShading: true });
    const mtnMatB = new THREE.MeshStandardMaterial({ color: '#17335a', roughness: 1, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: '#dbeafe', roughness: 0.9, flatShading: true });
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const z = -155 + (i / 17) * 310 + (rnd() - 0.5) * 16;
      const x = side * (100 + rnd() * 90);
      const h = 48 + rnd() * 58;
      const r = 32 + rnd() * 30;
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), i % 3 === 0 ? mtnMatA : mtnMatB);
      m.position.set(x, -16 + h / 2, z);
      scene.add(m);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.37, h * 0.33, 7), capMat);
      cap.position.set(x, -16 + h * 0.835, z);
      scene.add(cap);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.9, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#3f2d1f', roughness: 1 });
    const leafGeo = new THREE.ConeGeometry(0.95, 3.4, 7);
    const leafMatA = new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.9, flatShading: true });
    const leafMatB = new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.9, flatShading: true });
    for (let i = 0; i < 90; i++) {
      const dist = 40 + rnd() * (total - 80);
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (TRACK_HALF + 3.5 + rnd() * 13);
      const y = elevAt(dist) - 0.2;
      const z = zAt(dist);
      const sc = 0.8 + rnd() * 0.8;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(x, y + 0.45 * sc, z);
      trunk.scale.setScalar(sc);
      const leaf = new THREE.Mesh(leafGeo, i % 2 ? leafMatA : leafMatB);
      leaf.position.set(x, y + (0.9 + 1.7) * sc, z);
      leaf.scale.setScalar(sc);
      scene.add(trunk, leaf);
    }

    // --- Skieurs ---
    const runnerRoot = new THREE.Group();
    scene.add(runnerRoot);
    const bodyGeo = new THREE.CapsuleGeometry(0.38, 0.85, 4, 8);
    const headGeo = new THREE.SphereGeometry(0.26, 10, 8);
    const skiGeo = new THREE.BoxGeometry(0.55, 0.1, 1.8);
    const skiMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.6 });
    const headMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.55 });
    const teamMats = new Map<string, THREE.MeshStandardMaterial>();
    const getTeamMat = (teamId: string) => {
      let m = teamMats.get(teamId);
      if (!m) {
        const isMine = !!myTeamId && teamId === myTeamId;
        const c = new THREE.Color(colorForTeam(teamId, myTeamId));
        m = new THREE.MeshStandardMaterial({
          color: c,
          roughness: 0.45,
          emissive: isMine ? c : new THREE.Color('#000000'),
          emissiveIntensity: isMine ? 0.6 : 0,
        });
        teamMats.set(teamId, m);
      }
      return m;
    };
    const runners = new Map<string, any>();
    for (const e of entrants) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, getTeamMat(e.teamId));
      body.position.y = 1.2;
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = 2.08;
      const skis = new THREE.Mesh(skiGeo, skiMat);
      skis.position.y = 0.12;
      g.add(body, head, skis);
      const label = makeLabel(`${e.bib} · ${shortName(e.name)}`, e.teamId === myTeamId);
      label.position.set(0, 3.35, 0);
      g.add(label);
      g.visible = false;
      const lane = ((hashStr(e.key) % 9) - 4) * 0.82;
      runnerRoot.add(g);
      runners.set(e.key, {
        group: g, label, lane, teamId: e.teamId,
        displayDist: e.legStart || 0, target: undefined as number | undefined, flags: 0, started: false, rank: 99, speed: 0, init: false,
      });
    }

    // Anneau de sélection
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.15, 8, 32),
      new THREE.MeshBasicMaterial({ color: '#fde047' }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);

    // --- Boucle d'animation ---
    const camPos = new THREE.Vector3(20, 24, zAt(0) + 30);
    const lookTarget = new THREE.Vector3(0, elevAt(0), zAt(0));
    const tmpDesired = new THREE.Vector3();
    const tmpLook = new THREE.Vector3();
    const targetPos = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const projCenter = new THREE.Vector3();
    const projEdge = new THREE.Vector3();
    const labelOrder: { key: string; st: any; priority: number }[] = [];
    let camInit = false;
    let lastT = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.08, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      const snap = snapshotRef.current;
      const view = viewRef.current || {};
      if (snap && snap.r) {
        const rows: any[] = Array.isArray(snap.r) ? snap.r : Object.values(snap.r);
        for (const row of rows) {
          const key = row[0];
          const st = runners.get(key);
          if (!st) continue;
          st.target = row[1];
          st.speed = row[2];
          st.flags = row[5] || 0;
          st.rank = row[8] || 99;
          st.started = !!row[11];
          if (!st.init) {
            st.displayDist = row[1];
            st.init = true;
          }
        }
      }
      const smooth = 1 - Math.exp(-dt * 16);
      ring.visible = false;
      labelOrder.length = 0;
      for (const [key, st] of runners) {
        if (st.target === undefined) continue;
        const diff = st.target - st.displayDist;
        if (Math.abs(diff) > 500) st.displayDist = st.target;
        else st.displayDist += diff * smooth;
        const visible = st.started && !(st.flags & 4);
        st.group.visible = visible;
        if (!visible) {
          st.label.visible = false;
          continue;
        }
        const y = elevAt(st.displayDist);
        const z = zAt(st.displayDist);
        st.group.position.set(st.lane, y + 0.05, z);
        if (!(st.flags & 3) && st.speed > 0.5) {
          st.group.position.y += Math.sin(now * 0.012 + (hashStr(key) % 100)) * 0.08;
        }
        const isSel = key === view.selectedKey;
        st.label.visible = false;
        if (isSel || st.teamId === myTeamId || st.rank <= 8 || !!(st.flags & 1)) {
          labelOrder.push({
            key,
            st,
            priority: isSel ? 0 : st.teamId === myTeamId ? 1 : !!(st.flags & 1) ? 2 : 3 + Math.min(89, st.rank || 99),
          });
        }
        if (isSel) {
          ring.visible = true;
          ring.position.set(st.lane, y + 0.2, z);
        }
      }

      // Cible de caméra : athlète sélectionné sinon le plus avancé
      let follow: any = null;
      const selSt = runners.get(view.selectedKey);
      if (selSt && selSt.group.visible) follow = selSt;
      if (!follow) {
        for (const st of runners.values()) {
          if (!st.group.visible) continue;
          if (!follow || st.displayDist > follow.displayDist) follow = st;
        }
      }
      if (follow) {
        targetPos.set(follow.lane * 0.6, elevAt(follow.displayDist) + 1.4, zAt(follow.displayDist));
        if (!camInit) {
          camPos.set(targetPos.x + 17, targetPos.y + 11, targetPos.z + 25);
          lookTarget.copy(targetPos);
          camInit = true;
        }
        if (view.cameraMode === 'overview') {
          tmpDesired.set(0, 250, 270);
          tmpLook.set(0, 12, -10);
        } else if (view.cameraMode === 'close') {
          tmpDesired.set(targetPos.x + 4.2, targetPos.y + 2.8, targetPos.z + 8.4);
          tmpLook.set(targetPos.x, targetPos.y + 1.0, targetPos.z - 1.1);
        } else {
          tmpDesired.set(targetPos.x + 17, targetPos.y + 11, targetPos.z + 25);
          tmpLook.set(targetPos.x, targetPos.y + 1, targetPos.z - 4);
        }
        const k = 1 - Math.exp(-dt * (view.cameraMode === 'overview' ? 4 : view.cameraMode === 'close' ? 7 : 4.5));
        camPos.lerp(tmpDesired, k);
        lookTarget.lerp(tmpLook, k);
      }
      const targetFov = view.cameraMode === 'close' ? 32 : 48;
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4));
      if (Math.abs(camera.fov - targetFov) < 0.01) camera.fov = targetFov;
      camera.updateProjectionMatrix();
      camera.position.copy(camPos);
      camera.lookAt(lookTarget);
      camera.updateMatrixWorld();

      // Étiquettes : on masque celles qui se chevaucheraient à l'écran (priorité au coureur sélectionné, puis à mon équipe)
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      camUp.setFromMatrixColumn(camera.matrixWorld, 1);
      const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
      labelOrder.sort((a, b) => a.priority - b.priority);
      for (let i = 0; i < labelOrder.length; i++) {
        const st = labelOrder[i].st;
        const wx = st.lane;
        const wy = st.group.position.y + 3.35;
        const wz = st.group.position.z;
        projCenter.set(wx, wy, wz).project(camera);
        if (projCenter.z > 1 || projCenter.z < -1 || Math.abs(projCenter.x) > 1.06 || Math.abs(projCenter.y) > 1.06) continue;
        projEdge.set(wx + camRight.x * 3.9, wy + camRight.y * 3.9, wz + camRight.z * 3.9).project(camera);
        const hw = Math.abs(projEdge.x - projCenter.x) + 0.008;
        projEdge.set(wx + camUp.x * 1.0, wy + camUp.y * 1.0, wz + camUp.z * 1.0).project(camera);
        const hh = Math.abs(projEdge.y - projCenter.y) + 0.014;
        const rect = { x0: projCenter.x - hw, x1: projCenter.x + hw, y0: projCenter.y - hh, y1: projCenter.y + hh };
        let clash = false;
        for (const p of placed) {
          if (!(rect.x1 < p.x0 || rect.x0 > p.x1 || rect.y1 < p.y0 || rect.y0 > p.y1)) { clash = true; break; }
        }
        if (clash) continue;
        placed.push(rect);
        st.label.visible = true;
      }

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.traverse((obj: any) => {
        if (obj.geometry) obj.geometry.dispose?.();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m.map) m.map.dispose?.();
            m.dispose?.();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [course, entrants, myTeamId]);

  return <div ref={mountRef} className="live-canvas" />;
}

// ---------------------------------------------------------------------------
// Écran de résultats si la course est déjà terminée à l'ouverture
// ---------------------------------------------------------------------------
function FinishedScreen({ race, myTeamId, onClose }: any) {
  const raw = race.rawResults;
  const rows: any[] = raw?.results || [];
  const isRelay = raw?.type === 'relay';
  const shown = rows.slice(0, 12);
  const mine = rows.find((r: any) => r.teamId === myTeamId);
  const mineOutside = mine && !shown.includes(mine);

  return (
    <div className="live-overlay">
      <div className="live-top">
        <div className="live-top-left">
          <span className="live-event">{RACE_ICONS[race.type]} {race.typeName} — {race.eventName}</span>
          <span className="tag tag-slate">Course terminée</span>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={onClose}>Fermer</button>
      </div>
      <div className="live-finished-screen">
        <div className="panel live-final-table">
          <h3>🏁 Classement final</h3>
          <table className="data-table">
            <thead>
              <tr><th>#</th><th>{isRelay ? 'Équipe' : 'Athlète'}</th>{!isRelay && <th>Club</th>}<th>Temps</th><th>Fautes</th><th className="num">Pts</th></tr>
            </thead>
            <tbody>
              {shown.map((r: any) => (
                <tr key={r.teamId || r.athleteId} className={r.teamId === myTeamId ? 'mine' : ''}>
                  <td>{r.rank}</td>
                  <td><strong>{isRelay ? r.teamName : r.name}</strong></td>
                  {!isRelay && <td>{r.teamName}</td>}
                  <td className="mono">{fmtTime(r.time)}</td>
                  <td>{r.misses}</td>
                  <td className="num"><strong>{r.points}</strong></td>
                </tr>
              ))}
              {mineOutside && (
                <tr className="mine">
                  <td>{mine.rank}</td>
                  <td><strong>{isRelay ? mine.teamName : mine.name}</strong></td>
                  {!isRelay && <td>{mine.teamName}</td>}
                  <td className="mono">{fmtTime(mine.time)}</td>
                  <td>{mine.misses}</td>
                  <td className="num"><strong>{mine.points}</strong></td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="muted small">La course était déjà terminée lorsque vous l’avez ouverte.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Composant principal : vue en direct
// ---------------------------------------------------------------------------
export default function LiveRace({ raceId, myTeamId, meta, onClose, onSeeResult }: { raceId: string; myTeamId?: string | null; meta?: any; onClose: () => void; onSeeResult?: () => void }) {
  const [race, setRace] = useState<any>(null);
  const [entrants, setEntrants] = useState<any[]>([]);
  const [course, setCourse] = useState<any>(null);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const [selectedKey, setSelectedKey] = useState('');
  const [viewTab, setViewTab] = useState<'mine' | 'all'>(myTeamId ? 'mine' : 'all');
  const [cameraMode, setCameraMode] = useState<'follow' | 'close' | 'overview'>('follow');
  const [feed, setFeed] = useState<any[]>([]);
  const [manualEffort, setManualEffort] = useState<Record<string, number>>({});
  const [manualRange, setManualRange] = useState<Record<string, { min: number; max: number }>>({});
  const [showDetails, setShowDetails] = useState(true);
  const [effortErr, setEffortErr] = useState('');

  const snapshotRef = useRef<any>(null);
  const viewRef = useRef<any>({ selectedKey: '', cameraMode: 'follow' });
  const socketRef = useRef<any>(null);
  const entrantsRef = useRef<Record<string, any>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await api(`/races/${raceId}`);
        if (cancelled) return;
        setRace(r);
        const c = r.liveInfo?.course || r.course;
        setCourse(c);
        const ents: any[] = r.liveInfo?.entrants || [];
        setEntrants(ents);
        entrantsRef.current = Object.fromEntries(ents.map((e: any) => [e.key, e]));
        if (r.liveInfo) {
          const snap = r.liveInfo.snap || r.liveInfo.snapshot;
          if (snap) {
            snapshotRef.current = snap;
            setSnapshot(snap);
            const mine = ents.find((e: any) => e.teamId === (myTeamId || r.myTeamId));
            const sorted = [...(snap.r || [])].sort((a: any, b: any) => (a[8] || 999) - (b[8] || 999));
            const firstKey = mine ? mine.key : sorted[0]?.[0];
            if (firstKey) setSelectedKey((prev) => prev || firstKey);
          }
        } else if (r.status === 'finished' || r.results) {
          setFinished(true);
        }
      } catch (e: any) {
        if (!cancelled) setError(e.message || 'Impossible de charger la course.');
      }
    })();

    const socket = getSocket(getToken());
    socketRef.current = socket;

    const onTick = (payload: any) => {
      if (!payload || payload.raceId !== raceId) return;
      const snap = { t: payload.t, r: payload.r, ev: payload.ev || [], done: !!payload.done };
      snapshotRef.current = snap;
      setSnapshot(snap);
      if (snap.ev.length) {
        const items = snap.ev.map((e: any, i: number) => ({
          id: `${e.t}-${e.k}-${e.type}-${e.stage || ''}-${i}`,
          ...e,
          name: entrantsRef.current[e.k]?.name || '',
          bib: entrantsRef.current[e.k]?.bib,
        }));
        setFeed((prev) => [...items.reverse(), ...prev].slice(0, 40));
      }
      if (snap.done) setFinished(true);
    };
    const onFinished = (p: any) => {
      if (p?.raceId === raceId) setFinished(true);
    };
    const onError = (p: any) => {
      if (p?.raceId === raceId) setError(p.message || 'Erreur pendant la course.');
    };
    const onAck = (p: any) => {
      if (!p) return;
      if (p.ok) setEffortErr('');
      else setEffortErr(p.error || 'Effort refusé.');
    };
    socket.on('race:tick', onTick);
    socket.on('race:finished', onFinished);
    socket.on('race:error', onError);
    socket.on('race:effort:ack', onAck);
    return () => {
      cancelled = true;
      socket.off('race:tick', onTick);
      socket.off('race:finished', onFinished);
      socket.off('race:error', onError);
      socket.off('race:effort:ack', onAck);
    };
  }, [raceId]);

  const effectiveMyTeamId = myTeamId || race?.myTeamId || null;

  const entrantByKey = useMemo(() => {
    const map: Record<string, any> = {};
    for (const e of entrants) map[e.key] = e;
    return map;
  }, [entrants]);

  const liveRows = useMemo(() => {
    const rows: any[] = snapshot?.r || [];
    return rows
      .map((row: any[]) => ({
        key: row[0], dist: row[1], speed: row[2], energy: row[3], effort: row[4], flags: row[5] || 0,
        rangeLeft: row[6] || 0, misses: row[7] || 0, rank: row[8] || 0, finishTime: row[9] || 0,
        leg: row[10] || 0, started: !!row[11], rangeTotal: row[12] || 0,
        draft: row[13] || 0, draftBy: row[14] || '',
        meta: entrantByKey[row[0]],
      }))
      .filter((r: any) => r.meta);
  }, [snapshot, entrantByKey]);

  // Tableau de bord : en relais, une ligne par équipe (relayeur actif)
  const board = useMemo(() => {
    if (race?.type !== 'relay') {
      return [...liveRows].sort((a, b) => (a.rank || 999) - (b.rank || 999));
    }
    const byTeam = new Map<string, any[]>();
    for (const r of liveRows) {
      if (!byTeam.has(r.meta.teamId)) byTeam.set(r.meta.teamId, []);
      byTeam.get(r.meta.teamId)!.push(r);
    }
    const out: any[] = [];
    for (const [teamId, legs] of byTeam) {
      legs.sort((a, b) => a.meta.leg - b.meta.leg);
      const active = legs.find((l) => l.started && !(l.flags & 6)) || legs.find((l) => l.finished) || legs.find((l) => l.started) || legs[0];
      const last = legs[legs.length - 1];
      out.push({
        ...active,
        key: active.key,
        legs,
        teamId,
        teamName: active.meta.teamName,
        athleteName: active.meta.name,
        name: active.meta.teamName,
        misses: legs.reduce((s, l) => s + l.misses, 0),
        rank: last.rank || active.rank,
        finishTime: last.finishTime || active.finishTime,
        dist: Math.max(...legs.map((l) => l.dist)),
      });
    }
    return out.sort((a, b) => (a.rank || 999) - (b.rank || 999));
  }, [liveRows, race?.type]);

  const focusRow = useMemo(() => {
    if (!board.length) return null;
    const direct = board.find((r) => r.key === selectedKey);
    if (direct) return direct;
    const rawRow = liveRows.find((r) => r.key === selectedKey);
    if (rawRow && race?.type === 'relay') {
      const teamRow = board.find((b) => b.teamId === rawRow.meta.teamId);
      if (teamRow) return teamRow;
    }
    return board[0];
  }, [board, liveRows, selectedKey, race?.type]);

  viewRef.current = { selectedKey: focusRow?.key || '', cameraMode };

  // Bascule automatiquement sur « Tous » si aucun athlète de mon équipe n'est engagé
  useEffect(() => {
    if (viewTab !== 'mine') return;
    if (!board.length) return;
    if (effectiveMyTeamId && board.some((r) => r.meta.teamId === effectiveMyTeamId)) return;
    setViewTab('all');
  }, [board, viewTab, effectiveMyTeamId]);

  const visibleBoard = useMemo(() => {
    if (viewTab === 'mine' && effectiveMyTeamId) {
      return board.filter((r) => r.meta.teamId === effectiveMyTeamId);
    }
    return board;
  }, [board, viewTab, effectiveMyTeamId]);

  const focusId: string | undefined = focusRow?.meta?.athleteId;
  const isMine = !!effectiveMyTeamId && focusRow?.meta?.teamId === effectiveMyTeamId;
  const isRelay = race?.type === 'relay';
  const isPackRace = race?.type
    ? ['pursuit', 'mass', 'relay'].includes(race.type)
      || !!(Array.isArray(meta?.raceTypes) ? meta.raceTypes.find((r: any) => r.key === race.type)?.pack : meta?.raceTypes?.[race.type]?.pack)
    : false;

  const selectedAthlete = useMemo(() => {
    const m = focusRow?.meta;
    if (!m) return null;
    return {
      ...m,
      id: m.athleteId,
      flag: m.flag || '',
      countryName: m.countryName || m.country,
      attrs: m.attrs || {},
      overall: m.overall ?? 0,
      traitLabels: m.traitLabels || [],
      form: m.form ?? 50,
      fatigue: m.fatigue ?? 0,
      confShort: m.confShort ?? 50,
      confLong: m.confLong ?? 50,
      teamConf: m.teamConf ?? 50,
      seasonPoints: m.seasonPoints ?? 0,
      seasonRaces: m.seasonRaces ?? 0,
      careerRaces: m.careerRaces ?? 0,
    };
  }, [focusRow?.meta]);

  function selectRow(r: any) {
    setSelectedKey(r.key);
  }

  function sendEffort(value: number | 'auto') {
    const s = socketRef.current;
    if (!s || !focusId) return;
    setEffortErr('');
    s.emit('race:effort', { raceId, athleteId: focusId, effort: value, reqId: Date.now() });
  }

  function sendRange(min: number, max: number) {
    const s = socketRef.current;
    if (!s || !focusId) return;
    setEffortErr('');
    s.emit('race:effort', { raceId, athleteId: focusId, effortMin: min, effortMax: max, reqId: Date.now() });
  }

  function changeEffort(v: number) {
    if (!focusId) return;
    setManualEffort((m) => ({ ...m, [focusId]: v }));
    sendEffort(v);
  }

  function changeRangeMin(v: number) {
    if (!focusId) return;
    const next = { min: v, max: Math.max(v, sliderMaxVal) };
    setManualRange((m) => ({ ...m, [focusId]: next }));
    sendRange(next.min, next.max);
  }

  function changeRangeMax(v: number) {
    if (!focusId) return;
    const next = { min: Math.min(v, sliderMinVal), max: v };
    setManualRange((m) => ({ ...m, [focusId]: next }));
    sendRange(next.min, next.max);
  }

  function autoEffort() {
    if (!focusId) return;
    setManualEffort((m) => {
      const c = { ...m };
      delete c[focusId];
      return c;
    });
    setManualRange((m) => {
      const c = { ...m };
      delete c[focusId];
      return c;
    });
    sendEffort('auto');
  }

  // ------- Rendu -------
  if (error) {
    return (
      <div className="live-overlay">
        <div className="live-top">
          <span className="live-event">Course en direct</span>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Fermer</button>
        </div>
        <div className="center-screen"><div className="fatal">{error}</div></div>
      </div>
    );
  }

  if (!race) {
    return (
      <div className="live-overlay">
        <div className="live-top">
          <span className="live-event">Chargement de la course…</span>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Fermer</button>
        </div>
        <Loading text="Connexion à la course en direct…" />
      </div>
    );
  }

  if (!course || !entrants.length) {
    if (race.rawResults || race.results) {
      return <FinishedScreen race={race} myTeamId={effectiveMyTeamId} onClose={onClose} />;
    }
    return (
      <div className="live-overlay">
        <div className="live-top">
          <span className="live-event">{RACE_ICONS[race.type]} {race.typeName} — {race.eventName}</span>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Fermer</button>
        </div>
        <div className="center-screen">
          <div className="fatal">
            <p>La course n’est pas accessible en direct (elle est peut-être terminée).</p>
            <button className="btn btn-primary" onClick={onClose}>Fermer et actualiser</button>
          </div>
        </div>
      </div>
    );
  }

  const t = snapshot?.t || 0;
  const wind = race.courseInfo?.wind;
  const seg = focusRow ? segmentAt(course, Math.min(focusRow.dist, course.total)) : null;
  const inRange = focusRow ? !!(focusRow.flags & 1) : false;
  const shootStage = inRange && seg?.kind === 'range' ? (seg.shoot === 'prone' ? 'Tir couché' : 'Tir debout') : null;
  const currentEffortPct = focusId ? Math.max(30, Math.min(100, Math.round((focusRow?.effort ?? 0.7) * 100))) : 70;
  const rangeState = focusId ? manualRange[focusId] : undefined;
  const sliderMinVal = rangeState?.min ?? Math.max(30, Math.min(85, currentEffortPct - 15));
  const sliderMaxVal = rangeState?.max ?? Math.max(sliderMinVal, Math.min(100, currentEffortPct + 10));
  const sliderVal = focusId ? (manualEffort[focusId] ?? currentEffortPct) : 70;
  const isManual = isPackRace ? !!rangeState : !!(focusId && manualEffort[focusId] !== undefined);
  const draftActive = (focusRow?.draft || 0) > 0.02;
  const draftByMeta = focusRow?.draftBy ? entrantByKey[focusRow.draftBy] : null;
  const focusAspiration = focusRow?.meta?.attrs?.aspiration ?? 50;
  const draftSavingPct = draftActive ? Math.max(1, Math.round((focusRow?.draft || 0) * (0.08 + 0.24 * (focusAspiration / 100)) * 100)) : 0;
  const podium = board.slice(0, 3);

  return (
    <div className="live-overlay">
      <div className="live-top">
        <div className="live-top-left">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>← Quitter</button>
          <span className="live-event">
            {RACE_ICONS[race.type]} {race.typeName} — {race.eventName}
          </span>
          {finished ? <span className="tag tag-green">Terminée</span> : <span className="live-badge">● EN DIRECT</span>}
          <span className="live-clock mono">⏱ {fmtTime(t)}</span>
        </div>
        <div className="live-top-right">
          <span className="live-weather" title="Conditions météo">🌡️ {race.courseInfo?.temp} °C</span>
          <span className="live-weather" title="Qualité de la neige">❄️ {race.courseInfo?.snow}</span>
          {wind && (
            <span className="live-weather live-wind" title="Vent">
              <i className="wind-arrow" style={{ transform: `rotate(${wind.dir}deg)` }}>↑</i>
              {wind.label} {wind.speed} m/s
            </span>
          )}
        </div>
      </div>

      <div className="live-main">
        <div className="live-stage">
          <RaceScene
            course={course}
            entrants={entrants}
            myTeamId={effectiveMyTeamId}
            snapshotRef={snapshotRef}
            viewRef={viewRef}
          />

          {/* HUD athlète sélectionné */}
          {focusRow && (
            <div className="live-hud">
              <div className="live-hud-name">
                <span className="live-dot" style={{ background: colorForTeam(focusRow.meta.teamId, effectiveMyTeamId) }} />
                <strong>{isRelay ? focusRow.meta.teamName : focusRow.meta.name}</strong>
                <span className="muted small">{isRelay ? `${shortName(focusRow.meta.name)} · relais ${focusRow.meta.leg + 1}/4` : focusRow.meta.teamName}</span>
                <button
                  className="live-hud-btn"
                  onClick={() => setShowDetails((v) => !v)}
                  title="Afficher ou masquer la fiche de caractéristiques"
                >
                  📊 {showDetails ? 'Masquer la fiche' : 'Caractéristiques'}
                </button>
              </div>
              <div className="live-hud-sub">
                <span>#{focusRow.rank || '–'} · {(focusRow.dist / 1000).toFixed(2)} km / {(course.total / 1000).toFixed(1)} km</span>
                <span>
                  📐 Pente {seg ? `${seg.grad > 0 ? '+' : ''}${seg.grad} %` : '—'} · {KIND_LABEL[seg?.kind] || ''}
                </span>
              </div>
              <div className="live-hud-bars">
                <span className="live-hud-bar"><em>Énergie</em><Bar value={focusRow.energy} color={energyColor(focusRow.energy)} height={7} /><b>{Math.round(focusRow.energy)}%</b></span>
                <span className="live-hud-bar"><em>Vitesse</em><strong>{Math.round(focusRow.speed * 3.6)} km/h</strong></span>
                <span className="live-hud-bar"><em>Effort</em><strong>{Math.round((focusRow.effort ?? 0.7) * 100)}%</strong></span>
                <span className="live-hud-bar"><em>Fautes</em><strong>{focusRow.misses}</strong></span>
              </div>
              <div className={`live-draft-badge ${draftActive ? 'active' : 'off'}`}>
                {draftActive ? (
                  <>
                    💨 Aspiration : dans les skis de <strong>{draftByMeta ? shortName(draftByMeta.name) : 'un adversaire'}</strong>
                    {' '}· −{draftSavingPct} % d’énergie
                  </>
                ) : (
                  <>💨 Aspiration inactive (aucun skieur à moins de 25 m devant)</>
                )}
              </div>
              {shootStage && (
                <div className="live-shoot-alert">
                  🎯 {shootStage} — {focusRow.rangeLeft > 0 ? `${focusRow.rangeLeft.toFixed(1)} s restantes` : 'bientôt terminé'}
                </div>
              )}
            </div>
          )}

          {/* Fiche de caractéristiques de l'athlète sélectionné */}
          {showDetails && selectedAthlete && (
            <div className="live-characteristics">
              <div className="live-char-head">
                <span>📊 Caractéristiques · {focusRow?.meta?.teamName}</span>
                <button className="icon-btn" onClick={() => setShowDetails(false)} aria-label="Fermer la fiche">✕</button>
              </div>
              <AthleteDetail a={selectedAthlete} showHidden={isMine} />
            </div>
          )}

          {/* Caméra */}
          <div className="live-cam-toggle">
            <button className={`seg-btn ${cameraMode === 'follow' ? 'active' : ''}`} onClick={() => setCameraMode('follow')} title="Caméra poursuite classique">🎥 Poursuite</button>
            <button className={`seg-btn ${cameraMode === 'close' ? 'active' : ''}`} onClick={() => setCameraMode('close')} title="Caméra rapprochée sur l’athlète sélectionné">🔍 Rapprochée</button>
            <button className={`seg-btn ${cameraMode === 'overview' ? 'active' : ''}`} onClick={() => setCameraMode('overview')} title="Vue d’ensemble du parcours">🗺️ Vue globale</button>
          </div>

          {/* Curseur d'effort */}
          <div className="live-effort">
            {isMine ? (
              <>
                <div className="live-effort-head">
                  <strong>🎚️ Effort de {focusRow.meta.name}</strong>
                  <span className={`effort-mode ${isManual ? 'manual' : 'auto'}`}>{isManual ? 'Manuel' : 'Automatique'}</span>
                </div>
                {isPackRace ? (
                  <>
                    <div className="effort-slider-row">
                      <span className="effort-slider-label">Min</span>
                      <span className="muted tiny">Économe</span>
                      <input
                        type="range"
                        min={30}
                        max={100}
                        step={1}
                        value={sliderMinVal}
                        onChange={(e) => changeRangeMin(Number(e.target.value))}
                        className="effort-slider effort-slider-min"
                        aria-label="Effort minimum"
                      />
                      <strong className="effort-val">{sliderMinVal}%</strong>
                    </div>
                    <div className="effort-slider-row">
                      <span className="effort-slider-label">Max</span>
                      <span className="muted tiny">À fond</span>
                      <input
                        type="range"
                        min={30}
                        max={100}
                        step={1}
                        value={sliderMaxVal}
                        onChange={(e) => changeRangeMax(Number(e.target.value))}
                        className="effort-slider effort-slider-max"
                        aria-label="Effort maximum"
                      />
                      <strong className="effort-val">{sliderMaxVal}%</strong>
                    </div>
                    <div className="live-effort-foot">
                      <span className="muted tiny">
                        Course de peloton : entre <strong>min</strong> et <strong>max</strong>, l’athlète se cale dans l’aspiration du skieur devant pour économiser son énergie et monte vers le <strong>max</strong> pour rester dans ses skis. Sans skieur devant, il tient l’effort minimum. Effort actuel : {Math.round((focusRow.effort ?? 0.7) * 100)} %.
                      </span>
                      <button className="btn btn-sm btn-secondary" onClick={autoEffort} disabled={!isManual} title="Laisser l’athlète gérer son effort">Auto</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="effort-slider-row">
                      <span className="muted tiny">Économe</span>
                      <input
                        type="range"
                        min={30}
                        max={100}
                        step={1}
                        value={sliderVal}
                        onChange={(e) => changeEffort(Number(e.target.value))}
                        className="effort-slider"
                        aria-label="Effort"
                      />
                      <span className="muted tiny">À fond</span>
                      <strong className="effort-val">{sliderVal}%</strong>
                    </div>
                    <div className="live-effort-foot">
                      <span className="muted tiny">Plus l’effort est élevé, plus l’athlète va vite… mais plus son énergie baisse vite. Rester dans les skis d’un skieur devant (aspiration) réduit la dépense d’énergie.</span>
                      <button className="btn btn-sm btn-secondary" onClick={autoEffort} disabled={!isManual} title="Laisser l’athlète gérer son effort">Auto</button>
                    </div>
                  </>
                )}
                {effortErr && <div className="live-effort-err">{effortErr}</div>}
              </>
            ) : (
              <div className="live-effort-spectator">
                <strong>🎚️ Curseur d’effort</strong>
                <span className="muted small">
                  {effectiveMyTeamId
                    ? 'Sélectionnez l’un de vos athlètes dans la liste pour régler son effort pendant la course.'
                    : 'Vous regardez la course en spectateur. Les managers règlent l’effort de leurs athlètes en direct.'}
                </span>
              </div>
            )}
          </div>

          {/* Fin de course */}
          {finished && (
            <div className="live-finished">
              <h3>🏁 Course terminée !</h3>
              <div className="live-podium">
                {podium.map((p: any, i: number) => (
                  <div key={p.teamId + '-' + i} className={`live-podium-row podium-${i + 1}`}>
                    <span className="live-podium-rank">{['🥇', '🥈', '🥉'][i]}</span>
                    <span className="live-podium-name">
                      <strong>{isRelay ? p.teamName : p.meta.name}</strong>
                      {!isRelay && <small>{p.meta.teamName}</small>}
                    </span>
                    <span className="mono">{fmtTime(p.finishTime)}</span>
                  </div>
                ))}
              </div>
              <button className="btn btn-primary" onClick={onSeeResult || onClose}>Fermer et voir le résultat complet</button>
            </div>
          )}
        </div>

        <aside className="live-panel">
          <div className="live-panel-head">
            <div className="seg live-tabs">
              <button className={`seg-btn ${viewTab === 'mine' ? 'active' : ''}`} onClick={() => setViewTab('mine')}>
                Mes athlètes{effectiveMyTeamId ? ` (${board.filter((r) => r.meta.teamId === effectiveMyTeamId).length})` : ''}
              </button>
              <button className={`seg-btn ${viewTab === 'all' ? 'active' : ''}`} onClick={() => setViewTab('all')}>
                Tous ({board.length})
              </button>
            </div>
            <div className="live-board-cols">
              <span>#</span><span></span><span>{isRelay ? 'Équipe' : 'Athlète'}</span><span>État</span><span>Énergie</span><span>F.</span>
            </div>
          </div>
          <div className="live-board">
            {visibleBoard.length === 0 && (
              <div className="empty">
                {viewTab === 'mine' ? 'Aucun athlète de votre équipe dans cette course.' : 'Aucun partant.'}
              </div>
            )}
            {visibleBoard.map((r: any) => {
              const mine = r.meta.teamId === effectiveMyTeamId;
              const selected = focusRow?.key === r.key || (isRelay && focusRow?.teamId === r.meta.teamId);
              const inR = !!(r.flags & 1);
              return (
                <button
                  key={r.teamId || r.key}
                  className={`live-row ${selected ? 'selected' : ''} ${mine ? 'mine' : ''}`}
                  onClick={() => selectRow(r)}
                >
                  <span className="live-rank">{r.rank || '–'}</span>
                  <span className="live-dot" style={{ background: colorForTeam(r.meta.teamId, effectiveMyTeamId) }} />
                  <span className="live-name">
                    <strong>{isRelay ? r.meta.teamName : r.meta.name}</strong>
                    <small>{isRelay ? `${shortName(r.meta.name)} · relais ${r.meta.leg + 1}/4` : r.meta.teamName}</small>
                  </span>
                  <span className="live-state">
                    {inR ? (
                      <span className="shoot-badge">🎯 {r.rangeLeft.toFixed(1)}s</span>
                    ) : r.flags & 2 ? (
                      <span className="done-badge">{fmtTime(r.finishTime)}</span>
                    ) : !r.started ? (
                      <span className="muted tiny">—</span>
                    ) : (
                      <span className="live-speed">
                        {Math.round(r.speed * 3.6)} km/h{r.draft > 0.05 ? <span className="draft-mini" title="Aspiration active : dans les skis d’un skieur devant"> 💨</span> : null}
                      </span>
                    )}
                  </span>
                  <span className="live-energy"><Bar value={r.energy} color={energyColor(r.energy)} height={5} /></span>
                  <span className="live-miss">{r.misses > 0 ? `${r.misses}` : '·'}</span>
                </button>
              );
            })}
          </div>

          <div className="live-feed">
            <div className="live-feed-title">📣 Fil de la course</div>
            <div className="live-feed-list">
              {feed.length === 0 && <div className="muted small live-feed-empty">Les tirs et arrivées apparaîtront ici en temps réel.</div>}
              {feed.map((e: any) => (
                <div key={e.id} className={`feed-item feed-${e.type}`}>
                  <span className="feed-time mono">{fmtTime(e.t)}</span>
                  {e.type === 'shoot' && (
                    <span className="feed-text">
                      <strong>{shortName(e.name)}</strong> — {e.stage === 'prone' ? 'couché' : 'debout'}{' '}
                      <span className="shot-dots">
                        {e.hits?.map((h: number, i: number) => <i key={i} className={h ? 'hit' : 'miss'} />)}
                      </span>{' '}
                      {e.misses > 0 ? <span className="neg">{e.misses} faute{e.misses > 1 ? 's' : ''} (+{Math.round(e.misses * e.pen)} s)</span> : <span className="ok-text">5/5</span>}
                    </span>
                  )}
                  {e.type === 'finish' && (
                    <span className="feed-text">🏁 <strong>{shortName(e.name)}</strong> termine en {fmtTime(e.time)}</span>
                  )}
                  {e.type === 'handoff' && (
                    <span className="feed-text">🤝 <strong>{shortName(e.name)}</strong> passe le relais</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
