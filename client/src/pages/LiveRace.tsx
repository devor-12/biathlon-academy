import { checkpointStandings } from '../checkpointStandings.js';
import { pickRaceAthlete, orderChronoBoard, moveRaceAthlete } from '../raceSelection.js';
import { normalizeShotPlan, shootProgress, visibleShootingTotal, shootingTimeline, retimeShootingSession } from '../shootingPresentation.js';
import { advancePenaltyAnimation, syncPenaltyAnimation, advanceRaceAccess } from '../penaltyAnimation.js';
import { createArticulatedSkier, animateArticulatedSkier, skierCycleRate } from '../skierAnimation.js';
import { sceneryPositionIsClear } from '../sceneryClearance.js';
import { raceProgress } from '../raceProgress.js';
import { fitRaceCamera, fixedRaceCamera } from '../raceCamera.js';
import { createRacePresentationClock } from '../racePresentationClock.js';
import { turnLaneOffset } from '../../../shared/trackLane.js';
import { placePenaltyLoop } from '../../../shared/penaltyLoop.js';
import { closeCourse, loopControlPoints, timingPoints } from '../../../shared/course.js';
import { courseHeadings } from '../../../shared/courseHeading.js';
import { describeWind, relativeWind, draftingWindFactor } from '../../../shared/wind.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { api, getToken } from '../api';
import { getSocket } from '../socket';
import { Bar, Loading } from '../ui';
import AthleteDetail from '../AthleteDetail';
import { fmtGap, fmtTime, RACE_ICONS, RACE_NAMES, segmentAt } from '../util';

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

const LIVE_SPEEDS = [1, 2, 4, 8, 16];
// En direct, ×1 correspond à 2,5× le temps réel (pas de course de 0,5 s toutes
// les 200 ms) : 1 s de simulation de tir = 400 ms réelles à ×1.
const LIVE_RATE = 2.5;
const SHOOT_HOLD_MS = 900;
const RANGE_APPROACH_MS = 650;

function clampNumber(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// Les cibles et la scène utilisent les mêmes horaires de simulation.
function buildShootSessionFromEvent(ev: any, meta: any, now: number, speed: number, snapT: number) {
  return { ...buildShootSessionFromSnapshot(ev.k, meta, { ...ev, startT: ev.t, prone: ev.stage === 'prone' }, snapT, now, speed), synthetic: false };
}

function buildShootSessionFromSnapshot(key: string, meta: any, info: any, snapT: number, now: number, speed: number) {
  const { hits, shotsAt, shootDur, targets, misses } = normalizeShotPlan(info.hits, info.shotsAt, Number(info.shootDur ?? info.dur ?? 24), info.targets);
  const timeline = shootingTimeline({ ...info, shotsAt, shootDur, startT: Number(info.startT ?? snapT) }, snapT, now, speed, LIVE_RATE);
  const name = meta?.name || '';
  return {
    id: `${key}:${info.stage || ''}:${info.startT ?? ''}`,
    key,
    name,
    short: shortName(name),
    teamId: meta?.teamId || '',
    sparesAllowed: info.sparesAllowed,
    missesBefore: info.missesBefore, timePenaltyBefore: info.timePenaltyBefore,
    reloadWindows: timeline.reloadWindows,
    stage: info.stage || (info.prone ? 'prone' : 'standing'),
    prone: !!info.prone,
    hits,
    misses, targets,
    shotsAt,
    shootDur,
    totalDur: Number(info.dur) || shootDur,
    startT: Number(info.startT) || 0,
    ...timeline,
    expiresAt: timeline.completedAt + SHOOT_HOLD_MS,
    synthetic: true,
  };
}

function ShootTargets({ session, now, large = false }: { session: any; now: number; large?: boolean }) {
  const progress = shootProgress(session, now);
  return (
    <span className={`shoot-targets ${large ? 'large' : ''}`} aria-label={`Cibles : ${progress.firedCount} tir(s) effectué(s)`}>
      {progress.targetStates.map((cls, i) => {
        const label = cls === 'pending' ? 'en attente' : cls === 'hit' ? 'touchée' : 'manquée';
        return (
          <span key={i} className={`shoot-target ${cls}`} title={`Cible ${i + 1} : ${label}`}>
            <i />
          </span>
        );
      })}
    </span>
  );
}

function SpareRounds({ progress }: { progress: ReturnType<typeof shootProgress> }) {
  if (!progress.spareStates.length) return null;
  const labels = { available: 'disponible', loading: 'en cours de chargement', loaded: 'chargée', fired: 'tirée' };
  return <span className="shoot-spares" role="group" aria-label="Trois balles de pioche">
    <span>Pioches</span>
    {progress.spareStates.map((state, i) => <span key={i} className={`shoot-spare spare-${state}`} role="img"
      aria-label={`Pioche ${i + 1} : ${labels[state]}`} title={`Pioche ${i + 1} : ${labels[state]}`}>
      <svg viewBox="0 0 16 30" aria-hidden="true"><path d="M4 27V10L8 2L12 10V27ZM3 27H13V29H3Z" />
        <path className="shoot-spare-mark" d="M3 9L13 23M13 9L3 23" /></svg>
    </span>)}
  </span>;
}

function ShootingSim({ session, presentationClock }: { session: any; presentationClock: any }) {
  const [, forceTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceTick((x) => (x + 1) % 100000), 50);
    return () => clearInterval(id);
  }, [session?.id]);
  if (!session) return null;
  const now = presentationClock.now();
  const prog = shootProgress(session, now);
  return (
    <div className="shoot-sim">
      <ShootTargets session={session} now={now} large />
      <div className="shoot-sim-meta">
        <strong className="mono">{prog.hitsCount}/5</strong>
        <SpareRounds progress={prog} />
        {prog.done ? (
          prog.missesCount > 0
            ? <span className="neg">{prog.missesCount} faute{prog.missesCount > 1 ? 's' : ''}</span>
            : <span className="ok-text">5/5</span>
        ) : (
          <span className="muted tiny">{prog.reloading ? 'Recharge de la pioche…' : 'Tir en cours'}</span>
        )}
      </div>
    </div>
  );
}

function ShootingPanel({ rows, snapshot, sessions, focusKey, myTeamId, onSelect, presentationClock, mobileOpen, onMobileClose }: any) {
  const [expanded, setExpanded] = useState(() => window.innerWidth > 900);
  const [, forceTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => forceTick((x) => (x + 1) % 100000), 70);
    return () => clearInterval(id);
  }, []);
  const now = presentationClock.now();
  const infos = snapshot?.shooting || {};
  const itemsByKey = new Map<string, any>();
  for (const row of rows || []) {
    const info = infos[row.key];
    let session = sessions[row.key];
    if (info && (!session || session.stage !== info.stage || Math.abs((session.startT ?? -999) - (info.startT ?? 0)) > 0.2)) {
      // Repli si une session n'a pas encore été créée (très bref au chargement).
      session = buildShootSessionFromSnapshot(row.key, row.meta, info, snapshot?.t || 0, now, snapshot?.speed || 1);
    }
    if (!session) continue;
    itemsByKey.set(row.key, { ...session, meta: row.meta, teamId: row.meta?.teamId || session.teamId });
  }
  for (const session of Object.values(sessions || {}) as any[]) {
    if (itemsByKey.has(session.key)) continue;
    if (now < session.expiresAt) itemsByKey.set(session.key, session);
  }
  const items = [...itemsByKey.values()].sort((a, b) => {
    const af = a.key === focusKey ? 0 : 1;
    const bf = b.key === focusKey ? 0 : 1;
    return af - bf || (b.startedAt || 0) - (a.startedAt || 0);
  });
  const shown = items.slice(0, 6);
  const more = items.length - shown.length;
  return (
    <div className="live-shoot-panel" aria-label="Simulation des tirs">
      <button type="button" className="live-shoot-panel-head" aria-expanded={mobileOpen || expanded} onClick={() => mobileOpen ? onMobileClose?.() : setExpanded((value) => !value)}>
        <strong>🎯 Tirs en direct</strong>
        <span className="live-shoot-panel-count">{items.length ? `${items.length} tireur${items.length > 1 ? 's' : ''}` : 'pas de tir vide'} {mobileOpen || expanded ? '▾' : '▸'}</span>
      </button>
      {(mobileOpen || expanded) && (shown.length === 0 ? (
        <div className="live-shoot-panel-empty">Aucun athlète au pas de tir pour le moment.</div>
      ) : (
        <div className="live-shoot-panel-list">
          {shown.map((item) => {
            const prog = shootProgress(item, now);
            const mine = !!myTeamId && item.teamId === myTeamId;
            return (
              <button
                type="button"
                key={item.key}
                className={`shoot-panel-row ${item.key === focusKey ? 'selected' : ''} ${mine ? 'mine' : ''}`}
                onClick={() => onSelect?.(item.key)}
                title={item.name ? `Suivre ${item.name}` : undefined}
              >
                <span className="shoot-panel-id">
                  <span className="live-dot" style={{ background: colorForTeam(item.teamId, myTeamId) }} />
                  <strong>{item.short || shortName(item.name || '')}</strong>
                  <em className={item.prone ? 'prone' : 'standing'}>{item.prone ? 'Couché' : 'Debout'}</em>
                </span>
                <span className="shoot-panel-targets">
                  <ShootTargets session={item} now={now} />
                  <span className="shoot-panel-prog mono">{prog.hitsCount}/5</span>
                </span>
                <SpareRounds progress={prog} />
              </button>
            );
          })}
          {more > 0 && <div className="live-shoot-panel-more">+{more} autre{more > 1 ? 's' : ''} tireur{more > 1 ? 's' : ''}</div>}
        </div>
      ))}
    </div>
  );
}

function CheckpointPanel({ course, checkpoints, entrants, selectedKey, onSelect, mobileOpen, onClose }: any) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState('latest');
  const groups = useMemo(() => checkpointStandings(course, checkpoints, entrants), [course, checkpoints, entrants]);
  const latest = [...groups].reverse().find((group) => group.rows.length) || groups[0];
  const group = selected === 'latest' ? latest : groups.find((g) => String(g.id) === selected) || latest;
  const label = (g: any) => `${course.type === 'relay' ? `Relais ${g.leg + 1} · ` : ''}Tour ${g.lap} · Inter ${g.point}/5 · ${(g.dist / 1000).toFixed(2)} km`;
  return <section className="live-checkpoints" aria-label="Classements aux intermédiaires">
    <button className="live-checkpoints-head" type="button" aria-expanded={mobileOpen || expanded}
      onClick={() => mobileOpen ? onClose() : setExpanded((value) => !value)}>
      <strong>⏱ Classements aux intermédiaires</strong><span>{mobileOpen || expanded ? '▾' : '▸'}</span>
    </button>
    {(mobileOpen || expanded) && <>
      <select aria-label="Choisir un intermédiaire" value={selected} onChange={(e) => setSelected(e.target.value)}>
        <option value="latest">Dernier pointage disponible</option>
        {groups.map((g) => <option key={g.id} value={g.id}>{label(g)}</option>)}
      </select>
      {group && <div className="live-checkpoints-caption">{label(group)} · {group.rows.length} passage{group.rows.length > 1 ? 's' : ''}</div>}
      <div className="live-checkpoints-list">
        {!group?.rows.length && <p className="muted small">Aucun passage enregistré à cet intermédiaire.</p>}
        {!!group?.rows.length && <table>
          <thead><tr><th>#</th><th>{course.type === 'relay' ? 'Équipe / athlète' : 'Athlète'}</th><th>Temps</th><th>Écart</th></tr></thead>
          <tbody>{group.rows.map((row: any) => <tr key={row.key} className={row.key === selectedKey ? 'selected' : ''}>
            <td>{row.rank}</td><td><button type="button" onClick={() => onSelect(row.key)}>
              {course.type === 'relay' && <strong>{row.meta.teamName}<br /></strong>}{row.meta.name}
            </button></td><td className="mono">{fmtTime(row.elapsed)}</td><td className="mono">{row.gap > 0 ? fmtGap(row.gap) : '—'}</td>
          </tr>)}</tbody>
        </table>}
      </div>
    </>}
  </section>;
}

type LabelStyle = { bg?: string; fg?: string; border?: string; fontSize?: number };

function makeLabel(text: string, isMine: boolean, style: LabelStyle = {}): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(7.6, 1.9, 1);
  sp.renderOrder = 20;
  const draw = (txt: string, mine: boolean) => {
    ctx.clearRect(0, 0, 384, 96);
    const fontSize = style.fontSize || 44;
    ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = Math.min(360, ctx.measureText(txt).width + 36);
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
    ctx.fillStyle = mine ? 'rgba(250,204,21,0.95)' : (style.bg || 'rgba(8,17,31,0.82)');
    ctx.fill();
    if (style.border) {
      ctx.strokeStyle = style.border;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.fillStyle = mine ? '#1c1917' : (style.fg || '#e2e8f0');
    ctx.fillText(txt, 192, 50, 350);
    tex.needsUpdate = true;
  };
  (sp as any).setLabel = draw;
  draw(text, isMine);
  return sp;
}

// ---------------------------------------------------------------------------
// Scène 3D : ruban de piste avec relief, sapins, montagnes, portiques et skieurs
// ---------------------------------------------------------------------------
function RaceScene({ course, entrants, myTeamId, snapshotRef, viewRef, handoffRef, shootSessionsRef, presentationClock, playbackSpeedRef, graphicsLevelRef, onSelect, onCycle }: any) {
  const mountRef = useRef<HTMLDivElement>(null);
  const windIndicatorRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onCycleRef = useRef(onCycle);
  onCycleRef.current = onCycle;

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !course) return;
    const windIndicator = windIndicatorRef.current;
    const windBearing = windIndicator?.querySelector<SVGElement>('.live-relative-wind-bearing');
    const windSpeed = windIndicator?.querySelector<HTMLElement>('.live-relative-wind-speed');
    let windRotation = 0;
    let lastWindDescription = '';

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1e36');
    scene.fog = new THREE.Fog('#0b1e36', 170, 620);

    const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 3000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 500);
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight('#dbeafe', '#0f172a', 1.2));
    const sun = new THREE.DirectionalLight('#ffffff', 1.8);
    sun.position.set(90, 170, 110);
    scene.add(sun);
    const rim = new THREE.DirectionalLight('#7dd3fc', 0.65);
    rim.position.set(-110, 60, -90);
    scene.add(rim);

    const displayCourse = closeCourse(course);
    const segs: any[] = displayCourse.segments;
    const total: number = course.total;
    const lapLen: number = displayCourse.lapLen;
    const lapCount: number = course.lapCount || Math.max(1, Math.round(total / lapLen));
    const lapSegs = segs.filter((s) => (s.lap ?? 0) === 0).slice().sort((a, b) => a.start - b.start);

    // -----------------------------------------------------------------
    // Tracé du site relevé sur son plan de compétition, dimensionné en mètres de course.
    // La piste représente 90 % de la distance logique, contre environ 15 % auparavant.
    const loopPts = loopControlPoints(course).map(([x, z]: number[]) => new THREE.Vector3(x, 0, z));
    const loopCurve = new THREE.CatmullRomCurve3(loopPts, true, 'centripetal');
    loopCurve.arcLengthDivisions = 2400;
    const scale = lapLen * 0.9 / loopCurve.getLength();
    for (const p of loopPts) p.multiplyScalar(scale);
    loopCurve.updateArcLengths();
    const RX = Math.max(...loopPts.map((p) => Math.abs(p.x)));
    const RZ = Math.max(...loopPts.map((p) => Math.abs(p.z)));
    const extent = Math.max(RX, RZ);
    scene.fog = new THREE.Fog('#0b1e36', extent * 1.8, extent * 5);
    camera.far = Math.max(3000, extent * 25);
    camera.updateProjectionMatrix();
    container.dataset.trackLength = String(loopCurve.getLength());

    const elevLocal = (dist: number) => {
      let local = ((dist % lapLen) + lapLen) % lapLen;
      // L'extrémité du ruban doit utiliser l'altitude d'arrivée, sans repli artificiel.
      if (dist > 0 && Math.abs(local) < 1e-7) local = lapLen;
      let lo = 0;
      let hi = lapSegs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (local < lapSegs[mid].start + lapSegs[mid].len) hi = mid;
        else lo = mid + 1;
      }
      const segment = lapSegs[lo];
      const rel = Math.max(0, Math.min(segment.len, local - segment.start));
      return (segment.elev + rel * segment.grad / 100) * ELEV_SCALE;
    };
    const elevAt = (dist: number) => elevLocal(dist);

    // L'origine des plans est le pas de tir : aligner le stade du plan sur le tapis.
    const rangeSegment = lapSegs.find((s) => s.kind === 'range');
    const stadiumOffset = rangeSegment ? -(rangeSegment.start + rangeSegment.len / 2) / lapLen : 0;
    const pointAtU = (uRaw: number) => {
      const u = (((uRaw + stadiumOffset) % 1) + 1) % 1;
      return loopCurve.getPointAt(u);
    };
    const tangentAtU = (uRaw: number) => {
      const u = (((uRaw + stadiumOffset) % 1) + 1) % 1;
      const t = loopCurve.getTangentAt(u);
      t.y = 0;
      t.normalize();
      return t;
    };
    const normalOf = (t: THREE.Vector3) => new THREE.Vector3(t.z, 0, -t.x);

    // --- Rubans de piste et tapis de neige du circuit principal (une boucle visuelle, N tours logiques) ---
    const pushTri = (arr: number[], carr: number[], c: THREE.Color, a: number[], b: number[], d: number[]) => {
      for (const v of [a, b, d]) {
        arr.push(v[0], v[1], v[2]);
        carr.push(c.r, c.g, c.b);
      }
    };
    const pushQuad = (arr: number[], carr: number[], c: THREE.Color, a: number[], b: number[], d: number[], e: number[]) => {
      pushTri(arr, carr, c, a, b, d);
      pushTri(arr, carr, c, a, d, e);
    };

    // Un maillage fin suit la courbe dans les épingles au lieu de couper leur
    // intérieur avec de longues cordes droites. Les échantillons sont partagés
    // par tous les revêtements (neige, piste, bordures) pour un rendu fluide.
    const ribbonSamples: {
      p0: THREE.Vector3; p1: THREE.Vector3; n0: THREE.Vector3; n1: THREE.Vector3;
      d0: number; d1: number; kind: string;
    }[] = [];
    for (const s of lapSegs) {
      const steps = Math.max(2, Math.ceil(s.len || 1));
      for (let i = 0; i < steps; i++) {
        const d0 = (s.start || 0) + ((s.len || 0) * i) / steps;
        const d1 = (s.start || 0) + ((s.len || 0) * (i + 1)) / steps;
        const u0 = d0 / lapLen;
        const u1 = d1 / lapLen;
        ribbonSamples.push({
          p0: pointAtU(u0), p1: pointAtU(u1),
          n0: normalOf(tangentAtU(u0)), n1: normalOf(tangentAtU(u1)),
          d0, d1, kind: s.kind,
        });
      }
    }

    // Largeur du tapis de neige : elle comble l'espace entre les portions
    // parallèles de la boucle sans jamais dépasser la moitié de leur écart.
    let minLoopSeparation = Infinity;
    {
      const count = 360;
      const samples: THREE.Vector3[] = [];
      for (let i = 0; i < count; i++) samples.push(loopCurve.getPointAt(i / count));
      const minIndexGap = 24;
      for (let i = 0; i < count; i++) {
        for (let j = i + minIndexGap; j < count; j++) {
          if (count - (j - i) < minIndexGap) continue;
          const d = Math.hypot(samples[i].x - samples[j].x, samples[i].z - samples[j].z);
          if (d < minLoopSeparation) minLoopSeparation = d;
        }
      }
    }
    const snowHalfWidth = Number.isFinite(minLoopSeparation)
      ? Math.min(TRACK_HALF + 18, Math.max(TRACK_HALF + 2.1, minLoopSeparation * 0.505))
      : TRACK_HALF + 4;

    const snowBase = new THREE.Color('#f1f5f9');
    const trackColorCache = new Map<string, THREE.Color>();
    const trackColor = (kind: string) => {
      let c = trackColorCache.get(kind);
      if (!c) {
        c = snowBase.clone().lerp(new THREE.Color(KIND_COLORS[kind] || '#e2e8f0'), 0.28);
        trackColorCache.set(kind, c);
      }
      return c;
    };

    const addVertexMesh = (positions: number[], colors: number[], roughness: number) => {
      if (!positions.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      scene.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0.03, side: THREE.DoubleSide })));
    };

    type RibbonBand = { from: number; to: number; color: string | ((kind: string) => THREE.Color) };
    const addRibbonLayer = (bands: RibbonBand[], yOffset: number, wall?: { halfWidth: number; color: string; depth: number }) => {
      const topPos: number[] = [];
      const topCol: number[] = [];
      const wallPos: number[] = [];
      const wallCol: number[] = [];
      const colorCache = new Map<string, THREE.Color>();
      const cacheColor = (hex: string) => {
        let c = colorCache.get(hex);
        if (!c) {
          c = new THREE.Color(hex);
          colorCache.set(hex, c);
        }
        return c;
      };
      const colorOf = (spec: string | ((kind: string) => THREE.Color), kind: string) =>
        (typeof spec === 'function' ? spec(kind) : cacheColor(spec));
      const wallColor = wall ? cacheColor(wall.color) : null;
      for (const smp of ribbonSamples) {
        const y0 = elevLocal(smp.d0) + yOffset;
        const y1 = elevLocal(smp.d1) + yOffset;
        for (const band of bands) {
          const c = colorOf(band.color, smp.kind);
          const a0 = [smp.p0.x + smp.n0.x * band.from, y0, smp.p0.z + smp.n0.z * band.from];
          const b0 = [smp.p0.x + smp.n0.x * band.to, y0, smp.p0.z + smp.n0.z * band.to];
          const a1 = [smp.p1.x + smp.n1.x * band.from, y1, smp.p1.z + smp.n1.z * band.from];
          const b1 = [smp.p1.x + smp.n1.x * band.to, y1, smp.p1.z + smp.n1.z * band.to];
          pushQuad(topPos, topCol, c, a0, b0, b1, a1);
        }
        if (wall && wallColor) {
          for (const side of [1, -1]) {
            const a0 = [smp.p0.x + smp.n0.x * side * wall.halfWidth, y0, smp.p0.z + smp.n0.z * side * wall.halfWidth];
            const a1 = [smp.p1.x + smp.n1.x * side * wall.halfWidth, y1, smp.p1.z + smp.n1.z * side * wall.halfWidth];
            const b0 = [a0[0], y0 - wall.depth, a0[2]];
            const b1 = [a1[0], y1 - wall.depth, a1[2]];
            pushQuad(wallPos, wallCol, wallColor, a0, a1, b1, b0);
          }
        }
      }
      addVertexMesh(topPos, topCol, 0.86);
      addVertexMesh(wallPos, wallCol, 0.95);
    };

    // Piste enneigée, légèrement teintée selon le profil du segment.
    addRibbonLayer(
      [{ from: -TRACK_HALF, to: TRACK_HALF, color: trackColor }],
      0.08,
      { halfWidth: TRACK_HALF, color: '#1e3a8a', depth: 2.2 },
    );
    // Bordures nettes de la piste.
    addRibbonLayer(
      [
        { from: TRACK_HALF - 0.55, to: TRACK_HALF - 0.05, color: '#2563eb' },
        { from: -TRACK_HALF + 0.05, to: -TRACK_HALF + 0.55, color: '#2563eb' },
      ],
      0.14,
    );

    // --- Tapis de neige du parcours : il comble l'espace entre les pistes et
    // reste délimité par un liseré. Dans les virages serrés, le côté intérieur
    // est réduit pour ne pas se replier sur lui-même (le côté extérieur garde
    // toute sa largeur). ---
    const sampleCount = ribbonSamples.length;
    const sampleCenters = ribbonSamples.map((smp) => new THREE.Vector3(
      (smp.p0.x + smp.p1.x) / 2, 0, (smp.p0.z + smp.p1.z) / 2,
    ));
    // Chaque portion du tapis s'élargit selon l'écart local avec les autres
    // passages du circuit, sans jamais les recouvrir. Un lissage par le bas
    // adoucit les transitions sans dépasser la largeur sûre.
    const snowRefStep = Math.max(1, Math.round(sampleCount / Math.max(1, Math.round(lapLen / 5))));
    const snowRefs: { x: number; z: number; d: number }[] = [];
    for (let i = 0; i < sampleCount; i += snowRefStep) {
      snowRefs.push({
        x: sampleCenters[i].x, z: sampleCenters[i].z,
        d: Math.max(0, Math.min(lapLen, ribbonSamples[i].d0 || 0)),
      });
    }
    const rawSnowHalf = ribbonSamples.map((smp, i) => {
      const di = Math.max(0, Math.min(lapLen, smp.d0 || 0));
      let nearestSq = Infinity;
      for (const ref of snowRefs) {
        const gap = Math.abs(di - ref.d);
        if (Math.min(gap, lapLen - gap) < 50) continue;
        const dx = sampleCenters[i].x - ref.x;
        const dz = sampleCenters[i].z - ref.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < nearestSq) nearestSq = distSq;
      }
      const nearest = Math.sqrt(nearestSq);
      const safe = Number.isFinite(nearest)
        ? Math.min(TRACK_HALF + 18, Math.max(TRACK_HALF + 2.1, nearest * 0.505))
        : snowHalfWidth;
      return safe;
    });
    const smoothSnowHalf = (values: number[], radius: number) => values.map((value, i) => {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += values[(i + k + sampleCount) % sampleCount];
      return Math.min(value, sum / (radius * 2 + 1));
    });
    let sampleSnowHalf = rawSnowHalf;
    for (let pass = 0; pass < 2; pass++) sampleSnowHalf = smoothSnowHalf(sampleSnowHalf, 5);
    const snowCaps = ribbonSamples.map((_, i) => {
      const prev = sampleCenters[(i - 1 + sampleCount) % sampleCount];
      const cur = sampleCenters[i];
      const next = sampleCenters[(i + 1) % sampleCount];
      const ax = cur.x - prev.x;
      const az = cur.z - prev.z;
      const bx = next.x - cur.x;
      const bz = next.z - cur.z;
      const cross = ax * bz - az * bx;
      const area2 = Math.abs(cross);
      const ab = Math.hypot(ax, az);
      const bc = Math.hypot(bx, bz);
      const ac = Math.hypot(next.x - prev.x, next.z - prev.z);
      const radius = area2 > 1e-9 ? (ab * bc * ac) / (2 * area2) : Infinity;
      const target = sampleSnowHalf[i];
      const safe = Number.isFinite(radius) ? Math.min(target, radius * 0.82) : target;
      // Le centre de courbure se trouve du côté -n si le virage tourne vers
      // +n (cross > 0), et inversement.
      return { plus: cross < 0 ? safe : target, minus: cross > 0 ? safe : target };
    });
    const snowBounds = ribbonSamples.map((_, i) => {
      const prev = snowCaps[(i - 1 + sampleCount) % sampleCount];
      const cur = snowCaps[i];
      return { plus: Math.min(prev.plus, cur.plus), minus: Math.min(prev.minus, cur.minus) };
    });
    let snowMaxHalfWidth = TRACK_HALF + 2.1;
    for (const width of snowBounds) {
      snowMaxHalfWidth = Math.max(snowMaxHalfWidth, width.plus, width.minus);
    }
    const snowTopPos: number[] = [];
    const snowTopCol: number[] = [];
    const snowWallPos: number[] = [];
    const snowWallCol: number[] = [];
    const snowLinePos: number[] = [];
    const snowLineCol: number[] = [];
    const snowTopColor = new THREE.Color('#e8f1fb');
    const snowWallColor = new THREE.Color('#b8c9de');
    const snowLineColor = new THREE.Color('#2b5ea8');
    for (let i = 0; i < sampleCount; i++) {
      const smp = ribbonSamples[i];
      const w0 = snowBounds[i];
      const w1 = snowBounds[(i + 1) % sampleCount];
      const s0 = elevLocal(smp.d0);
      const s1 = elevLocal(smp.d1);
      const y0 = s0 - 0.18;
      const y1 = s1 - 0.18;
      const plus0 = [smp.p0.x + smp.n0.x * w0.plus, y0, smp.p0.z + smp.n0.z * w0.plus];
      const minus0 = [smp.p0.x - smp.n0.x * w0.minus, y0, smp.p0.z - smp.n0.z * w0.minus];
      const plus1 = [smp.p1.x + smp.n1.x * w1.plus, y1, smp.p1.z + smp.n1.z * w1.plus];
      const minus1 = [smp.p1.x - smp.n1.x * w1.minus, y1, smp.p1.z - smp.n1.z * w1.minus];
      pushQuad(snowTopPos, snowTopCol, snowTopColor, plus0, minus0, minus1, plus1);
      for (const [edge0, edge1] of [[plus0, plus1], [minus0, minus1]] as number[][][]) {
        const b0 = [edge0[0], edge0[1] - 2.2, edge0[2]];
        const b1 = [edge1[0], edge1[1] - 2.2, edge1[2]];
        pushQuad(snowWallPos, snowWallCol, snowWallColor, edge0, edge1, b1, b0);
      }
      const ly0 = s0 - 0.12;
      const ly1 = s1 - 0.12;
      for (const side of [1, -1]) {
        const ww0 = side > 0 ? w0.plus : w0.minus;
        const ww1 = side > 0 ? w1.plus : w1.minus;
        const in0 = Math.max(0, ww0 - 0.4);
        const out0 = ww0 + 0.06;
        const in1 = Math.max(0, ww1 - 0.4);
        const out1 = ww1 + 0.06;
        const a0 = [smp.p0.x + smp.n0.x * side * in0, ly0, smp.p0.z + smp.n0.z * side * in0];
        const b0 = [smp.p0.x + smp.n0.x * side * out0, ly0, smp.p0.z + smp.n0.z * side * out0];
        const a1 = [smp.p1.x + smp.n1.x * side * in1, ly1, smp.p1.z + smp.n1.z * side * in1];
        const b1 = [smp.p1.x + smp.n1.x * side * out1, ly1, smp.p1.z + smp.n1.z * side * out1];
        pushQuad(snowLinePos, snowLineCol, snowLineColor, a0, b0, b1, a1);
      }
    }
    addVertexMesh(snowTopPos, snowTopCol, 0.88);
    addVertexMesh(snowWallPos, snowWallCol, 0.95);
    addVertexMesh(snowLinePos, snowLineCol, 0.85);

    // --- Pas de tir : un poste distinct par tir de la course (2, 4 ou 8 en relais) ---
    const isRelay = course.type === 'relay';
    const rangeSegs = segs
      .filter((s) => s.kind === 'range')
      .slice()
      .sort((a, b) => (a.lap ?? 0) - (b.lap ?? 0));
    container.dataset.rangeStations = String(rangeSegs.length);
    container.dataset.rangeStages = rangeSegs.map((r) => r.shoot || '').join(',');
    container.dataset.relayExchange = isRelay ? '1' : '0';
    const rangePrimary = rangeSegs[0] || lapSegs.find((s) => s.kind === 'range');
    let penaltyCurve: THREE.CatmullRomCurve3 | null = null;
    let penaltyY = 0;
    let penaltyCenter: THREE.Vector3 | null = null;
    let penaltyMat: THREE.MeshStandardMaterial | null = null;
    const penaltyLen = course.penalty?.mode === 'loop' ? (course.penalty.loop || 150) : 0;
    container.dataset.penaltyLoop = penaltyLen > 0 ? '1' : '0';
    const addRangePath = (curve: THREE.CatmullRomCurve3) => {
      const positions: number[] = [];
      for (let i = 0; i < 48; i++) {
        const edges = [i / 48, (i + 1) / 48].map((u) => {
          const p = curve.getPointAt(u);
          const n = normalOf(curve.getTangentAt(u));
          return [-1, 1].map((side) => [p.x + n.x * side * 2.8, p.y, p.z + n.z * side * 2.8]);
        });
        for (const p of [edges[0][0], edges[0][1], edges[1][1], edges[0][0], edges[1][1], edges[1][0]]) positions.push(...p);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#fce7d6', roughness: 0.9, side: THREE.DoubleSide })));
    };
    const rangeStations: any[] = [];
    const rangeStationMats: { index: number; padMat: THREE.MeshStandardMaterial; flagMat: THREE.MeshStandardMaterial; targetMats: THREE.MeshStandardMaterial[]; baseColor: THREE.Color }[] = [];
    if (rangePrimary) {
      const rangeU0 = rangePrimary.start / lapLen;
      const rangeU1 = (rangePrimary.start + rangePrimary.len) / lapLen;
      const midU = (rangeU0 + rangeU1) / 2;
      const pm = pointAtU(midU);
      const tm = tangentAtU(midU);
      const nm = normalOf(tm);
      if (nm.dot(new THREE.Vector3(-pm.x, 0, -pm.z)) < 0) nm.multiplyScalar(-1);
      const count = Math.max(1, rangeSegs.length);
      const perRow = Math.min(4, count);
      const colSpacing = 6.3;
      const rowSpacing = 6.6;
      const baseY = elevLocal(rangePrimary.start) + 0.16;
      rangeSegs.forEach((rg, idx) => {
        const row = Math.floor(idx / perRow);
        const col = idx % perRow;
        const rowCols = Math.min(perRow, count - row * perRow);
        const offsetAlong = (col - (rowCols - 1) / 2) * colSpacing;
        const inwardOff = 9.0 + row * rowSpacing;
        const cx = pm.x + tm.x * offsetAlong + nm.x * inwardOff;
        const cz = pm.z + tm.z * offsetAlong + nm.z * inwardOff;
        const prone = rg.shoot === 'prone';
        const baseColor = new THREE.Color(prone ? '#38bdf8' : '#f472b6');
        const padMat = new THREE.MeshStandardMaterial({
          color: baseColor.clone(), transparent: true, opacity: 0.78, roughness: 0.55,
          emissive: baseColor.clone(), emissiveIntensity: 0.16,
        });
        const pad = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.14, 5.2), padMat);
        pad.position.set(cx, baseY, cz);
        pad.rotation.y = Math.atan2(tm.x, tm.z);
        scene.add(pad);

        const targetGeo = new THREE.BoxGeometry(0.55, 0.45, 0.16);
        const targetMats: THREE.MeshStandardMaterial[] = [];
        const targetMeshes: THREE.Mesh[] = [];
        for (let k = 0; k < 5; k++) {
          const targetMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: baseColor.clone(), emissiveIntensity: 0.3 });
          const tOff = (k - 2) * 1.15;
          const target = new THREE.Mesh(targetGeo, targetMat);
          target.position.set(
            cx + tm.x * tOff + nm.x * 2.05,
            baseY + 0.46,
            cz + tm.z * tOff + nm.z * 2.05,
          );
          target.rotation.y = Math.atan2(tm.x, tm.z);
          target.userData.flashUntil = 0;
          target.userData.flashHit = false;
          scene.add(target);
          targetMats.push(targetMat);
          targetMeshes.push(target);
        }

        const flagMat = new THREE.MeshStandardMaterial({ color: baseColor.clone(), side: THREE.DoubleSide, emissive: baseColor.clone(), emissiveIntensity: 0.35 });
        const fx = cx - tm.x * 2.95 + nm.x * 2.5;
        const fz = cz - tm.z * 2.95 + nm.z * 2.5;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6), new THREE.MeshStandardMaterial({ color: '#e2e8f0' }));
        post.position.set(fx, baseY + 1.7, fz);
        scene.add(post);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.85), flagMat);
        flag.position.set(fx + tm.x * 0.7, baseY + 3.0, fz + tm.z * 0.7);
        flag.rotation.y = Math.atan2(nm.x, nm.z);
        flag.userData.pole = [fx, fz];
        scene.add(flag);

        const legNo = Math.floor(idx / 2) + 1;
        const labelText = isRelay
          ? `Tir ${idx + 1} · R${legNo} ${prone ? 'Couché' : 'Debout'}`
          : `Tir ${idx + 1} · ${prone ? 'Couché' : 'Debout'}`;
        const label = makeLabel(labelText, false, {
          fontSize: 34,
          bg: 'rgba(8,17,31,0.90)',
          fg: '#e0f2fe',
          border: prone ? '#38bdf8' : '#f472b6',
        });
        label.scale.set(6.8, 1.7, 1);
        label.position.set(cx, baseY + 3.85 + row * 0.45, cz);
        scene.add(label);
        const entry = pointAtU(rangeU0).clone();
        entry.y = elevLocal(rangePrimary.start) + 0.08;
        const exit = pointAtU(rangeU1).clone();
        exit.y = elevLocal(rangePrimary.start + rangePrimary.len) + 0.08;
        const mat = new THREE.Vector3(cx - nm.x * 0.2, baseY - 0.08, cz - nm.z * 0.2);
        const approach = new THREE.CatmullRomCurve3([
          entry, entry.clone().addScaledVector(tangentAtU(rangeU0), 8), mat.clone().addScaledVector(tm, -5), mat,
        ], false, 'centripetal');
        const departure = new THREE.CatmullRomCurve3([
          mat, mat.clone().addScaledVector(tm, 5), exit.clone().addScaledVector(tangentAtU(rangeU1), -8), exit,
        ], false, 'centripetal');
        addRangePath(approach);
        addRangePath(departure);
        rangeStations.push({
          index: idx, pad, padMat, flagMat, targetMats, targetMeshes, baseColor,
          prone, cx, cz, baseY, tm: tm.clone(), nm: nm.clone(), label, flag, approach, departure,
        });
        rangeStationMats.push({ index: idx, padMat, flagMat, targetMats, baseColor });
      });

      // --- Boucle de pénalité (150 m) accolée au pas de tir, sauf en individuel ---
      if (penaltyLen > 0) {
        // Rechercher un espace libre des deux côtés du stade. Les accès restent
        // raccordés au portique de sortie ; leur longueur s'adapte aux autres pistes.
        const pExit = pointAtU(rangeU1);
        const tExit = tangentAtU(rangeU1);
        const trackSampleCount = Math.ceil(lapLen);
        const trackSamples = Array.from({ length: trackSampleCount + 1 }, (_, i) => {
          const p = pointAtU(i / trackSampleCount);
          return [p.x, p.z];
        });
        const obstacles = rangeStations.flatMap((station) => [
          { point: [station.cx, station.cz], radius: 5 },
          ...[station.approach, station.departure].flatMap((path) => Array.from({ length: 20 }, (_, i) => {
            const p = path.getPointAt(i / 19);
            return { point: [p.x, p.z], radius: 2.8 };
          })),
        ]);
        const placement = placePenaltyLoop({ exit: [pExit.x, pExit.z], tangent: [tExit.x, tExit.z], track: trackSamples, obstacles });
        const centre = new THREE.Vector3(placement.center[0], 0, placement.center[1]);
        penaltyCenter = centre.clone();
        penaltyY = elevLocal(rangePrimary.start + rangePrimary.len) + 0.08;
        const pPts = placement.points.map(([x, z]: number[]) => new THREE.Vector3(x, 0, z));
        penaltyCurve = new THREE.CatmullRomCurve3(pPts, true, 'centripetal');
        penaltyCurve.arcLengthDivisions = 600;
        const buildPenaltyRibbon = (halfWidth: number, yOff: number, colorHex: string, opacity = 1, emissive = 0.55) => {
          const pos: number[] = [];
          const col: number[] = [];
          const c = new THREE.Color(colorHex);
          const steps = 56;
          for (let i = 0; i < steps; i++) {
            const u0 = i / steps;
            const u1 = (i + 1) / steps;
            const q0 = penaltyCurve!.getPointAt(u0);
            const q1 = penaltyCurve!.getPointAt(u1);
            const t0 = penaltyCurve!.getTangentAt(u0);
            const t1 = penaltyCurve!.getTangentAt(u1);
            const n0 = new THREE.Vector3(t0.z, 0, -t0.x).normalize();
            const n1 = new THREE.Vector3(t1.z, 0, -t1.x).normalize();
            const a0 = [q0.x + n0.x * halfWidth, penaltyY + yOff, q0.z + n0.z * halfWidth];
            const b0 = [q0.x - n0.x * halfWidth, penaltyY + yOff, q0.z - n0.z * halfWidth];
            const a1 = [q1.x + n1.x * halfWidth, penaltyY + yOff, q1.z + n1.z * halfWidth];
            const b1 = [q1.x - n1.x * halfWidth, penaltyY + yOff, q1.z - n1.z * halfWidth];
            pushQuad(pos, col, c, a0, b0, b1, a1);
          }
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
          geo.computeVertexNormals();
          const mat = new THREE.MeshStandardMaterial({
            vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide,
            transparent: opacity < 1, opacity, emissive: new THREE.Color(colorHex), emissiveIntensity: emissive,
          });
          const mesh = new THREE.Mesh(geo, mat);
          scene.add(mesh);
          return { mesh, mat };
        };
        // Liseré sombre + ruban orange vif + ligne centrale claire pour une boucle bien lisible
        buildPenaltyRibbon(3.35, -0.02, '#431407', 1, 0.05);
        const mainRibbon = buildPenaltyRibbon(2.75, 0, '#fb923c', 1, 0.7);
        penaltyMat = mainRibbon.mat;
        buildPenaltyRibbon(0.28, 0.02, '#fff7ed', 0.9, 0.25);
        // Balises lumineuses autour de la boucle
        const postGeo = new THREE.CylinderGeometry(0.12, 0.14, 3.2, 6);
        const flagGeo = new THREE.PlaneGeometry(1.5, 0.85);
        const postMat = new THREE.MeshStandardMaterial({ color: '#fed7aa', emissive: '#fb923c', emissiveIntensity: 0.55 });
        const flagMat = new THREE.MeshStandardMaterial({ color: '#fb923c', side: THREE.DoubleSide, emissive: '#fb923c', emissiveIntensity: 0.6 });
        for (let i = 0; i < 10; i++) {
          const u = i / 10;
          const q = penaltyCurve.getPointAt(u);
          const out = new THREE.Vector3(q.x - centre.x, 0, q.z - centre.z).normalize();
          const px = q.x + out.x * (3.7 + (i % 2) * 0.35);
          const pz = q.z + out.z * (3.7 + (i % 2) * 0.35);
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(px, penaltyY + 1.6, pz);
          scene.add(post);
          const flag = new THREE.Mesh(flagGeo, flagMat);
          flag.position.set(px, penaltyY + 2.95, pz);
          flag.rotation.y = u * Math.PI * 2;
          scene.add(flag);
        }
        const penaltyLabel = makeLabel(`🟠 BOUCLE DE PÉNALITÉ · ${penaltyLen} m`, false, {
          fontSize: 34, bg: 'rgba(124,45,18,0.96)', fg: '#ffedd5', border: '#fb923c',
        });
        penaltyLabel.scale.set(12.5, 3.1, 1);
        penaltyLabel.position.set(centre.x, penaltyY + 8.2, centre.z);
        scene.add(penaltyLabel);
      }
    }

    // Cadrer les tapis eux-mêmes : les longs accès réduisaient les postes à
    // quelques pixels en portrait. La boucle garde sa propre emprise complète.
    const rangeBounds = new THREE.Box3();
    for (const station of rangeStations) {
      rangeBounds.expandByPoint(new THREE.Vector3(station.cx - 5, station.baseY, station.cz - 5));
      rangeBounds.expandByPoint(new THREE.Vector3(station.cx + 5, station.baseY + 6, station.cz + 5));
    }
    if (!rangeBounds.isEmpty()) rangeBounds.expandByScalar(3);
    const penaltyBounds = new THREE.Box3();
    if (penaltyCurve) {
      for (const p of penaltyCurve.getSpacedPoints(240)) {
        penaltyBounds.expandByPoint(new THREE.Vector3(p.x, penaltyY, p.z));
      }
      penaltyBounds.expandByScalar(5);
      penaltyBounds.expandByPoint(new THREE.Vector3(penaltyCenter!.x, penaltyY + 10, penaltyCenter!.z));
    }
    const stadiumBounds = rangeBounds.clone().union(penaltyBounds);
    const overviewBounds = new THREE.Box3();
    for (let i = 0; i <= 600; i++) {
      const p = pointAtU(i / 600);
      p.y = elevLocal(i / 600 * lapLen);
      overviewBounds.expandByPoint(p);
    }
    overviewBounds.expandByScalar(12).union(stadiumBounds);

    // --- Portiques départ / arrivée (même point sur l'anneau) ---
    const addGate = (u: number, color: string) => {
      const p = pointAtU(u);
      const t = tangentAtU(u);
      const n = normalOf(t);
      const y = elevLocal(u * lapLen) + 0.08;
      const postGeo = new THREE.BoxGeometry(0.3, 4.4, 0.3);
      const postMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0' });
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(p.x + n.x * side * (TRACK_HALF + 0.6), y + 2.2, p.z + n.z * side * (TRACK_HALF + 0.6));
        scene.add(post);
      }
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.55, 2 * TRACK_HALF + 1.6),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45 }),
      );
      bar.position.set(p.x, y + 4.55, p.z);
      bar.rotation.y = Math.atan2(n.x, n.z);
      scene.add(bar);
    };
    addGate(0, '#22d3ee');
    for (const point of timingPoints(displayCourse)) {
      const u = point.local / lapLen;
      if (point.point !== 5) addGate(u, '#a78bfa');
      const p = pointAtU(u);
      const label = makeLabel(`⏱ INTER ${point.point}/5${point.point === 5 ? ' · ARRIVÉE / TOUR' : ''} · ${Math.round(point.local)} m`, false, {
        fontSize: 32, bg: 'rgba(46,16,101,0.94)', fg: '#ede9fe', border: '#a78bfa',
      });
      label.position.set(p.x, elevLocal(point.local) + 7, p.z);
      label.scale.set(15, 3.75, 1);
      scene.add(label);
    }
    container.dataset.timingPoints = '5';

    // --- Portiques et marquages très visibles d'entrée / de sortie du pas de tir ---
    const rangeGatePulses = { entry: 0, exit: 0 };
    const rangeGateVisuals: Record<string, any> = {};
    if (rangePrimary) {
      const rangeU0 = rangePrimary.start / lapLen;
      const rangeU1 = (rangePrimary.start + rangePrimary.len) / lapLen;
      const addRangeGate = (u: number, kind: 'entry' | 'exit', color: string, labelText: string) => {
        const p = pointAtU(u);
        const t = tangentAtU(u);
        const n = normalOf(t);
        const y = elevLocal(Math.min(lapLen - 0.001, u * lapLen)) + 0.08;
        const yaw = Math.atan2(t.x, t.z);
        const stripMat = new THREE.MeshStandardMaterial({
          color, emissive: color, emissiveIntensity: 0.6, transparent: true, opacity: 0.62, side: THREE.DoubleSide,
        });
        const strip = new THREE.Mesh(new THREE.BoxGeometry(2 * TRACK_HALF + 1.6, 0.08, 2.8), stripMat);
        strip.position.set(p.x, y + 0.07, p.z);
        strip.rotation.y = yaw;
        scene.add(strip);
        const postGeo = new THREE.BoxGeometry(0.34, 4.2, 0.34);
        const postMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', emissive: color, emissiveIntensity: 0.25 });
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(postGeo, postMat);
          post.position.set(p.x + n.x * side * (TRACK_HALF + 0.7), y + 2.1, p.z + n.z * side * (TRACK_HALF + 0.7));
          scene.add(post);
        }
        const barMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5 });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * TRACK_HALF + 2.4, 0.62, 0.55), barMat);
        bar.position.set(p.x, y + 4.25, p.z);
        bar.rotation.y = yaw;
        scene.add(bar);
        // Chevrons directionnels au sol (entrée / sortie)
        const arrowMat = new THREE.MeshStandardMaterial({ color: '#fff7ed', emissive: color, emissiveIntensity: 0.75 });
        for (const back of [3.1, 4.7]) {
          const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 3), arrowMat);
          arrow.position.set(p.x - t.x * back, y + 0.16, p.z - t.z * back);
          arrow.rotation.order = 'YXZ';
          arrow.rotation.y = yaw;
          arrow.rotation.x = Math.PI / 2;
          scene.add(arrow);
        }
        const label = makeLabel(labelText, false, {
          fontSize: 34,
          bg: kind === 'entry' ? 'rgba(6,78,59,0.96)' : 'rgba(124,45,18,0.96)',
          fg: '#f0fdfa',
          border: color,
        });
        label.scale.set(11.8, 2.95, 1);
        label.position.set(p.x, y + 5.45, p.z);
        scene.add(label);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.8, 0.25, 8, 40),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0 }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(p.x, y + 0.5, p.z);
        ring.visible = false;
        scene.add(ring);
        rangeGateVisuals[kind] = { stripMat, barMat, arrowMat, label, ring, baseY: y };
      };
      addRangeGate(rangeU0, 'entry', '#34d399', '➡ ENTRÉE PAS DE TIR');
      addRangeGate(rangeU1, 'exit', '#fb923c', '⬅ SORTIE PAS DE TIR');
      container.dataset.rangeGates = 'entry,exit';
    }

    // --- Relais : zone de passage matérialisée au niveau du portique + effet de passage ---
    let handoffRing: THREE.Mesh | null = null;
    let handoffLabel: any = null;
    const handoffBase = new THREE.Vector3();
    if (isRelay) {
      const gp = pointAtU(0);
      const gt = tangentAtU(0);
      const gy = elevLocal(0) + 0.08;
      const zone = new THREE.Mesh(
        new THREE.BoxGeometry(2 * TRACK_HALF + 2.4, 0.08, 5.4),
        new THREE.MeshStandardMaterial({ color: '#22d3ee', transparent: true, opacity: 0.42, emissive: '#22d3ee', emissiveIntensity: 0.55 }),
      );
      zone.position.set(gp.x, gy + 0.06, gp.z);
      zone.rotation.y = Math.atan2(gt.x, gt.z);
      scene.add(zone);
      const exchangeLabel = makeLabel('🤝 Passage de relais', false, {
        fontSize: 36, bg: 'rgba(8,47,73,0.92)', fg: '#a5f3fc', border: '#22d3ee',
      });
      exchangeLabel.scale.set(7.4, 1.85, 1);
      exchangeLabel.position.set(gp.x, gy + 5.25, gp.z);
      scene.add(exchangeLabel);
      handoffBase.set(gp.x, gy, gp.z);
      handoffRing = new THREE.Mesh(
        new THREE.TorusGeometry(2.1, 0.22, 8, 32),
        new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0 }),
      );
      handoffRing.rotation.x = -Math.PI / 2;
      handoffRing.position.set(gp.x, gy + 0.35, gp.z);
      handoffRing.visible = false;
      scene.add(handoffRing);
      handoffLabel = makeLabel('', false, {
        fontSize: 38, bg: 'rgba(250,204,21,0.96)', fg: '#1c1917',
      });
      handoffLabel.scale.set(8.2, 2.05, 1);
      handoffLabel.position.set(gp.x, gy + 1.8, gp.z);
      handoffLabel.visible = false;
      scene.add(handoffLabel);
    }

    // --- Décor déterministe (montagnes, sapins autour de l'anneau) ---
    let seed = 987654321;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const mtnMatA = new THREE.MeshStandardMaterial({ color: '#1d3f6b', roughness: 1, flatShading: true });
    const mtnMatB = new THREE.MeshStandardMaterial({ color: '#17335a', roughness: 1, flatShading: true });
    const capMat = new THREE.MeshStandardMaterial({ color: '#dbeafe', roughness: 0.9, flatShading: true });
    for (let i = 0; i < 20; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const z = -RZ * 1.5 + (i / 19) * RZ * 3 + (rnd() - 0.5) * 22;
      const x = side * (RX + 100 + rnd() * 160);
      const h = 56 + rnd() * 72;
      const r = 36 + rnd() * 36;
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), i % 3 === 0 ? mtnMatA : mtnMatB);
      m.position.set(x, -18 + h / 2, z);
      scene.add(m);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.37, h * 0.33, 7), capMat);
      cap.position.set(x, -18 + h * 0.835, z);
      scene.add(cap);
    }
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.9, 5);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#3f2d1f', roughness: 1 });
    const leafGeo = new THREE.ConeGeometry(0.95, 3.4, 7);
    const leafMatA = new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.9, flatShading: true });
    const leafMatB = new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.9, flatShading: true });
    const sceneryPaths = [{
      points: Array.from({ length: Math.ceil(lapLen) + 1 }, (_, i) => {
        const p = pointAtU(i / Math.ceil(lapLen));
        return [p.x, p.z];
      }), halfWidth: snowMaxHalfWidth + 0.1,
    }];
    for (const station of rangeStations) {
      for (const path of [station.approach, station.departure]) {
        sceneryPaths.push({ points: path.getSpacedPoints(80).map((p) => [p.x, p.z]), halfWidth: 2.8 });
      }
    }
    if (penaltyCurve) sceneryPaths.push({ points: penaltyCurve.getSpacedPoints(600).map((p) => [p.x, p.z]), halfWidth: 3.35 });
    const sceneryAreas = rangeStations.map((station) => ({ x: station.cx, z: station.cz, radius: 5 }));
    for (let i = 0; i < 260; i++) {
      const u = rnd();
      const side = rnd() < 0.5 ? -1 : 1;
      const p = pointAtU(u);
      const n = normalOf(tangentAtU(u));
      const off = side * (snowMaxHalfWidth + 2.2 + rnd() * 16);
      const x = p.x + n.x * off;
      const z = p.z + n.z * off;
      const y = elevLocal(u * lapLen) - 0.2;
      const sc = 0.8 + rnd() * 0.8;
      if (!sceneryPositionIsClear(x, z, 0.95 * sc, sceneryPaths, sceneryAreas)) continue;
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
    const animatedTeamMats = new Map<string, THREE.MeshStandardMaterial>();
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
    const rifleGeo = new THREE.BoxGeometry(0.1, 0.14, 1.55);
    const gunMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.45, metalness: 0.45 });
    const flashGeo = new THREE.SphereGeometry(0.24, 8, 6);
    const runners = new Map<string, any>();
    for (const e of entrants || []) {
      const g = new THREE.Group();
      g.userData.raceAthleteKey = e.key;
      const body = new THREE.Mesh(bodyGeo, getTeamMat(e.teamId));
      body.position.y = 1.2;
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.y = 2.08;
      const skis = new THREE.Mesh(skiGeo, skiMat);
      skis.position.y = 0.12;
      const rifle = new THREE.Mesh(rifleGeo, gunMat);
      rifle.visible = false;
      const flash = new THREE.Mesh(
        flashGeo,
        new THREE.MeshBasicMaterial({ color: '#fef08a', transparent: true, opacity: 0.96, depthTest: false }),
      );
      flash.position.set(0, 0, 0.86);
      flash.visible = false;
      flash.renderOrder = 25;
      rifle.add(flash);
      g.add(body, head, skis, rifle);
      const isMine = !!myTeamId && e.teamId === myTeamId;
      const label: any = makeLabel(shortName(e.name), isMine);
      label.position.set(0, 3.35, 0);
      g.add(label);
      g.visible = false;
      const lane = ((hashStr(e.key) % 9) - 4) * 0.82;
      runnerRoot.add(g);
      runners.set(e.key, {
        group: g, label, lane, teamId: e.teamId, name: e.name, isMine,
        body, head, skis, rifle, flash,
        displayDist: e.legStart || 0, target: undefined as number | undefined,
        flags: 0, started: false, rank: 99, labelRank: 0, speed: 0, init: false,
        rangeLeft: 0, rangeTotal: 0, tX: 0, tZ: -1, nX: 1, nZ: 0,
        pose: 'ski', yaw: 0, inRangePrev: false, shootStageIndex: 0, visualRangeUntil: 0,
        rangeStartAt: 0, shotIndex: -1, shotsPlan: null as number[] | null, shotsLap: null as number | null,
        shotTimes: null as number[] | null, visualDone: false,
        recoil: 0, flashUntil: 0, routeStage: -1, stationLane: 0,
        approachFrom: 0, approachStart: 0, approachUntil: 0, visualDeparture: null, visualPenalty: null,
      });
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDown: { x: number; y: number; id: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0) pointerDown = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };
    const onPointerUp = (event: PointerEvent) => {
      const down = pointerDown;
      pointerDown = null;
      if (!down || down.id !== event.pointerId || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 8) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const key = pickRaceAthlete(raycaster, [...runners.values()].filter((r) => r.group.visible).map((r) => r.group));
      if (key) onSelectRef.current?.(key);
    };
    const onPointerCancel = () => { pointerDown = null; };
    let lastWheelAt = -Infinity;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY) return;
      event.preventDefault();
      // Une impulsion de molette sélectionne un coureur ; les événements
      // rapprochés d'un pavé tactile ne doivent pas traverser tout le peloton.
      if (event.timeStamp - lastWheelAt < 200) return;
      lastWheelAt = event.timeStamp;
      onCycleRef.current?.(event.deltaY > 0 ? 1 : -1);
    };
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);

    // Anneau de sélection
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.15, 8, 32),
      new THREE.MeshBasicMaterial({ color: '#fde047' }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    scene.add(ring);

    // --- Boucle d'animation ---
    const camPos = new THREE.Vector3(25, 28, 155);
    const lookTarget = new THREE.Vector3(0, 0, 0);
    const tmpDesired = new THREE.Vector3();
    const tmpLook = new THREE.Vector3();
    const targetPos = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const projCenter = new THREE.Vector3();
    const projEdge = new THREE.Vector3();
    const labelOrder: { key: string; st: any; priority: number }[] = [];
    let camInit = false;
    let lastFixedView = '';
    let lastT = presentationClock.now();
    let lastFrameT = 0;
    let raf = 0;
    let lastHandoffSeq = 0;
    let handoffStart = 0;
    const activeRangeColor = new THREE.Color('#facc15');
    const processedEvKeys = new Set<string>();
    let lastSnapForEvents: any = null;
    const shooterLanes = new Map<string, { stage: number; lane: number }>();

    const fireShot = (st: any, idx: number, now: number) => {
      st.recoil = 1;
      st.flashUntil = now + 85;
      const station = rangeStations[st.shootStageIndex];
      if (!station) return;
      const tm = station.targetMeshes[st.shotTargets?.[idx] ?? idx];
      if (!tm) return;
      const stLap = st.shotsLap;
      const planOk = Array.isArray(st.shotsPlan) && (stLap == null || stLap === st.shootStageIndex);
      const hit = planOk && st.shotsPlan[idx] !== undefined ? st.shotsPlan[idx] : 1;
      tm.userData.flashUntil = now + 720;
      tm.userData.flashHit = !!hit;
      tm.scale.set(hit ? 1.2 : 1.38, hit ? 0.2 : 1.4, 1);
      const mat = tm.material as THREE.MeshStandardMaterial;
      mat.color.set(hit ? '#22c55e' : '#ef4444');
      mat.emissive.set(hit ? '#16a34a' : '#ef4444');
      mat.emissiveIntensity = 1;
    };

    const frame = (wallNow: number) => {
      raf = requestAnimationFrame(frame);
      const now = presentationClock.now();
      const cameraDt = Math.min(0.08, lastFrameT ? (wallNow - lastFrameT) / 1000 : 0.016);
      lastFrameT = wallNow;
      const dt = Math.min(0.08, Math.max(0, (now - lastT) / 1000));
      lastT = now;
      const snap = snapshotRef.current;
      const view = viewRef.current || {};
      const playbackSpeed = playbackSpeedRef.current;
      const graphicsLevel = graphicsLevelRef.current;
      container.dataset.graphicsLevel = String(graphicsLevel);
      const activeStages = new Set<number>();
      let labelRanksDirty = false;
      let anyPenalty = false;
      if (snap && snap.r) {
        const rows: any[] = Array.isArray(snap.r) ? snap.r : Object.values(snap.r);
        for (const row of rows) {
          const key = row[0];
          const st = runners.get(key);
          if (!st) continue;
          st.target = row[1];
          st.speed = row[2];
          st.effort = row[4] ?? 0.7;
          st.flags = row[5] || 0;
          st.rangeLeft = row[6] || 0;
          st.rank = row[8] || 99;
          st.started = !!row[11];
          st.rangeTotal = row[12] || 0;
          if (st.flags & 8) anyPenalty = true;
          if (st.flags & 9) st.shootStageIndex = Math.min(rangeStations.length - 1, Math.max(0, Math.floor((st.target || 0) / lapLen)));
          if (st.rank !== st.labelRank) {
            const txt = st.rank && st.rank < 99 ? `#${st.rank} · ${shortName(st.name)}` : shortName(st.name);
            st.label.setLabel(txt, st.isMine);
            st.labelRank = st.rank;
            labelRanksDirty = true;
          }
          if (st.flags & 1) {
            activeStages.add(Math.min(rangeSegs.length - 1, Math.max(0, Math.floor((st.target || 0) / lapLen))));
          }
          if (!st.init) {
            st.displayDist = row[1];
            st.init = true;
          }
        }
        if (snap !== lastSnapForEvents) {
          lastSnapForEvents = snap;
          const evs = Array.isArray(snap.ev) ? snap.ev : [];
          for (const ev of evs) {
            if (!ev) continue;
            const evKey = `${ev.type}:${ev.k}:${ev.t}:${ev.lap ?? ev.lapIndex ?? ''}:${ev.stage ?? ''}:${ev.type === 'shoot' && Array.isArray(ev.hits) ? ev.hits.join('') : ''}`;
            if (processedEvKeys.has(evKey)) continue;
            processedEvKeys.add(evKey);
            if (processedEvKeys.size > 900) processedEvKeys.clear();
            const evRunner = ev.k ? runners.get(ev.k) : null;
            const evStage = Number.isFinite(ev.lap) ? ev.lap : Number.isFinite(ev.lapIndex) ? ev.lapIndex : null;
            if (evStage != null && (ev.type === 'shoot' || ev.type === 'penalty' || ev.type === 'rangeExit')) {
              activeStages.add(Math.min(rangeSegs.length - 1, evStage));
            }
            if (ev.type === 'shoot' && evRunner) {
              evRunner.shotsPlan = Array.isArray(ev.hits) ? ev.hits.slice() : null;
              evRunner.shotTargets = ev.targets;
              evRunner.shootPlanStartT = ev.t;
              evRunner.shotsLap = evStage;
              evRunner.shotIndex = -1;
              evRunner.rangeStartAt = now;
              evRunner.inRangePrev = false;
              evRunner.visualDone = false;
              evRunner.visualDeparture = null;
              evRunner.visualPenalty = null;
              const session = shootSessionsRef.current[ev.k] || buildShootSessionFromEvent(ev, null, now, playbackSpeed, snap.t);
              // L'approche utilise le temps d'installation prévu par le serveur,
              // sans décaler les balles ni la fin du passage.
              const approachMs = Math.max(0, Math.min(RANGE_APPROACH_MS, session.fireAt[0] - now));
              evRunner.approachFrom = evRunner.displayDist;
              evRunner.approachStart = now;
              evRunner.approachUntil = now + approachMs;
              evRunner.shotTimes = session.fireAt;
              evRunner.reloadWindows = session.reloadWindows;
              evRunner.visualRangeUntil = session.completedAt;
              if (evStage != null) evRunner.shootStageIndex = Math.min(rangeStations.length - 1, evStage);
            } else if (ev.type === 'penalty' && evRunner && (evRunner.flags & 8)) {
              // La pénalité commence dès la sortie du pas de tir dans la simulation.
              // Couper l'animation de tir et le départ évite de retenir l'athlète au
              // tapis pendant que la boucle défile déjà, surtout à ×8 et ×16.
              evRunner.visualRangeUntil = 0;
              evRunner.approachUntil = 0;
              evRunner.shotTimes = null;
              evRunner.visualDeparture = null;
              evRunner.inRangePrev = false;
              evRunner.visualPenalty = {
                total: ev.distance, done: 0, lastAt: null,
                pace: evRunner.speed > 0 ? evRunner.speed : undefined,
              };
            } else if (ev.type === 'penaltyEnd' && evRunner) {
              evRunner.visualPenalty = null;
              evRunner.visualRangeUntil = 0;
              evRunner.approachUntil = 0;
              evRunner.shotTimes = null;
              evRunner.visualDeparture = null;
              evRunner.inRangePrev = false;
            } else if (ev.type === 'rangeEnter') {
              rangeGatePulses.entry = now;
              if (evRunner) evRunner.rangeStartAt = now;
            } else if (ev.type === 'rangeExit') {
              rangeGatePulses.exit = now;
            }
          }
        }
      }
      // Partager le calendrier du panneau de cibles, recalé à chaque tick et
      // lors des changements de vitesse, y compris après une reconnexion.
      for (const [key, st] of runners) {
        const session = shootSessionsRef.current[key];
        if (!session || st.shootSession === session) continue;
        const samePass = Math.abs((st.shootPlanStartT ?? -999) - session.startT) <= 0.2 && st.shotsStage === session.stage;
        if (!samePass) {
          st.shotIndex = -1;
          st.shotsLap = null;
        }
        st.shootSession = session;
        st.shotsStage = session.stage;
        st.shotsPlan = session.hits;
        st.shotTargets = session.targets;
        st.shotTimes = session.fireAt;
        st.reloadWindows = session.reloadWindows;
        st.visualRangeUntil = session.completedAt;
        st.shootPlanStartT = session.startT;
        // Une accélération peut rapprocher le premier tir avant la fin d'approche.
        st.approachUntil = Math.min(st.approachUntil || now, Math.max(now, session.fireAt[0]));
      }
      for (const stMat of rangeStationMats) {
        const on = activeStages.has(stMat.index);
        stMat.padMat.color.copy(on ? activeRangeColor : stMat.baseColor);
        stMat.padMat.emissive.copy(on ? activeRangeColor : stMat.baseColor);
        stMat.padMat.emissiveIntensity = on ? 0.95 : 0.16;
        stMat.flagMat.color.copy(on ? activeRangeColor : stMat.baseColor);
        stMat.flagMat.emissive.copy(on ? activeRangeColor : stMat.baseColor);
        stMat.flagMat.emissiveIntensity = on ? 0.9 : 0.35;
        const station = rangeStations[stMat.index];
        const weather = snap?.wind || course.wind;
        if (station && weather) {
          const angle = weather.dir * Math.PI / 180;
          const flowX = -Math.sin(angle), flowZ = Math.cos(angle);
          const flag = station.flag, strength = Math.min(1, weather.speed / 5);
          flag.scale.x = 0.45 + strength * 0.55;
          flag.position.x = flag.userData.pole[0] + flowX * 0.675 * flag.scale.x;
          flag.position.z = flag.userData.pole[1] + flowZ * 0.675 * flag.scale.x;
          flag.rotation.y = Math.atan2(-flowZ, flowX) + Math.sin(now * 0.006 + stMat.index) * strength * 0.12;
        }
        for (let ti = 0; ti < stMat.targetMats.length; ti++) {
          const tm = station?.targetMeshes[ti];
          const mat = stMat.targetMats[ti];
          const flashUntil = tm?.userData.flashUntil || 0;
          if (flashUntil && now > flashUntil) {
            tm.userData.flashUntil = 0;
            tm.scale.set(1, 1, 1);
            mat.color.set('#f8fafc');
            mat.emissive.copy(on ? activeRangeColor : stMat.baseColor);
            mat.emissiveIntensity = on ? 0.9 : 0.3;
          } else if (flashUntil) {
            const remain = Math.max(0, (flashUntil - now) / 720);
            tm.scale.set(tm.userData.flashHit ? 1.2 * (0.85 + remain * 0.15) : 1.38 * (0.85 + remain * 0.15), tm.userData.flashHit ? 0.2 : 1.4 * (0.85 + remain * 0.15), 1);
            mat.emissiveIntensity = 0.55 + remain * 0.45;
          } else {
            mat.color.set('#f8fafc');
            mat.emissive.copy(on ? activeRangeColor : stMat.baseColor);
            mat.emissiveIntensity = on ? 0.9 : 0.3;
          }
        }
      }
      // Animation des portiques d'entrée / sortie du pas de tir
      for (const kind of ['entry', 'exit']) {
        const gate = rangeGateVisuals[kind];
        if (!gate) continue;
        const startAt = rangeGatePulses[kind];
        if (startAt > 0) {
          const p = (now - startAt) / 1500;
          if (p >= 1) {
            rangeGatePulses[kind] = 0;
            gate.ring.visible = false;
            gate.barMat.emissiveIntensity = 0.5;
            gate.stripMat.opacity = 0.62;
          } else {
            gate.ring.visible = true;
            const sc = 0.55 + p * 2.8;
            gate.ring.scale.set(sc, sc, sc);
            (gate.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p);
            gate.barMat.emissiveIntensity = 0.5 + (1 - p) * 1.1;
            gate.stripMat.opacity = 0.45 + (1 - p) * 0.4;
          }
        }
      }
      if (penaltyMat) {
        penaltyMat.emissiveIntensity = anyPenalty ? 0.85 + Math.sin(now * 0.009) * 0.28 : 0.55;
      }
      container.dataset.penaltyActive = anyPenalty ? '1' : '0';
      container.dataset.activeRange = [...activeStages].sort((a, b) => a - b).join(',');
      if (labelRanksDirty) {
        container.dataset.labelRanks = [...runners.entries()].map(([k, st]: any) => `${k}:${st.labelRank || 0}`).join(',');
      }
      // Effet visuel de passage de relais au portique d'échange
      const ho = handoffRef?.current;
      if (isRelay && ho && ho.seq !== lastHandoffSeq) {
        lastHandoffSeq = ho.seq;
        handoffStart = now;
        const from = ho.fromName ? shortName(ho.fromName) : '';
        const to = ho.toName ? shortName(ho.toName) : '';
        if (handoffLabel) {
          handoffLabel.setLabel(`🤝 ${from} → ${to}`, false);
          handoffLabel.visible = true;
        }
        if (handoffRing) handoffRing.visible = true;
      }
      if (isRelay && handoffStart > 0) {
        const p = (now - handoffStart) / 2200;
        if (p >= 1) {
          handoffStart = 0;
          if (handoffLabel) handoffLabel.visible = false;
          if (handoffRing) handoffRing.visible = false;
        } else {
          if (handoffRing) {
            const sc = 1 + p * 2.2;
            handoffRing.scale.set(sc, sc, sc);
            (handoffRing.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - p);
            handoffRing.position.y = handoffBase.y + 0.35 + p * 0.8;
          }
          if (handoffLabel) {
            (handoffLabel.material as THREE.SpriteMaterial).opacity = 1 - Math.max(0, (p - 0.65) / 0.35);
            handoffLabel.position.y = handoffBase.y + 1.8 + p * 1.4;
          }
        }
      }
      const smooth = 1 - Math.exp(-dt * 7);
      ring.visible = false;
      labelOrder.length = 0;
      // Répartit les tireurs présents sur un même pas de tir pour éviter les superpositions
      shooterLanes.clear();
      const shootersByStage = new Map<number, string[]>();
      for (const [key, st] of runners) {
        if (!st.started || !rangeStations.length) continue;
        const localDist = ((st.target || 0) % lapLen + lapLen) % lapLen;
        const inZone = rangePrimary && localDist >= rangePrimary.start && localDist <= rangePrimary.start + rangePrimary.len;
        const penaltyVisual = !(st.flags & 1) && (!!(st.flags & 8) || !!st.visualPenalty);
        const inShoot = (st.flags & 1) || (!penaltyVisual && (now < st.visualRangeUntil || inZone));
        if (!inShoot) continue;
        const stage = ((st.flags & 1) || inZone)
          ? Math.min(rangeStations.length - 1, Math.max(0, Math.floor((st.target || 0) / lapLen)))
          : st.shootStageIndex;
        let list = shootersByStage.get(stage);
        if (!list) shootersByStage.set(stage, (list = []));
        list.push(key);
      }
      for (const [stage, keys] of shootersByStage) {
        keys.sort();
        const n = keys.length;
        const span = Math.min(3.8, Math.max(0, (n - 1) * 0.78));
        keys.forEach((key, i) => {
          const lane = n === 1 ? 0 : (i / (n - 1) - 0.5) * span;
          const st = runners.get(key);
          if (st.routeStage !== stage) {
            st.routeStage = stage;
            st.stationLane = lane;
          }
          shooterLanes.set(key, { stage, lane: st.stationLane });
        });
      }
      container.dataset.shooters = String(shooterLanes.size);
      for (const [key, st] of runners) {
        if (st.target === undefined) continue;
        // L'état reçu fait foi, même si les événements d'entrée et de sortie
        // arrivent dans le même tick à ×16. Ne pas rejouer une boucle déjà finie.
        if (!(st.flags & 8)) st.visualPenalty = null;
        const penaltyVisual = !(st.flags & 1) && (!!(st.flags & 8) || !!st.visualPenalty);
        const holdingShot = (st.flags & 1) || (!penaltyVisual && now < st.visualRangeUntil);
        const matDist = st.shootStageIndex * lapLen + (rangePrimary?.start || 0) + (rangePrimary?.len || 0) / 2;
        const visualTarget = holdingShot ? matDist : st.target;
        const diff = visualTarget - st.displayDist;
        if (st.approachUntil > now) {
          const progress = clampNumber((now - st.approachStart) / Math.max(1, st.approachUntil - st.approachStart), 0, 1);
          st.displayDist = st.approachFrom + (matDist - st.approachFrom) * progress;
        } else if (holdingShot) st.displayDist = matDist;
        else if (Math.abs(diff) > 900) st.displayDist = visualTarget;
        else st.displayDist += diff * smooth;
        const visible = st.started && !(st.flags & 4);
        st.group.visible = visible;
        if (!visible) {
          st.label.visible = false;
          continue;
        }
        let x = 0;
        let y = 0;
        let z = 0;
        // Pendant l'animation d'un passage éclair (×8/×16), on garde le tireur à
        // son poste jusqu'à ce que ses 5 cibles aient été montrées, sauf si la
        // boucle de pénalité a déjà commencé côté serveur.
        const laneInfo = holdingShot && now >= st.approachUntil ? shooterLanes.get(key) : null;
        if (!laneInfo && st.inRangePrev && !penaltyVisual) {
          st.visualDeparture = {
            duration: clampNumber((rangePrimary?.len || 100) / 2 / Math.max(1, st.speed || 5) / LIVE_RATE * 1000, 350, 6000),
            elapsed: 0, lastAt: now,
          };
        }
        if (penaltyVisual) st.visualDeparture = null;
        const departureProgress = st.visualDeparture ? advanceRaceAccess(st.visualDeparture, now, playbackSpeed) : 1;
        const departing = !penaltyVisual && departureProgress < 1 && rangeStations[st.shootStageIndex];
        if (!departing) st.visualDeparture = null;
        if (laneInfo && rangeStations[laneInfo.stage]) {
          // Animation de tir : l'athlète est positionné à son poste, couché ou debout, et vise vers les cibles.
          const station = rangeStations[laneInfo.stage];
          if (!st.inRangePrev) {
            if (!st.shotTimes) st.rangeStartAt = now;
            st.shotIndex = -1;
            st.recoil = 0;
            st.flashUntil = 0;
            if (st.shotsLap != null && st.shotsLap !== laneInfo.stage) {
              st.shotsPlan = null;
              st.shotsLap = null;
              st.shotTimes = null;
            }
          }
          st.shootStageIndex = laneInfo.stage;
          x = station.cx + station.tm.x * laneInfo.lane - station.nm.x * 0.2;
          z = station.cz + station.tm.z * laneInfo.lane - station.nm.z * 0.2;
          y = station.baseY + 0.08;
          st.tX = station.nm.x;
          st.tZ = station.nm.z;
          st.nX = -station.nm.z;
          st.nZ = station.nm.x;
          // Cadence des 5 tirs : horaires réalistes fournis par le serveur
          // (repli sur la progression du temps de passage si l'événement est manqué).
          let want = 0;
          const shotCount = st.shotTimes?.length || 5;
          if (st.shotTimes && st.shotTimes.length) {
            while (want < shotCount && now >= st.shotTimes[want]) want++;
          } else {
            const realWant = Math.floor((now - st.rangeStartAt) / 140);
            const elapsedShoot = Math.max(0, (st.rangeTotal || 0) - (st.rangeLeft || 0));
            const simWant = (st.flags & 1)
              ? Math.floor((elapsedShoot / Math.max(1, st.rangeTotal || 1)) * 5.8)
              : 0;
            want = Math.min(5, Math.max(realWant, simWant));
          }
          if ((st.flags & 1) && st.rangeLeft <= 0.001) want = shotCount;
          if (now >= st.visualRangeUntil && !(st.flags & 1) && st.visualRangeUntil > 0 && st.shotTimes) want = shotCount;
          while (st.shotIndex + 1 < want && st.shotIndex < shotCount - 1) {
            st.shotIndex += 1;
            fireShot(st, st.shotIndex, now);
          }
          st.recoil = Math.max(0, st.recoil - dt * 6.5);
          st.pose = station.prone ? 'prone' : 'standing';
          st.yaw = Math.atan2(station.nm.x, station.nm.z);
          st.inRangePrev = true;
        } else if (departing) {
          const station = rangeStations[st.shootStageIndex];
          const progress = departureProgress;
          const p = station.departure.getPointAt(progress);
          const t = station.departure.getTangentAt(progress);
          const n = normalOf(t).lerp(station.tm, 1 - progress).normalize();
          const lane = st.stationLane * (1 - progress) + Math.max(-1.6, Math.min(1.6, st.lane)) * progress;
          x = p.x + n.x * lane;
          z = p.z + n.z * lane;
          y = p.y;
          st.tX = t.x; st.tZ = t.z; st.nX = n.x; st.nZ = n.z;
          st.pose = 'ski';
          st.inRangePrev = false;
          st.displayDist = matDist + (rangePrimary?.len || 0) / 2 * progress;
        } else if (((st.flags & 8) || st.visualPenalty) && penaltyCurve) {
          // Boucle de pénalité : progression réelle autour de l'anneau orange.
          const loopLen = Math.max(1, penaltyLen || 150);
          if (!st.visualPenalty) st.visualPenalty = {
            total: st.rangeTotal || loopLen,
            done: Math.max(0, (st.rangeTotal || loopLen) - (st.rangeLeft || 0)), lastAt: null,
            pace: st.speed > 0 ? st.speed : undefined,
          };
          const visual = st.visualPenalty;
          syncPenaltyAnimation(visual, { inPenalty: !!(st.flags & 8), remaining: st.rangeLeft, total: st.rangeTotal, pace: st.speed, t: snap?.t }, now);
          const progress = advancePenaltyAnimation(visual, now, playbackSpeed, LIVE_RATE);
          const donePen = visual.done;
          const u = progress >= 1 ? 0 : (donePen % loopLen) / loopLen;
          const p = penaltyCurve.getPointAt(u);
          const t = penaltyCurve.getTangentAt(u);
          const n = new THREE.Vector3(t.z, 0, -t.x).normalize();
          const blend = Math.sin(Math.PI * u) ** 2;
          const lane = Math.max(-1.6, Math.min(1.6, st.lane)) * (1 - 0.76 * blend);
          x = p.x + n.x * lane;
          z = p.z + n.z * lane;
          y = penaltyY;
          st.displayDist = (st.shootStageIndex * lapLen) + (rangePrimary?.start || 0) + (rangePrimary?.len || 0);
          if (progress >= 1 && !(st.flags & 8)) st.visualPenalty = null;
          st.tX = t.x;
          st.tZ = t.z;
          st.nX = n.x;
          st.nZ = n.z;
          st.pose = 'ski';
          st.inRangePrev = false;
        } else {
          const d = st.displayDist;
          const u = ((d % lapLen) + lapLen) % lapLen / lapLen;
          const p = pointAtU(u);
          const t = tangentAtU(u);
          const n = normalOf(t);
          const lane = turnLaneOffset(st.lane, d, (distance: number) => tangentAtU(distance / lapLen));
          x = p.x + n.x * lane;
          z = p.z + n.z * lane;
          y = elevAt(d) + 0.08;
          const local = ((d % lapLen) + lapLen) % lapLen;
          const stage = Math.min(rangeStations.length - 1, Math.max(0, Math.floor(d / lapLen)));
          const station = rangeStations[stage];
          if (rangePrimary && station && local >= rangePrimary.start && local <= rangePrimary.start + rangePrimary.len) {
            const progress = (local - rangePrimary.start) / rangePrimary.len;
            const arriving = progress <= 0.5;
            const path = arriving ? station.approach : station.departure;
            const pathU = arriving ? progress * 2 : (progress - 0.5) * 2;
            const q = path.getPointAt(pathU);
            t.copy(path.getTangentAt(pathU));
            // La même place sur le tapis est utilisée à l'approche, pendant le tir et au départ.
            const blend = arriving ? pathU : 1 - pathU;
            const lane = Math.max(-1.6, Math.min(1.6, st.lane)) * (1 - blend) + st.stationLane * blend;
            const pathNormal = normalOf(t);
            const laneDirection = pathNormal.clone().lerp(station.tm, blend).normalize();
            x = q.x + laneDirection.x * lane;
            z = q.z + laneDirection.z * lane;
            y = q.y;
            n.copy(laneDirection);
          }
          st.tX = t.x;
          st.tZ = t.z;
          st.nX = n.x;
          st.nZ = n.z;
          st.pose = 'ski';
          st.inRangePrev = false;
        }
        st.group.position.set(x, y + 0.05, z);
        // Le niveau 0 conserve les silhouettes d'origine. Le personnage articulé
        // est créé à la demande sans reconstruire le stade ni déplacer la caméra.
        if (graphicsLevel === 1 && !st.articulated) {
          let material = animatedTeamMats.get(st.teamId);
          if (!material) {
            material = getTeamMat(st.teamId).clone();
            material.emissiveIntensity = st.isMine ? 0.12 : 0;
            material.roughness = 0.8;
            animatedTeamMats.set(st.teamId, material);
          }
          st.articulated = createArticulatedSkier(material);
          st.group.add(st.articulated.group);
        }
        for (const mesh of [st.body, st.head, st.skis]) mesh.visible = graphicsLevel === 0;
        if (st.articulated) st.articulated.group.visible = graphicsLevel === 1;
        if (st.pose === 'prone') {
          st.group.rotation.y = st.yaw;
          st.body.rotation.x = Math.PI / 2;
          st.body.position.set(0, 0.46, 0.12);
          st.head.position.set(0, 0.58, 0.98);
          st.skis.position.set(0, 0.12, 0);
          st.rifle.visible = true;
          st.rifle.position.set(0.24 + Math.sin(now * 0.004 + (hashStr(key) % 10)) * 0.012, 0.56, 0.65 - st.recoil * 0.22);
          st.rifle.rotation.set(-0.04 + st.recoil * 0.16, 0, 0.04);
        } else if (st.pose === 'standing') {
          st.group.rotation.y = st.yaw;
          st.body.rotation.x = 0;
          st.body.position.set(0, 1.2, 0);
          st.head.position.set(0, 2.08, 0);
          st.skis.position.set(0, 0.12, 0);
          st.rifle.visible = true;
          st.rifle.position.set(0.37, 1.48 + Math.sin(now * 0.004 + (hashStr(key) % 10)) * 0.014, 0.38 - st.recoil * 0.24);
          st.rifle.rotation.set(0.38 + st.recoil * 0.18, 0, 0);
        } else {
          st.group.rotation.y = Math.atan2(st.tX, st.tZ);
          st.body.rotation.x = 0;
          st.body.position.set(0, 1.2, 0);
          st.head.position.set(0, 2.08, 0);
          st.skis.position.set(0, 0.12, 0);
          st.rifle.visible = false;
          st.flash.visible = false;
          st.rifle.rotation.set(0, 0, 0);
          if (!(st.flags & 3) && st.speed > 0.5) {
            st.stridePhase = (st.stridePhase || 0) + dt * playbackSpeed * skierCycleRate(st);
            st.group.position.y += Math.sin(st.stridePhase * 2 + (hashStr(key) % 100)) * (0.04 + (st.effort ?? 0.7) * 0.04);
          }
        }
        if (st.pose !== 'ski') {
          const flashOn = now < st.flashUntil;
          st.flash.visible = flashOn;
          if (flashOn) {
            const fs = 0.75 + Math.max(0, (st.flashUntil - now) / 85) * 0.65;
            st.flash.scale.setScalar(fs);
          }
        }
        if (graphicsLevel === 1) {
          st.rifle.visible = false;
          st.flash.visible = false;
          // Pente exprimée en pourcentage réel, indépendamment de l'exagération
          // verticale du décor. Les tapis et la boucle de pénalité sont plats.
          const grade = st.pose === 'ski' && !penaltyVisual && !departing
            ? (elevAt(st.displayDist + 2) - elevAt(st.displayDist - 2)) / (4 * ELEV_SCALE) * 100 : 0;
          const yaw = Math.atan2(st.tX, st.tZ);
          const deltaYaw = st.previousYaw == null ? 0 : Math.atan2(Math.sin(yaw - st.previousYaw), Math.cos(yaw - st.previousYaw));
          st.previousYaw = yaw;
          const turnTarget = st.pose === 'ski' && dt > 0 ? Math.max(-0.3, Math.min(0.3, -deltaYaw / Math.max(0.001, dt * LIVE_RATE * playbackSpeed) * 0.22)) : 0;
          st.turnLean = (st.turnLean || 0) + (turnTarget - (st.turnLean || 0)) * (1 - Math.exp(-dt * 10));
          // L'inclinaison agit sur le haut du corps ; les skis restent sur la neige.
          animateArticulatedSkier(st.articulated, {
            pose: st.pose, speed: st.speed, effort: st.effort, grade, turn: st.turnLean,
            recoil: st.recoil, flash: now < st.flashUntil,
            reloading: (st.reloadWindows || []).some((w: any) => now >= w.start && now < w.end),
            // Les gestes suivent le multiplicateur choisi, sans le ×2,5 interne
            // de la simulation : à ×1, leur cadence reste naturelle.
            seed: (hashStr(key) % 628) / 100, rate: playbackSpeed,
          }, dt);
          const pitch = st.pose === 'ski' ? -Math.atan(grade * ELEV_SCALE / 100) : 0;
          st.articulated.group.rotation.x += (pitch - st.articulated.group.rotation.x) * (1 - Math.exp(-dt * 10));
          // Le mouvement vertical des anciennes silhouettes n'est pas appliqué
          // au modèle articulé : les pieds doivent rester posés sur la piste.
          st.group.position.y = y + 0.05;
        }
        const isSel = key === view.selectedKey;
        st.label.visible = false;
        if (isSel || st.teamId === myTeamId || st.rank <= 8 || !!(st.flags & 9)) {
          labelOrder.push({
            key,
            st,
            priority: isSel ? 0 : st.teamId === myTeamId ? 1 : !!(st.flags & 9) ? 2 : 3 + Math.min(89, st.rank || 99),
          });
        }
        if (isSel) {
          ring.visible = true;
          ring.scale.setScalar(graphicsLevel === 1 ? 0.72 : 1);
          ring.position.set(x, y + 0.28, z);
          const ringMat = ring.material as THREE.MeshBasicMaterial;
          ringMat.color.set((st.flags & 8) ? '#fb923c' : '#fde047');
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
      // L'indicateur suit l'orientation réellement rendue : accès aux tapis,
      // visée et boucle de pénalité compris, sans dépendre de la caméra.
      const currentWind = snap?.wind || course.wind;
      if (windIndicator) {
        windIndicator.hidden = !currentWind;
        if (currentWind && windBearing && windSpeed) {
          const relative = relativeWind(currentWind, follow ? [follow.tX, follow.tZ] : [0, -1]);
          const delta = (relative.angle - windRotation) * Math.PI / 180;
          windRotation += Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI;
          windBearing.style.transform = `rotate(${windRotation + 90}deg) scaleX(var(--windsock-extension, 1))`;
          windIndicator.style.setProperty('--windsock-extension', String(0.35 + Math.min(1, currentWind.speed / 8) * 0.65));
          windBearing.style.opacity = currentWind.speed < 0.1 ? '0.6' : '1';
          windIndicator.dataset.angle = relative.angle.toFixed(1);
          const speedText = `${Number(currentWind.speed).toFixed(1)} m/s`;
          const description = `${relative.label} · ${speedText} · ${follow?.name || 'Nord'}`;
          if (description !== lastWindDescription) {
            windSpeed.textContent = speedText;
            windIndicator.setAttribute('aria-label', `Manche à air : ${relative.label}, ${speedText}, repère ${follow?.name || 'nord'}`);
            lastWindDescription = description;
          }
        }
      }
      const fixed = fixedRaceCamera(view.cameraMode, view.stadiumFocus, {
        overview: overviewBounds, stadium: stadiumBounds, range: rangeBounds, penalty: penaltyBounds,
        shootingDirection: rangeStations[0]?.nm,
      }, camera.aspect || 1, camera.fov);
      let framingStadium = view.cameraMode === 'stadium';
      (scene.fog as THREE.Fog).near = extent * 1.8;
      (scene.fog as THREE.Fog).far = extent * 5;
      if (fixed) {
        // Un clic sur Stade cadre immédiatement les installations, même avant
        // le départ, pendant la pause ou lorsque le relayeur suivi est masqué.
        const fixedView = `${view.cameraMode}:${view.stadiumFocus || 'all'}`;
        if (fixedView !== lastFixedView || !camInit) {
          camPos.copy(fixed.position);
          lookTarget.copy(fixed.target);
        } else {
          const k = 1 - Math.exp(-cameraDt * 4);
          camPos.lerp(fixed.position, k);
          lookTarget.lerp(fixed.target, k);
        }
        lastFixedView = fixedView;
        camInit = true;
        (scene.fog as THREE.Fog).near = Math.max(extent * 1.8, fixed.distance * 1.5);
        (scene.fog as THREE.Fog).far = Math.max(extent * 5, fixed.distance * 3);
      } else if (follow && view.cameraMode !== 'stadium' && view.cameraMode !== 'overview') {
        lastFixedView = '';
        targetPos.set(follow.group.position.x, follow.group.position.y + 1.2, follow.group.position.z);
        if (!camInit) {
          camPos.set(targetPos.x - follow.tX * 22 + follow.nX * 4, targetPos.y + 12, targetPos.z - follow.tZ * 22 + follow.nZ * 4);
          lookTarget.copy(targetPos);
          camInit = true;
        }
        const onPenalty = !!((follow.flags & 8) || follow.visualPenalty) && !follow.inRangePrev && !follow.visualDeparture && !penaltyBounds.isEmpty();
        const onRange = !!(follow.flags & 1) || now < follow.visualRangeUntil || now < follow.approachUntil || !!follow.visualDeparture;
        framingStadium = onPenalty || onRange;
        (scene.fog as THREE.Fog).near = extent * 1.8;
        (scene.fog as THREE.Fog).far = extent * 5;
        const bounds = onPenalty ? penaltyBounds : onRange ? rangeBounds : null;
        if (bounds && !bounds.isEmpty()) {
          const framing = fitRaceCamera(bounds, camera.aspect || 1, camera.fov);
          tmpDesired.copy(framing.position);
          tmpLook.copy(framing.target);
          (scene.fog as THREE.Fog).near = Math.max(extent * 1.8, framing.distance * 1.5);
          (scene.fog as THREE.Fog).far = Math.max(extent * 5, framing.distance * 3);
        } else if (view.cameraMode === 'close') {
          tmpDesired.set(targetPos.x - follow.tX * 7 + follow.nX * 2.2, targetPos.y + 2.6, targetPos.z - follow.tZ * 7 + follow.nZ * 2.2);
          tmpLook.set(targetPos.x, targetPos.y + 0.5, targetPos.z);
        } else {
          tmpDesired.set(targetPos.x - follow.tX * 22 + follow.nX * 4, targetPos.y + 12, targetPos.z - follow.tZ * 22 + follow.nZ * 4);
          tmpLook.set(targetPos.x + follow.tX * 4, targetPos.y + 0.8, targetPos.z + follow.tZ * 4);
        }
        const k = 1 - Math.exp(-cameraDt * (view.cameraMode === 'overview' || framingStadium ? 4 : view.cameraMode === 'close' ? 7 : 4.5));
        camPos.lerp(tmpDesired, k);
        lookTarget.lerp(tmpLook, k);
      }
      const targetFov = view.cameraMode === 'close' && !framingStadium ? 32 : 48;
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cameraDt * 4));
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
        const wx = st.group.position.x;
        const wy = st.group.position.y + 3.35;
        const wz = st.group.position.z;
        // En vue rapprochée, une étiquette de 7,6 mètres cachait le personnage.
        // Borner sa taille à l'écran pour pouvoir observer la nouvelle gestuelle.
        const labelDistance = Math.hypot(wx - camera.position.x, wy - camera.position.y, wz - camera.position.z);
        const labelWidth = graphicsLevel === 1
          ? Math.min(7.6, labelDistance * 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, container.clientHeight) * 160) : 7.6;
        st.label.scale.set(labelWidth, labelWidth / 4, 1);
        projCenter.set(wx, wy, wz).project(camera);
        if (projCenter.z > 1 || projCenter.z < -1 || Math.abs(projCenter.x) > 1.06 || Math.abs(projCenter.y) > 1.06) continue;
        projEdge.set(wx + camRight.x * labelWidth / 2, wy + camRight.y * labelWidth / 2, wz + camRight.z * labelWidth / 2).project(camera);
        const hw = Math.abs(projEdge.x - projCenter.x) + 0.008;
        projEdge.set(wx + camUp.x * labelWidth / 8, wy + camUp.y * labelWidth / 8, wz + camUp.z * labelWidth / 8).project(camera);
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

      container.dataset.cameraMode = view.cameraMode || 'follow';
      container.dataset.stadiumFocus = view.stadiumFocus || 'all';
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
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('wheel', onWheel);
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
      renderer.forceContextLoss();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [course, entrants, myTeamId, presentationClock]);

  return <div ref={mountRef} className="live-canvas">
    <div ref={windIndicatorRef} className="live-relative-wind" role="img" aria-label="Vent relatif au biathlète" hidden>
      <svg className="live-relative-wind-sock" viewBox="-52 -52 104 104" aria-hidden="true">
        <g className="live-relative-wind-bearing">
          <path d="M0-12L42-5V5L0 12Z" fill="#f97316" stroke="#fdba74" />
          <path d="M10-10.3L19-8.8V8.8L10 10.3ZM28-7.3L35-6.2V6.2L28 7.3Z" fill="#fff7ed" />
          <ellipse cx="0" cy="0" rx="4" ry="12" fill="#17243b" stroke="#fed7aa" strokeWidth="2" />
        </g>
      </svg>
      <strong className="live-relative-wind-speed" />
    </div>
  </div>;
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
  const leaderTime = rows[0]?.time || 0;
  const gapOf = (r: any) => (typeof r.gap === 'number' ? r.gap : Math.max(0, (r.time || 0) - leaderTime));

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
              <tr><th>#</th><th>{isRelay ? 'Équipe' : 'Athlète'}</th>{!isRelay && <th>Club</th>}<th>Temps</th><th>Écart</th><th>Fautes</th><th className="num">Pts</th></tr>
            </thead>
            <tbody>
              {shown.map((r: any) => (
                <tr key={r.teamId || r.athleteId} className={r.teamId === myTeamId ? 'mine' : ''}>
                  <td>{r.rank}</td>
                  <td><strong>{isRelay ? r.teamName : r.name}</strong></td>
                  {!isRelay && <td>{r.teamName}</td>}
                  <td className="mono">{fmtTime(r.time)}</td>
                  <td className="mono muted">{gapOf(r) > 0 ? fmtGap(gapOf(r)) : '—'}</td>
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
                  <td className="mono muted">{gapOf(mine) > 0 ? fmtGap(gapOf(mine)) : '—'}</td>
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
  const presentationClock = useMemo(() => createRacePresentationClock(), [raceId]);
  const [paused, setPaused] = useState(false);
  const [pauseErr, setPauseErr] = useState('');
  const [race, setRace] = useState<any>(null);
  const [entrants, setEntrants] = useState<any[]>([]);
  const [course, setCourse] = useState<any>(null);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState('');
  const [selectedKey, setSelectedKey] = useState('');
  const [boardOrder, setBoardOrder] = useState<string[]>([]);
  useEffect(() => { setBoardOrder([]); }, [raceId]);
  const [viewTab, setViewTab] = useState<'mine' | 'all'>(myTeamId ? 'mine' : 'all');
  const [cameraMode, setCameraMode] = useState<'follow' | 'close' | 'overview' | 'stadium'>('follow');
  const [stadiumFocus, setStadiumFocus] = useState<'all' | 'range' | 'penalty'>('all');
  const [feed, setFeed] = useState<any[]>([]);
  const [manualEffort, setManualEffort] = useState<Record<string, number>>({});
  const [manualRange, setManualRange] = useState<Record<string, { min: number; max: number }>>({});
  const smallScreenInit = typeof window !== 'undefined' && window.innerWidth <= 1080;
  const [showDetails, setShowDetails] = useState(!smallScreenInit);
  const [showHud, setShowHud] = useState(!smallScreenInit);
  const [showCam, setShowCam] = useState(!smallScreenInit);
  const [showBoard, setShowBoard] = useState(true);
  const [showFeed, setShowFeed] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<'athlete' | 'shooting' | 'camera' | 'board' | 'feed' | 'settings' | 'checkpoints' | null>(null);

  function toggleMobilePanel(panel: typeof mobilePanel) {
    if (panel === 'athlete') { setShowHud(true); setShowDetails(true); }
    if (panel === 'camera') setShowCam(true);
    if (panel === 'shooting') selectCamera('stadium', 'range');
    if (panel === 'board') setShowBoard(true);
    if (panel === 'feed') setShowFeed(true);
    setMobilePanel((current) => current === panel ? null : panel);
  }

  const [effortErr, setEffortErr] = useState('');
  const [shootErr, setShootErr] = useState('');
  const [shootSpeed, setShootSpeed] = useState<Record<string, number | null>>({});
  const [shootSessions, setShootSessions] = useState<Record<string, any>>({});
  const [shootFrame, setShootFrame] = useState(0);
  useEffect(() => {
    const end = Math.max(0, ...Object.values(shootSessions).map((s: any) => s.completedAt || 0));
    if (presentationClock.now() >= end) return;
    const timer = window.setInterval(() => {
      const now = presentationClock.now();
      setShootFrame(now);
      if (now >= end) window.clearInterval(timer);
    }, 70);
    return () => window.clearInterval(timer);
  }, [shootSessions, presentationClock]);
  const [speed, setSpeed] = useState(1);
  const [graphicsLevel, setGraphicsLevel] = useState(() => {
    try { return localStorage.getItem('race-graphics-level') === '0' ? 0 : 1; }
    catch { return 1; }
  });
  const graphicsLevelRef = useRef(graphicsLevel);
  graphicsLevelRef.current = graphicsLevel;
  function changeGraphicsLevel(value: number) {
    if (value !== 0 && value !== 1) return;
    setGraphicsLevel(value);
    try { localStorage.setItem('race-graphics-level', String(value)); } catch { /* Stockage privé indisponible. */ }
  }
  const [speedErr, setSpeedErr] = useState('');
  const [handoff, setHandoff] = useState<any>(null);

  const pauseVersionRef = useRef(-1);
  function updatePauseState(value: boolean, version = 0) {
    if (version < pauseVersionRef.current) return;
    pauseVersionRef.current = version;
    presentationClock.setPaused(value);
    setPaused(value);
  }
  const speedRef = useRef(1);
  const snapshotRef = useRef<any>(null);
  const energiesRef = useRef<Record<string, any>>({});
  const shootSessionsRef = useRef<Record<string, any>>({});
  const processedShootEvRef = useRef<Set<string>>(new Set());
  const viewRef = useRef<any>({ selectedKey: '', cameraMode: 'follow' });
  const socketRef = useRef<any>(null);
  const handoffRef = useRef<any>({ seq: 0 });
  const handoffSeq = useRef(0);
  const handoffExpiresAt = useRef(0);
  const entrantsRef = useRef<Record<string, any>>({});
  const shootBlockRef = useRef<HTMLDivElement>(null);
  const gameIdRef = useRef<string | null>(null);
  const resyncRef = useRef<() => Promise<void>>(async () => {});

  function updatePlaybackSpeed(value: number) {
    const previous = speedRef.current;
    if (previous !== value) {
      const now = presentationClock.now();
      const next = Object.fromEntries(Object.entries(shootSessionsRef.current).map(([key, session]) =>
        [key, retimeShootingSession(session, now, previous, value)]));
      shootSessionsRef.current = next;
      setShootSessions(next);
    }
    speedRef.current = value;
    setSpeed(value);
  }

  useEffect(() => {
    pauseVersionRef.current = -1;
    let cancelled = false;
    const pendingFeed: any[] = [];
    const flushFeed = () => {
      const now = presentationClock.now();
      for (const item of pendingFeed) {
        const session = shootSessionsRef.current[item.k];
        if (session && Math.abs(session.startT - (item.shootStartT ?? -999)) <= 0.2) item.revealAt = session.completedAt;
      }
      if (handoffExpiresAt.current && now >= handoffExpiresAt.current) {
        handoffExpiresAt.current = 0;
        setHandoff(null);
      }
      const ready = pendingFeed.filter((item) => item.revealAt <= now);
      if (!ready.length) return;
      for (let i = pendingFeed.length - 1; i >= 0; i--) {
        if (pendingFeed[i].revealAt <= now) pendingFeed.splice(i, 1);
      }
      setFeed((prev) => [...ready, ...prev].sort((a, b) => b.t - a.t).slice(0, 40));
    };
    const feedTimer = window.setInterval(flushFeed, 50);
    const ingestShootData = (snap: any) => {
      if (!snap) return;
      const now = presentationClock.now();
      const next = { ...shootSessionsRef.current };
      let changed = false;
      const events = Array.isArray(snap.ev) ? snap.ev : [];
      for (const ev of events) {
        if (!ev || ev.type !== 'shoot' || !ev.k) continue;
        const evKey = `${ev.k}:${ev.t}:${ev.stage || ''}:${ev.lap ?? ev.lapIndex ?? ''}:${Array.isArray(ev.hits) ? ev.hits.join('') : ''}`;
        if (processedShootEvRef.current.has(evKey)) continue;
        processedShootEvRef.current.add(evKey);
        if (processedShootEvRef.current.size > 1500) processedShootEvRef.current.clear();
        next[ev.k] = buildShootSessionFromEvent(ev, entrantsRef.current[ev.k], now, speedRef.current, snap.t);
        changed = true;
      }
      const infos = snap.shooting || {};
      const rows = Array.isArray(snap.r) ? snap.r : [];
      for (const row of rows) {
        if (!(row[5] & 1)) continue;
        const info = infos[row[0]];
        if (!info) continue;
        next[row[0]] = buildShootSessionFromSnapshot(row[0], entrantsRef.current[row[0]], info, snap.t || 0, now, speedRef.current);
        changed = true;
      }
      for (const [k, session] of Object.entries(next)) {
        if (now > (session.expiresAt || 0) + 10000) {
          delete next[k];
          changed = true;
        }
      }
      if (changed) {
        shootSessionsRef.current = next;
        setShootSessions(next);
      }
    };
    const loadRace = async (isResync = false) => {
      try {
        const r = await api(`/races/${raceId}`);
        if (cancelled) return;
        if (r.gameId) {
          gameIdRef.current = r.gameId;
          // Rejoindre la room de la partie : indispensable après une reconnexion ou un retour d'arrière-plan.
          socketRef.current?.emit('game:join', { gameId: r.gameId });
        }
        updatePauseState(!!r.liveInfo?.paused, r.liveInfo?.pauseVersion);
        setRace(r);
        const c = r.liveInfo?.course || r.course;
        setCourse(c);
        const ents: any[] = r.liveInfo?.entrants || [];
        setEntrants(ents);
        entrantsRef.current = Object.fromEntries(ents.map((e: any) => [e.key, e]));
        if (r.liveInfo) {
          const rawSnap = r.liveInfo.snap || r.liveInfo.snapshot;
          const initialSpeed = LIVE_SPEEDS.includes(Number(r.liveInfo.speed)) ? Number(r.liveInfo.speed) : 1;
          updatePlaybackSpeed(initialSpeed);
          if (rawSnap) {
            const snap = { ...rawSnap, speed: initialSpeed, paused: !!r.liveInfo.paused, shooting: rawSnap.shooting || {} };
            const prevT = snapshotRef.current?.t;
            // Lors d'une resynchronisation, ne remplace jamais l'état par un instant plus ancien.
            if (!isResync || prevT == null || (snap.t ?? 0) >= prevT) {
              energiesRef.current = snap.energies || {};
              snapshotRef.current = snap;
              setSnapshot(snap);
              ingestShootData(snap);
            }
            const mine = ents.find((e: any) => e.teamId === (myTeamId || r.myTeamId));
            const sorted = [...(snap.r || [])].sort((a: any, b: any) => (a[8] || 999) - (b[8] || 999));
            const firstKey = mine ? mine.key : sorted[0]?.[0];
            if (firstKey) setSelectedKey((prev) => prev || firstKey);
          }
        } else if (r.status === 'finished' || r.results) {
          setFinished(true);
        }
      } catch (e: any) {
        if (!cancelled && !isResync) setError(e.message || 'Impossible de charger la course.');
      }
    };
    resyncRef.current = () => loadRace(true);
    loadRace(false);

    const socket = getSocket(getToken());
    socketRef.current = socket;

    energiesRef.current = {};
    const onEnergies = (payload: any) => {
      if (payload?.raceId !== raceId || payload.t < (snapshotRef.current?.t ?? 0)) return;
      energiesRef.current = payload.energies || {};
      const current = snapshotRef.current;
      if (current) {
        const snap = { ...current, energies: energiesRef.current };
        snapshotRef.current = snap;
        setSnapshot(snap);
      }
    };
    const onTick = (payload: any) => {
      if (!payload || payload.raceId !== raceId) return;
      updatePauseState(!!payload.paused, payload.pauseVersion);
      if (payload.speed && LIVE_SPEEDS.includes(payload.speed) && payload.speed !== speedRef.current) {
        updatePlaybackSpeed(payload.speed);
      }
      const snap = {
        t: payload.t, r: payload.r, ev: payload.ev || [], done: !!payload.done, paused: !!payload.paused,
        splits: payload.splits || {}, checkpoints: payload.checkpoints || {}, shootSpeed: payload.shootSpeed || {},
        energies: energiesRef.current, shooting: payload.shooting || {}, gaps: payload.gaps || {}, gapPoints: payload.gapPoints || {}, wind: payload.wind, timePenalties: payload.timePenalties || {},
        speed: payload.speed || speedRef.current,
      };
      snapshotRef.current = snap;
      setSnapshot(snap);
      ingestShootData(snap);
      if (snap.ev.length) {
        const now = presentationClock.now();
        const items = snap.ev.filter((e: any) => e.type !== 'split').map((e: any, i: number) => ({
          ...e,
          id: `${e.t}-${e.k}-${e.type}-${e.stage || ''}-${i}`,
          name: entrantsRef.current[e.k]?.name || e.fromName || '',
          bib: entrantsRef.current[e.k]?.bib,
          shootStartT: ['shoot', 'penalty', 'rangeExit', 'penaltyEnd'].includes(e.type) ? shootSessionsRef.current[e.k]?.startT : undefined,
          // Le tir est calculé à l'entrée du pas de tir. Attendre la fin
          // de son animation, y compris à vitesse élevée, avant tout bilan.
          revealAt: ['shoot', 'penalty', 'rangeExit', 'penaltyEnd'].includes(e.type)
            ? Math.max(now, shootSessionsRef.current[e.k]?.completedAt || 0)
            : now,
        }));
        pendingFeed.push(...items.reverse());
        flushFeed();
        const ho = [...snap.ev].reverse().find((e: any) => e.type === 'handoff');
        if (ho) {
          const seq = ++handoffSeq.current;
          const payloadHo = { ...ho, seq };
          handoffRef.current = payloadHo;
          setHandoff(payloadHo);
          handoffExpiresAt.current = presentationClock.now() + 4800;
        }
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
    const onShootAck = (p: any) => {
      if (!p) return;
      if (p.ok) setShootErr('');
      else setShootErr(p.error || 'Réglage de tir refusé.');
    };
    const onSpeed = (p: any) => {
      if (!p || p.raceId !== raceId) return;
      if (LIVE_SPEEDS.includes(p.speed)) {
        updatePlaybackSpeed(p.speed);
        setSpeedErr('');
        if (typeof p.paused === 'boolean') {
          updatePauseState(p.paused, p.pauseVersion);
          setPauseErr('');
        }
      }
    };
    const onSpeedAck = (p: any) => {
      if (!p || (p.raceId && p.raceId !== raceId)) return;
      if (p.ok) {
        setSpeedErr('');
        if (LIVE_SPEEDS.includes(p.speed)) {
          updatePlaybackSpeed(p.speed);
        }
        if (typeof p.paused === 'boolean') {
          updatePauseState(p.paused, p.pauseVersion);
          setPauseErr('');
        }
      } else {
        setSpeedErr(p.error || 'Vitesse refusée.');
      }
    };
    const onPause = (payload: any) => {
      if (payload?.raceId !== raceId) return;
      if (payload.ok === false) { setPauseErr(payload.error || 'Pause refusée.'); return; }
      updatePauseState(!!payload.paused, payload.pauseVersion);
      setPauseErr('');
    };
    const rejoin = () => {
      const gid = gameIdRef.current;
      if (!gid) return;
      const s = socketRef.current;
      if (s?.connected) s.emit('game:join', { gameId: gid });
    };
    const onConnect = () => {
      // Reconnexion Socket.IO : la room de partie a été perdue, on la rejoint et on resynchronise.
      rejoin();
      resyncRef.current();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const s = socketRef.current;
      if (s && !s.connected) s.connect();
      rejoin();
      resyncRef.current();
    };
    socket.on('connect', onConnect);
    document.addEventListener('visibilitychange', onVisible);
    socket.on('race:tick', onTick);
    socket.on('race:energies', onEnergies);
    socket.on('race:finished', onFinished);
    socket.on('race:error', onError);
    socket.on('race:effort:ack', onAck);
    socket.on('race:shootSpeed:ack', onShootAck);
    socket.on('race:pause', onPause);
    socket.on('race:pause:ack', onPause);
    socket.on('race:speed', onSpeed);
    socket.on('race:speed:ack', onSpeedAck);
    return () => {
      cancelled = true;
      window.clearInterval(feedTimer);
      handoffExpiresAt.current = 0;
      document.removeEventListener('visibilitychange', onVisible);
      socket.off('connect', onConnect);
      socket.off('race:tick', onTick);
      socket.off('race:energies', onEnergies);
      socket.off('race:finished', onFinished);
      socket.off('race:error', onError);
      socket.off('race:effort:ack', onAck);
      socket.off('race:shootSpeed:ack', onShootAck);
      socket.off('race:pause', onPause);
      socket.off('race:pause:ack', onPause);
      socket.off('race:speed', onSpeed);
      socket.off('race:speed:ack', onSpeedAck);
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
        key: row[0], dist: row[1], speed: row[2], energy: snapshot?.energies?.[row[0]]?.long ?? row[3], effort: row[4], flags: row[5] || 0,
        rangeLeft: row[6] || 0,
        misses: visibleShootingTotal(row[7] || 0, shootSessions[row[0]], 'missesBefore', presentationClock.now()),
        timePenalty: visibleShootingTotal(snapshot?.timePenalties?.[row[0]] || 0, shootSessions[row[0]], 'timePenaltyBefore', presentationClock.now()),
        rank: row[8] || 0, finishTime: row[9] || 0,
        leg: row[10] || 0, started: !!row[11], rangeTotal: row[12] || 0,
        draft: row[13] || 0, draftBy: row[14] || '',
        shortEnergy: snapshot?.energies?.[row[0]]?.short ?? null,
        effortLimit: snapshot?.energies?.[row[0]]?.effortLimit ?? 100,
        meta: entrantByKey[row[0]],
      }))
      .filter((r: any) => r.meta);
  }, [snapshot, entrantByKey, shootSessions, shootFrame, presentationClock]);

  const shootingRows = useMemo(() => liveRows.filter((r: any) => !!(r.flags & 1)), [liveRows]);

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
      const active = legs.find((l) => l.started && !(l.flags & 6)) || legs.find((l) => l.flags & 2) || legs.find((l) => l.started) || legs[0];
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
        dist: active.dist,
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

  viewRef.current = { selectedKey: focusRow?.key || '', cameraMode, stadiumFocus };

  function selectCamera(mode: typeof cameraMode, focus: typeof stadiumFocus = 'all') {
    // Transmettre la commande à la boucle 3D dès le clic, puis synchroniser les boutons.
    viewRef.current = { ...viewRef.current, cameraMode: mode, stadiumFocus: focus };
    setCameraMode(mode);
    setStadiumFocus(focus);
    if (mobilePanel === 'camera') setMobilePanel(null);
  }

  // Bascule automatiquement sur « Tous » si aucun athlète de mon équipe n'est engagé
  useEffect(() => {
    if (viewTab !== 'mine') return;
    if (!board.length) return;
    if (effectiveMyTeamId && board.some((r) => r.meta.teamId === effectiveMyTeamId)) return;
    setViewTab('all');
  }, [board, viewTab, effectiveMyTeamId]);

  const visibleBoard = useMemo(() => {
    const ordered = race?.startMode === 'interval' ? orderChronoBoard(board, boardOrder) : board;
    if (viewTab === 'mine' && effectiveMyTeamId) {
      return ordered.filter((r: any) => r.meta.teamId === effectiveMyTeamId);
    }
    return ordered;
  }, [board, boardOrder, race?.startMode, viewTab, effectiveMyTeamId]);

  function reorderRow(key: string, targetKey: string) {
    setBoardOrder((order) => moveRaceAthlete(orderChronoBoard(board, order).map((r: any) => r.key), key, targetKey));
  }

  function cycleAthlete(direction: number) {
    if (!visibleBoard.length) return;
    setSelectedKey((key) => {
      const current = visibleBoard.findIndex((r: any) => r.key === key || r.key === focusRow?.key);
      return visibleBoard[(Math.max(0, current) + direction + visibleBoard.length) % visibleBoard.length].key;
    });
  }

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
      fatigue: m.fatigue,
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

  function sendShootSpeed(value: number | 'auto') {
    const s = socketRef.current;
    if (!s || !focusId) return;
    setShootErr('');
    s.emit('race:shootSpeed', { raceId, athleteId: focusId, speed: value, reqId: Date.now() });
  }

  function changeShootSpeed(v: number) {
    if (!focusId) return;
    const value = Math.max(1, Math.min(10, Math.round(v))) * 10;
    setShootSpeed((m) => ({ ...m, [focusId]: value }));
    sendShootSpeed(value);
  }

  function autoShootSpeed() {
    if (!focusId) return;
    setShootSpeed((m) => ({ ...m, [focusId]: null }));
    sendShootSpeed('auto');
  }

  // Accès mobile direct au réglage de rapidité de tir : ouvre la fiche et la fait défiler jusqu'au bloc tir.
  function openShootPanel() {
    setShowDetails(true);
    if (window.innerWidth <= 900) setMobilePanel('athlete');
    let tries = 0;
    const focusShoot = () => {
      const el = shootBlockRef.current;
      if (!el) {
        if (tries++ < 12) setTimeout(focusShoot, 40);
        return;
      }
      const card = el.closest('.live-characteristics') as HTMLElement | null;
      if (card) {
        const delta = el.getBoundingClientRect().top - card.getBoundingClientRect().top;
        card.scrollTo({ top: Math.max(0, card.scrollTop + delta - 8), behavior: 'smooth' });
      } else {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      el.querySelector<HTMLInputElement>('input.shoot-slider')?.focus({ preventScroll: true });
    };
    setTimeout(focusShoot, 50);
  }

  function changePause() {
    const nextPaused = !paused;
    setPauseErr('');
    const socket = socketRef.current;
    if (socket?.connected) {
      socket.emit('race:pause', { raceId, paused: nextPaused, reqId: Date.now() });
      return;
    }
    api(`/races/${raceId}/pause`, { method: 'POST', body: { paused: nextPaused } })
      .then((response: any) => {
        updatePauseState(!!response.paused, response.pauseVersion);
      })
      .catch((error: any) => setPauseErr(error.message || 'Pause refusée.'));
  }

  useEffect(() => {
    if (!race || finished || error) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const pauseKey = event.code === 'Space' || event.key === ' ';
      const faster = event.key === '+' || event.code === 'NumpadAdd';
      const slower = event.key === '-' || event.code === 'NumpadSubtract';
      if ((!pauseKey && !faster && !slower) || event.defaultPrevented || event.isComposing
        || event.ctrlKey || event.altKey || event.metaKey || (pauseKey && event.shiftKey)) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      // Éviter le défilement et l'activation du bouton qui aurait le focus.
      event.preventDefault();
      if (event.repeat) return;
      if (pauseKey) changePause();
      else {
        const index = LIVE_SPEEDS.indexOf(speedRef.current);
        const next = index + (faster ? 1 : -1);
        if (next >= 0 && next < LIVE_SPEEDS.length) changeSpeed(LIVE_SPEEDS[next]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, finished, race, error, raceId]);

  function changeSpeed(value: number) {
    if (!LIVE_SPEEDS.includes(value)) return;
    setSpeedErr('');
    const prev = speedRef.current;
    updatePlaybackSpeed(value);
    const s = socketRef.current;
    if (s && s.connected) {
      s.emit('race:speed', { raceId, speed: value, multiplier: value, reqId: Date.now() });
      return;
    }
    // Repli REST si la socket n'est pas disponible.
    api(`/races/${raceId}/speed`, { method: 'POST', body: { speed: value } })
      .then((r: any) => {
        if (LIVE_SPEEDS.includes(r?.speed)) {
          updatePlaybackSpeed(r.speed);
        }
        if (typeof r?.paused === 'boolean') {
          updatePauseState(r.paused, r.pauseVersion);
          setPauseErr('');
        }
      })
      .catch((e: any) => {
        updatePlaybackSpeed(prev);
        setSpeedErr(e.message || 'Vitesse refusée.');
      });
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
  const wind = snapshot?.wind || (course.wind ? describeWind(course.wind) : race.courseInfo?.wind);
  const seg = focusRow ? segmentAt(course, Math.min(focusRow.dist, course.total)) : null;
  const inRange = focusRow ? !!(focusRow.flags & 1) : false;
  const focusWind = focusRow && wind ? relativeWind(wind, inRange
    ? courseHeadings(course).rangeDirection : courseHeadings(course).tangentAt(focusRow.dist)) : null;
  const focusShootInfo = focusRow ? snapshot?.shooting?.[focusRow.key] : null;
  const focusStoredShoot = focusRow ? shootSessions[focusRow.key] : null;
  const focusShootMatches = !!focusStoredShoot
    && (!focusShootInfo || (focusStoredShoot.stage === focusShootInfo.stage && Math.abs((focusStoredShoot.startT ?? -999) - (focusShootInfo.startT ?? 0)) <= 0.2));
  const focusShootSession = focusShootMatches
    && (focusShootInfo || inRange || presentationClock.now() < (focusStoredShoot.expiresAt || 0))
    ? focusStoredShoot
    : null;
  const shootStage = focusShootSession
    ? (focusShootSession.prone ? 'Tir couché' : 'Tir debout')
    : (inRange && seg?.kind === 'range' ? (seg.shoot === 'prone' ? 'Tir couché' : 'Tir debout') : null);
  const currentEffortPct = focusId ? Math.max(30, Math.min(100, Math.round((focusRow?.effort ?? 0.7) * 100))) : 70;
  const rangeState = focusId ? manualRange[focusId] : undefined;
  const sliderMinVal = rangeState?.min ?? Math.max(30, Math.min(85, currentEffortPct - 15));
  const sliderMaxVal = rangeState?.max ?? Math.max(sliderMinVal, Math.min(100, currentEffortPct + 10));
  const sliderVal = focusId ? (manualEffort[focusId] ?? currentEffortPct) : 70;
  const isManual = isPackRace ? !!rangeState : !!(focusId && manualEffort[focusId] !== undefined);
  const draftActive = (focusRow?.draft || 0) > 0.02;
  const draftByMeta = focusRow?.draftBy ? entrantByKey[focusRow.draftBy] : null;
  const focusAspiration = focusRow?.meta?.attrs?.aspiration ?? 50;
  const draftSavingPct = draftActive ? Math.max(1, Math.round((focusRow?.draft || 0) * (0.08 + 0.24 * (focusAspiration / 100)) * draftingWindFactor(focusWind || { head: 0, cross: 0 }) * 100)) : 0;
  const podium = board.slice(0, 3);
  const isIntervalStart = race.startMode === 'interval';
  const focusSplits: any[] = (snapshot?.checkpoints && focusRow ? snapshot.checkpoints[focusRow.key] : null) || [];
  const gapMap: Record<string, number | null> = snapshot?.gaps || {};
  const gapFor = (key: string) => {
    const g = gapMap[key];
    return typeof g === 'number' && g > 0 ? g : null;
  };
  const gapLabel = (key: string) => {
    const point = snapshot?.gapPoints?.[key];
    return point?.finish ? 'arrivée' : point ? `${isRelay ? `R${point.leg + 1} · ` : ''}T${point.lap} · I${point.point}/5` : '';
  };
  const focusGap = focusRow ? gapFor(focusRow.key) : null;
  const podiumLeaderTime = podium[0]?.finishTime || 0;
  const elapsedOfRow = (r: any) => {
    if (r.flags & 2) return r.finishTime || 0;
    if (!r.started) return 0;
    return (isIntervalStart ? Math.max(0, t - (r.meta?.startAt || 0)) : t) + (r.timePenalty || 0);
  };
  const focusElapsed = focusRow ? elapsedOfRow(focusRow) : 0;
  const focusNotStarted = !!focusRow && !focusRow.started;
  const focusInPenalty = !!focusRow && !!(focusRow.flags & 8);
  const progress = raceProgress(course, focusRow);
  const focusLap = progress.lap;
  const focusLapCount = progress.laps;

  const serverShoot = focusRow ? snapshot?.shootSpeed?.[focusRow.key] : null;
  const shootSetting = focusId ? shootSpeed[focusId] : undefined;
  // L'interface affiche dix crans ; le protocole et la simulation gardent
  // leur échelle existante, avec le réglage automatique neutre à 50 (cran 5).
  const shootRapidity = shootSetting === undefined ? serverShoot ?? 50 : shootSetting ?? 50;
  const shootSpeedVal = Math.max(1, Math.min(10, Math.round(shootRapidity / 10)));
  const isShootAuto = shootSetting === undefined ? serverShoot == null : shootSetting === null;

  const effortBlock = focusRow && isMine ? (
    <div className="live-effort live-control-row">
      <div className="live-control-sliders">
        {isPackRace ? <>
          <div className="effort-slider-row">
            <span className="effort-slider-label">Min</span>
            <input type="range" min={30} max={100} step={1} value={sliderMinVal}
              onChange={(e) => changeRangeMin(Number(e.target.value))} className="effort-slider effort-slider-min" aria-label="Effort minimum" />
            <strong className="effort-val">{sliderMinVal}%</strong>
          </div>
          <div className="effort-slider-row">
            <span className="effort-slider-label">Max</span>
            <input type="range" min={30} max={100} step={1} value={sliderMaxVal}
              onChange={(e) => changeRangeMax(Number(e.target.value))} className="effort-slider effort-slider-max" aria-label="Effort maximum" />
            <strong className="effort-val">{sliderMaxVal}%</strong>
          </div>
        </> : <div className="effort-slider-row">
          <span aria-hidden="true">🎚️</span>
          <input type="range" min={30} max={100} step={1} value={sliderVal}
            onChange={(e) => changeEffort(Number(e.target.value))} className="effort-slider" aria-label="Effort" />
          <strong className="effort-val">{sliderVal}%</strong>
        </div>}
      </div>
      <button className="btn btn-sm btn-secondary" onClick={autoEffort} disabled={!isManual} aria-label="Effort automatique" title="Effort automatique">Auto</button>
      {effortErr && <div className="live-effort-err">{effortErr}</div>}
    </div>
  ) : null;

  const shootBlock = focusRow && isMine ? (
    <div className="live-shoot-speed live-control-row" ref={shootBlockRef}>
      <div className="shoot-slider-row live-control-sliders">
        <span aria-hidden="true">🎯</span>
        <input type="range" min={1} max={10} step={1} value={shootSpeedVal}
          onChange={(e) => changeShootSpeed(Number(e.target.value))} className="shoot-slider" aria-label="Rapidité de tir" />
        <strong className="shoot-val">{shootSpeedVal}/10</strong>
      </div>
      <button className="btn btn-sm btn-secondary" onClick={autoShootSpeed} disabled={isShootAuto} aria-label="Tir automatique" title="Tir automatique">Auto</button>
      {shootErr && <div className="live-shoot-err">{shootErr}</div>}
    </div>
  ) : null;

  return (
    <div className="live-overlay" data-mobile-panel={mobilePanel || 'none'}>
      <div className="live-top">
        <div className="live-top-left">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>← Quitter</button>
          <span className="live-event">
            {RACE_ICONS[race.type]} {race.typeName} — {race.eventName}
          </span>
          {finished ? <span className="tag tag-green">Terminée</span> : paused ? <span className="tag" role="status">⏸ En pause</span> : <span className="live-badge">● EN DIRECT</span>}
          <span className="live-clock mono">⏱ {fmtTime(t)}</span>
          {!finished && <button type="button" className={`live-mobile-only live-mobile-pause live-speed-btn ${paused ? 'active' : ''}`}
            onClick={changePause} aria-pressed={paused} aria-label={paused ? 'Reprendre la course' : 'Mettre la course en pause'}
            aria-keyshortcuts="Space" title={paused ? 'Reprendre la course (Espace)' : 'Mettre la course en pause (Espace)'}>{paused ? '▶' : '⏸'}</button>}

        </div>
        <div className="live-top-right">
          <label className="live-graphics-setting">
            Graphismes
            <select aria-label="Niveau de graphismes" value={graphicsLevel} onChange={(e) => changeGraphicsLevel(Number(e.target.value))}>
              <option value={0}>0 · Classiques</option>
              <option value={1}>1 · Athlètes animés</option>
              <option value={2} disabled>2 · Modèles GLB (à venir)</option>
            </select>
          </label>
          {!finished && (
            <div className="live-speed-controls" role="group" aria-label="Vitesse de diffusion de la course">
              <button type="button" className={`live-speed-btn ${paused ? 'active' : ''}`}
                onClick={changePause} aria-pressed={paused}
                aria-keyshortcuts="Space" title={paused ? 'Reprendre la course pour tous les spectateurs (Espace)' : 'Mettre la course en pause pour tous les spectateurs (Espace)'}>
                {paused ? '▶ Reprendre' : '⏸ Pause'}
              </button>
              <span className="live-speed-caption" title="Vitesse de diffusion de la course (+ / −)">⏩</span>
              {LIVE_SPEEDS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`live-speed-btn ${speed === v ? 'active' : ''}`}
                  onClick={() => changeSpeed(v)}
                  aria-pressed={speed === v}
                  title={`Vitesse ×${v}`}
                >
                  ×{v}
                </button>
              ))}
            </div>
          )}
          {pauseErr && <span className="live-speed-err" role="alert">{pauseErr}</span>}
          {speedErr && <span className="live-speed-err" role="alert">{speedErr}</span>}
          {course.layout?.source && (
            <a className="live-weather" href={course.layout.source} target="_blank" rel="noopener noreferrer"
              title={`Tracé simplifié et adapté au jeu · ${course.layout.variant}${course.layout.page ? ` · page ${course.layout.page}` : ''}`}>
              🗺 Plan du circuit ↗
            </a>
          )}
          <span className="live-weather" title="Conditions météo">🌡️ {race.courseInfo?.temp} °C</span>
          <span className="live-weather" title="Qualité de la neige">❄️ {race.courseInfo?.snow}</span>
          {wind && (
            <span className="live-weather live-wind" title="Direction de provenance du vent sur le circuit">
              <i className="wind-arrow" style={{ transform: `rotate(${wind.dir}deg)` }}>↑</i>
              {wind.label} {Number(wind.speed).toFixed(1)} m/s
            </span>
          )}
        </div>
      </div>

      {pauseErr && <div className="live-mobile-only live-mobile-error" role="alert">{pauseErr}</div>}

      <div className="live-main">
        <div className="live-stage">
          <RaceScene
            course={course}
            entrants={entrants}
            myTeamId={effectiveMyTeamId}
            snapshotRef={snapshotRef}
            viewRef={viewRef}
            handoffRef={handoffRef}
            shootSessionsRef={shootSessionsRef}
            presentationClock={presentationClock}
            playbackSpeedRef={speedRef}
            graphicsLevelRef={graphicsLevelRef}
            onSelect={setSelectedKey}
            onCycle={cycleAthlete}
          />

          {!finished && (
            <ShootingPanel
              mobileOpen={mobilePanel === 'shooting'}
              onMobileClose={() => setMobilePanel(null)}
              rows={shootingRows}
              snapshot={snapshot}
              sessions={shootSessions}
              presentationClock={presentationClock}
              focusKey={focusRow?.key || ''}
              myTeamId={effectiveMyTeamId}
              onSelect={(key: string) => setSelectedKey(key)}
            />
          )}

          {progress.finalKilometre && (
            <div className="live-final-km" role="status">
              <strong>🏁 {Math.ceil(progress.remaining)} m</strong>
              <span>{isRelay && (focusRow?.meta?.leg || 0) < (course.legs || 4) - 1 ? 'avant le passage de relais' : 'avant l’arrivée'}</span>
            </div>
          )}

          {isRelay && handoff && (
            <div className="live-handoff-banner" role="status" aria-live="polite">
              <span className="live-handoff-icon">🤝</span>
              <div className="live-handoff-text">
                <strong>Passage de relais · {handoff.teamName || handoff.meta?.teamName || ''}</strong>
                <span>
                  {shortName(handoff.fromName || '')} → {shortName(handoff.toName || '')}
                  {' '}· relais {(handoff.leg ?? 0) + 1}/4 terminé
                  {handoff.nextLeg != null ? `, ${shortName(handoff.toName || '')} s’élance pour le relais ${handoff.nextLeg + 1}/4` : ''}
                </span>
              </div>
            </div>
          )}

          <div className="live-left-stack">
            {/* HUD athlète sélectionné */}
            {focusRow && (
              <div className={`live-hud ${showHud ? '' : 'collapsed'}`}>
                <div className="live-hud-name">
                  <span className="live-dot" style={{ background: colorForTeam(focusRow.meta.teamId, effectiveMyTeamId) }} />
                  <strong>{isRelay ? focusRow.meta.teamName : focusRow.meta.name}</strong>
                  <span className="muted small">
                    {isRelay
                      ? `${shortName(focusRow.meta.name)} · relais ${focusRow.meta.leg + 1}/4${focusRow.legs?.find((l: any) => l.meta.leg === focusRow.meta.leg + 1) ? ` → ${shortName(focusRow.legs.find((l: any) => l.meta.leg === focusRow.meta.leg + 1).meta.name)}` : ' (dernier relais)'}`
                      : focusRow.meta.teamName}
                  </span>
                  <button
                    className="live-hud-btn live-shoot-btn"
                    onClick={openShootPanel}
                    title="Régler la rapidité de tir"
                  >
                    🎯 Tir
                  </button>
                  <button
                    className="live-hud-btn"
                    onClick={() => setShowDetails((v) => !v)}
                    title="Afficher ou masquer la fiche athlète et le curseur d’effort"
                  >
                    📊 {showDetails ? 'Masquer' : 'Fiche'}
                  </button>
                  <button
                    className="live-hud-btn"
                    onClick={() => setShowHud((v) => !v)}
                    title={showHud ? 'Réduire le panneau athlète' : 'Afficher le panneau athlète'}
                  >
                    {showHud ? 'Réduire' : 'Afficher'}
                  </button>
                </div>
                {showHud && (
                  <>
                    <div className="live-hud-sub">
                      <span>
                        #{focusRow.rank || '–'}
                        {focusGap ? ` · ${gapLabel(focusRow.key)} : ${fmtGap(focusGap)}` : gapMap[focusRow.key] === 0 ? ` · ${gapLabel(focusRow.key)} : meilleur temps` : ''}
                        {' '}· {focusNotStarted && isIntervalStart
                          ? `Départ dans ${Math.max(0, Math.ceil((focusRow.meta.startAt || 0) - t))} s`
                          : `⏱ ${fmtTime(focusElapsed)}`}
                        {' '}· {(progress.distance / 1000).toFixed(2)} km / {(progress.length / 1000).toFixed(1)} km · Tour {focusLap}/{focusLapCount}
                      </span>
                      <span>
                        📐 Pente {seg ? `${Math.round(seg.grad) > 0 ? '+' : ''}${Math.round(seg.grad)} %` : '—'} · {KIND_LABEL[seg?.kind] || ''}
                      </span>
                    </div>
                    <div className="live-hud-bars">
                      {isMine && focusRow.energy != null && focusRow.shortEnergy != null && <>
                        <span className="live-hud-bar" title="Réserve longue : économisée en descente, avec récupération selon la pente et l’effort."><em>Énergie longue</em><Bar value={focusRow.energy} color={energyColor(focusRow.energy)} height={7} /><b>{Math.round(focusRow.energy)}%</b></span>
                        <span className="live-hud-bar" title="Réserve courte : recharge sous 70 % d’effort sur le plat, seuil relevé en descente, coût renforcé en montée. Recharge plus lente sous 50 %, rapide pendant le tir."><em>Énergie courte</em><Bar value={focusRow.shortEnergy} color={energyColor(focusRow.shortEnergy)} height={7} /><b>{Math.round(focusRow.shortEnergy)}%</b></span>
                        {focusRow.effortLimit === 50 && <span className="muted small" role="status">Réserve courte épuisée : effort limité à 50 %.</span>}
                      </>}
                      <span className="live-hud-bar"><em>Vitesse</em><strong>{Math.round(focusRow.speed * 3.6)} km/h</strong></span>
                      <span className="live-hud-bar"><em>Effort</em><strong>{Math.round((focusRow.effort ?? 0.7) * 100)}%</strong></span>
                      <span className="live-hud-bar"><em>Tir</em><strong>{isShootAuto ? 'Auto' : `${shootSpeedVal}/10`}</strong></span>
                      <span className="live-hud-bar"><em>Fautes</em><strong>{focusRow.misses}</strong></span>
                      {focusRow.timePenalty > 0 && <span className="live-hud-bar"><em>Pénalité</em><strong>+{focusRow.timePenalty} s</strong></span>}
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
                      <div className="live-shoot-alert live-shoot-sim-box">
                        <div className="live-shoot-sim-head">
                          <span>🎯 {shootStage} — {focusRow.meta.name}</span>
                          <span className="live-shoot-sim-status">
                            {focusShootSession && shootProgress(focusShootSession, presentationClock.now()).done ? 'Tir terminé' : 'Tir en cours'}
                          </span>
                        </div>
                        {focusShootSession ? (
                          <ShootingSim session={focusShootSession} presentationClock={presentationClock} />
                        ) : (
                          <div className="muted tiny">Préparation du pas de tir…</div>
                        )}
                      </div>
                    )}
                    {focusInPenalty && (
                      <div className="live-shoot-alert live-penalty-alert">
                        🟠 Boucle de pénalité — {Math.max(0, focusRow.rangeLeft).toFixed(0)} m restants
                      </div>
                    )}
                    {focusSplits.length > 0 && (
                      <div className="live-last-split">
                        ⏱ Dernier passage : inter {focusSplits[focusSplits.length - 1].point}/5 · tour {focusSplits[focusSplits.length - 1].lap}/{focusSplits[focusSplits.length - 1].laps}{' '}
                        en <strong>{fmtTime(focusSplits[focusSplits.length - 1].elapsed)}</strong>
                        {focusSplits[focusSplits.length - 1].rank ? ` (#${focusSplits[focusSplits.length - 1].rank})` : ''}
                        {focusSplits[focusSplits.length - 1].gap > 0 ? ` · ${fmtGap(focusSplits[focusSplits.length - 1].gap)}` : ''}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Fiche athlète et curseurs */}
            {showDetails && selectedAthlete && (
              <div className="live-characteristics">
                <div className="live-char-head">
                  <span>📊 Fiche athlète · {focusRow?.meta?.teamName}</span>
                  <button className="icon-btn" onClick={() => { setShowDetails(false); setMobilePanel(null); }} aria-label="Fermer la fiche">✕</button>
                </div>
                <AthleteDetail
                  a={selectedAthlete}
                  showHidden={isMine}
                  raceMode
                  extra={(
                    <>
                      {effortBlock}
                      {shootBlock}
                    </>
                  )}
                />
              </div>
            )}
          </div>

          {/* Caméra */}
          <div className={`live-cam-toggle ${showCam ? 'open' : 'collapsed'}`}>
            <button
              className="live-cam-btn"
              onClick={() => { setShowCam((v) => !v); if (mobilePanel === 'camera') setMobilePanel(null); }}
              title={showCam ? 'Masquer les caméras' : 'Afficher les caméras'}
              aria-label="Caméras"
            >
              🎥
            </button>
            {showCam && (
              <>
                <button className={`seg-btn ${cameraMode === 'follow' ? 'active' : ''}`} onClick={() => selectCamera('follow')} title="Caméra poursuite classique">🎥 Poursuite</button>
                <button className={`seg-btn ${cameraMode === 'close' ? 'active' : ''}`} onClick={() => selectCamera('close')} title="Caméra rapprochée sur l’athlète sélectionné">🔍 Rapprochée</button>
                <button className={`seg-btn ${cameraMode === 'stadium' ? 'active' : ''}`} onClick={() => selectCamera('stadium')} title="Voir les pas de tir et la boucle de pénalité">🎯 Stade</button>
                <button className={`seg-btn ${cameraMode === 'overview' ? 'active' : ''}`} onClick={() => selectCamera('overview')} title="Vue d’ensemble du parcours">🗺️ Vue globale</button>
              </>
            )}
          </div>

          {cameraMode === 'stadium' && (
            <div className="live-stadium-nav" role="group" aria-label="Cadrage du stade">
              <button type="button" className={`seg-btn ${stadiumFocus === 'all' ? 'active' : ''}`} aria-pressed={stadiumFocus === 'all'} onClick={() => selectCamera('stadium', 'all')}>Stade</button>
              <button type="button" className={`seg-btn ${stadiumFocus === 'range' ? 'active' : ''}`} aria-pressed={stadiumFocus === 'range'} onClick={() => selectCamera('stadium', 'range')}>🎯 Pas de tir</button>
              {course.penalty?.mode === 'loop' && <button type="button" className={`seg-btn ${stadiumFocus === 'penalty' ? 'active' : ''}`} aria-pressed={stadiumFocus === 'penalty'} onClick={() => selectCamera('stadium', 'penalty')}>🟠 Pénalité</button>}
            </div>
          )}

          {/* Fin de course */}
          {finished && (
            <div className="live-finished">
              <h3>🏁 Course terminée !</h3>
              <div className="live-podium">
                {podium.map((p: any, i: number) => {
                  const podiumGap = i > 0 ? Math.max(0, (p.finishTime || 0) - podiumLeaderTime) : 0;
                  return (
                    <div key={p.teamId + '-' + i} className={`live-podium-row podium-${i + 1}`}>
                      <span className="live-podium-rank">{['🥇', '🥈', '🥉'][i]}</span>
                      <span className="live-podium-name">
                        <strong>{isRelay ? p.teamName : p.meta.name}</strong>
                        {!isRelay && <small>{p.meta.teamName}</small>}
                      </span>
                      <span className="mono live-podium-time">
                        {fmtTime(p.finishTime)}
                        {podiumGap > 0 && <small className="podium-gap"> {fmtGap(podiumGap)}</small>}
                      </span>
                    </div>
                  );
                })}
              </div>
              <button className="btn btn-primary" onClick={onSeeResult || onClose}>Fermer et voir le résultat complet</button>
            </div>
          )}
        </div>

        <aside className={`live-panel ${showBoard ? '' : 'board-hidden'}`}>
          <CheckpointPanel course={course} checkpoints={snapshot?.checkpoints} entrants={entrantByKey}
            selectedKey={focusRow?.key} onSelect={setSelectedKey} mobileOpen={mobilePanel === 'checkpoints'} onClose={() => setMobilePanel(null)} />
          <div className="live-panel-head">
            <div className="live-panel-head-row">
              <strong className="live-panel-title" title="Écarts mesurés aux cinq intermédiaires de chaque boucle">🏁 {isIntervalStart ? 'Ordre de départ · places aux pointages' : 'Classement · écarts aux pointages'}</strong>
              <button
                className="icon-btn live-panel-toggle"
                onClick={() => { setShowBoard((v) => !v); if (mobilePanel === 'board') setMobilePanel(null); }}
                title={showBoard ? 'Masquer le classement' : 'Afficher le classement'}
                aria-label={showBoard ? 'Masquer le classement' : 'Afficher le classement'}
              >
                {showBoard ? '▾' : '▸'}
              </button>
            </div>
            {showBoard && (
              <>
                <div className="seg live-tabs">
                  <button className={`seg-btn ${viewTab === 'mine' ? 'active' : ''}`} onClick={() => setViewTab('mine')}>
                    Mes athlètes{effectiveMyTeamId ? ` (${board.filter((r) => r.meta.teamId === effectiveMyTeamId).length})` : ''}
                  </button>
                  <button className={`seg-btn ${viewTab === 'all' ? 'active' : ''}`} onClick={() => setViewTab('all')}>
                    Tous ({board.length})
                  </button>
                </div>
                <div className={`live-board-cols ${isIntervalStart ? 'chrono' : ''}`}>
                  <span>#</span><span></span><span>{isRelay ? 'Équipe' : 'Athlète'}</span><span>État</span><span title="Énergie longue / énergie courte">Én. L/C</span><span>F.</span>
                </div>
              </>
            )}
          </div>
          {showBoard && (
            <div className="live-board">
              {visibleBoard.length === 0 && (
                <div className="empty">
                  {viewTab === 'mine' ? 'Aucun athlète de votre équipe dans cette course.' : 'Aucun partant.'}
                </div>
              )}
              {visibleBoard.map((r: any, rowIndex: number) => {
                const mine = r.meta.teamId === effectiveMyTeamId;
                const selected = focusRow?.key === r.key || (isRelay && focusRow?.teamId === r.meta.teamId);
                const inR = !!(r.flags & 1);
                const inPen = !!(r.flags & 8);
                const elapsed = elapsedOfRow(r);
                const rowGap = gapFor(r.key);
                return (
                  <div key={r.teamId || r.key} className={`live-board-entry ${isIntervalStart ? 'reorderable' : ''}`}>
                    <button
                      data-key={r.meta?.key || r.key}
                      data-rank={r.rank || 0}
                      className={`live-row ${selected ? 'selected' : ''} ${mine ? 'mine' : ''} ${inPen ? 'in-penalty' : ''}`}
                      onClick={() => selectRow(r)}
                    >
                      <span className="live-rank">{r.rank || '–'}</span>
                      <span className="live-dot" style={{ background: colorForTeam(r.meta.teamId, effectiveMyTeamId) }} />
                      <span className="live-name">
                        <strong>{isRelay ? r.meta.teamName : r.meta.name}</strong>
                        <small>
                          {isRelay
                            ? `${shortName(r.meta.name)} · relais ${r.meta.leg + 1}/4${r.legs?.find((l: any) => l.meta.leg === r.meta.leg + 1) ? ` · prochain : ${shortName(r.legs.find((l: any) => l.meta.leg === r.meta.leg + 1).meta.name)}` : ' · dernier relais'}`
                            : r.meta.teamName}
                          {isIntervalStart && r.started && !(r.flags & 2) ? ` · ⏱ ${fmtTime(elapsed)}` : ''}
                          {rowGap ? ` · ${gapLabel(r.key)} : ${fmtGap(rowGap)}` : (gapMap[r.key] === 0 ? ` · ${gapLabel(r.key)} : meilleur temps` : '')}
                        </small>
                      </span>
                      <span className="live-state">
                        {inR ? (
                          <span className="shoot-badge">🎯 Tir</span>
                        ) : inPen ? (
                          <span className="pen-badge">🟠 {Math.max(0, r.rangeLeft).toFixed(0)} m</span>
                        ) : r.flags & 2 ? (
                          <span className="done-badge">{fmtTime(r.finishTime)}</span>
                        ) : !r.started ? (
                          isIntervalStart
                            ? <span className="muted tiny">Départ {Math.max(0, Math.ceil((r.meta.startAt || 0) - t))}s</span>
                            : <span className="muted tiny">—</span>
                        ) : (
                          <span className="live-speed">
                            {Math.round(r.speed * 3.6)} km/h{r.draft > 0.05 ? <span className="draft-mini" title="Aspiration active : dans les skis d’un skieur devant"> 💨</span> : null}
                          </span>
                        )}
                      </span>
                      {r.meta.teamId === effectiveMyTeamId && r.energy != null && r.shortEnergy != null ? <span className="live-energy" title={`Longue : ${Math.round(r.energy)} % · Courte : ${Math.round(r.shortEnergy)} %`}>
                        <Bar value={r.energy} color={energyColor(r.energy)} height={3} />
                        <Bar value={r.shortEnergy} color={energyColor(r.shortEnergy)} height={3} />
                      </span> : <span className="muted tiny" title="Énergies privées">—</span>}
                      <span className="live-miss">{r.misses > 0 ? `${r.misses}` : '·'}</span>
                    </button>
                    {isIntervalStart && <div className="live-row-order">
                      <button className="icon-btn" aria-label={`Monter ${r.meta.name}`} title="Monter dans la liste"
                        disabled={rowIndex === 0} onClick={() => reorderRow(r.key, visibleBoard[rowIndex - 1].key)}>↑</button>
                      <button className="icon-btn" aria-label={`Descendre ${r.meta.name}`} title="Descendre dans la liste"
                        disabled={rowIndex === visibleBoard.length - 1} onClick={() => reorderRow(r.key, visibleBoard[rowIndex + 1].key)}>↓</button>
                    </div>}
                  </div>
                );
              })}
            </div>
          )}

          <div className={`live-feed ${showFeed ? '' : 'collapsed'}`}>
            <div className="live-feed-title">
              <span>📣 Fil de la course</span>
              <button
                className="icon-btn live-panel-toggle"
                onClick={() => { setShowFeed((v) => !v); if (mobilePanel === 'feed') setMobilePanel(null); }}
                title={showFeed ? 'Masquer le fil de la course' : 'Afficher le fil de la course'}
                aria-label={showFeed ? 'Masquer le fil de la course' : 'Afficher le fil de la course'}
              >
                {showFeed ? '▾' : '▸'}
              </button>
            </div>
            {showFeed && (
              <div className="live-feed-list">
                {feed.length === 0 && <div className="muted small live-feed-empty">Les tirs, temps intermédiaires et arrivées apparaîtront ici en temps réel.</div>}
                {feed.map((e: any) => (
                  <div key={e.id} className={`feed-item feed-${e.type}`}>
                    <span className="feed-time mono">{fmtTime(e.t)}</span>
                    {e.type === 'start' && (
                      <span className="feed-text">🚩 <strong>{shortName(e.name)}</strong> s’élance</span>
                    )}
                    {e.type === 'checkpoint' && (
                      <span className="feed-text">
                        ⏱ <strong>{shortName(e.name)}</strong> — tour {e.lap}/{e.laps} · inter {e.point}/5 :{' '}
                        <strong className="mono">{fmtTime(e.elapsed)}</strong>{' '}
                        {e.rank ? <span className="split-rank">#{e.rank}</span> : null}{' '}
                        <span className="muted">({Math.round(e.dist)} m{e.gap > 0 ? ` · ${fmtGap(e.gap)}` : ''})</span>
                      </span>
                    )}
                    {e.type === 'shoot' && (
                      <span className="feed-text">
                        <strong>{shortName(e.name)}</strong> — {e.stage === 'prone' ? 'couché' : 'debout'}{' '}
                        <span className="shot-dots">
                          {e.hits?.map((h: number, i: number) => <i key={i} className={h ? 'hit' : 'miss'} />)}
                        </span>{' '}
                        {e.misses > 0 ? (
                          e.penMode === 'loop' ? (
                            <span className="neg">{e.misses} faute{e.misses > 1 ? 's' : ''} → {e.misses} boucle{e.misses > 1 ? 's' : ''} de {e.pen} m</span>
                          ) : (
                            <span className="neg">{e.misses} faute{e.misses > 1 ? 's' : ''} (+{Math.round(e.misses * e.pen)} s)</span>
                          )
                        ) : <span className="ok-text">5/5</span>}
                        {e.sparesUsed > 0 && <span className="muted"> · {e.sparesUsed} pioche{e.sparesUsed > 1 ? 's' : ''}</span>}
                      </span>
                    )}
                    {e.type === 'penalty' && (
                      <span className="feed-text">
                        🟠 <strong>{shortName(e.name)}</strong> — {e.loops} boucle{e.loops > 1 ? 's' : ''} de pénalité ({e.distance} m)
                      </span>
                    )}
                    {e.type === 'penaltyEnd' && (
                      <span className="feed-text">✅ <strong>{shortName(e.name)}</strong> repart du pas de tir</span>
                    )}
                    {e.type === 'rangeEnter' && (
                      <span className="feed-text feed-range-in">
                        🟢 <strong>{shortName(e.name)}</strong> entre sur le pas de tir · {e.stage === 'prone' ? 'couché' : 'debout'}
                        {Number.isFinite(e.lap) ? ` (tour ${e.lap + 1})` : ''}
                      </span>
                    )}
                    {e.type === 'rangeExit' && (
                      <span className="feed-text feed-range-out">
                        🟠 <strong>{shortName(e.name)}</strong> sort du pas de tir
                        {e.afterPenalty ? ' après sa boucle de pénalité' : e.misses > 0 ? ` · ${e.misses} faute${e.misses > 1 ? 's' : ''}` : ' · 5/5'}
                        {Number.isFinite(e.lap) ? ` (tour ${e.lap + 1})` : ''}
                      </span>
                    )}
                    {e.type === 'finish' && (
                      <span className="feed-text">🏁 <strong>{shortName(e.name)}</strong> termine en {fmtTime(e.time)}</span>
                    )}
                    {e.type === 'handoff' && (
                      <span className="feed-text feed-handoff-text">
                        🤝 <strong>{e.teamName || shortName(e.fromName || e.name || '')}</strong> — passage de relais :{' '}
                        <strong>{shortName(e.fromName || e.name || '')}</strong> → <strong>{shortName(e.toName || '')}</strong>{' '}
                        <span className="muted">(relais {(e.leg ?? 0) + 1}/4 terminé{e.nextLeg != null ? `, relais ${e.nextLeg + 1} lancé` : ''})</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
      <nav className="live-mobile-tools" aria-label="Panneaux de la course">
        {([
          ['athlete', '👤', 'Athlète et efforts'],
          ['shooting', '🎯', 'Tirs en direct'],
          ['camera', '🎥', 'Caméras'],
          ['board', '🏁', 'Classement'],
          ['checkpoints', '⏱️', 'Classements aux intermédiaires'],
          ['feed', '📣', 'Fil de la course'],
          ['settings', '⚙️', 'Vitesse, graphismes et météo'],
        ] as const).map(([panel, icon, label]) => (
          <button key={panel} type="button" className={mobilePanel === panel ? 'active' : ''}
            onClick={() => toggleMobilePanel(panel)} aria-label={label} title={label} aria-expanded={mobilePanel === panel}>
            <span aria-hidden="true">{icon}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
