export function euro(n: number | undefined | null): string {
  if (n === undefined || n === null) return '—';
  const neg = n < 0;
  const s = Math.abs(Math.round(n)).toLocaleString('fr-FR');
  return `${neg ? '-' : ''}${s} €`;
}

export function euroShort(n: number | undefined | null): string {
  if (n === undefined || n === null) return '—';
  const abs = Math.abs(n);
  if (abs >= 1000000) return `${(n / 1000000).toFixed(2).replace('.', ',')} M€`;
  if (abs >= 1000) return `${Math.round(n / 1000).toLocaleString('fr-FR')} k€`;
  return `${Math.round(n)} €`;
}

export function fmtTime(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function fmtGap(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !isFinite(sec)) return '—';
  const raw = Math.max(0, Number(sec));
  if (raw <= 0) return '—';
  const s = Math.max(1, Math.round(raw));
  if (s < 60) return `+${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `+${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `+${m}:${String(r).padStart(2, '0')}`;
}

export const RACE_ICONS: Record<string, string> = {
  sprint: '⚡',
  pursuit: '🏃',
  individual: '🎯',
  mass: '🔥',
  relay: '🤝',
};

export const RACE_NAMES: Record<string, string> = {
  sprint: 'Sprint',
  pursuit: 'Poursuite',
  individual: 'Individuel',
  mass: 'Mass Start',
  relay: 'Relais',
};

export const TACTICS = [
  { key: 'cautious', label: 'Prudent', desc: 'Rythme économe : moins de vitesse, moins de fatigue.' },
  { key: 'balanced', label: 'Équilibré', desc: 'Gestion standard de l’effort.' },
  { key: 'aggressive', label: 'Offensif', desc: 'Rythme élevé : plus rapide, mais énergie dépensée plus vite.' },
];

export const PHASE_LABEL: Record<string, string> = {
  preseason: 'Pré-saison',
  season: 'Saison en cours',
  offseason: 'Intersaison',
};

export const INTENSITY_LABEL = ['Léger', 'Normal', 'Intense'];

export const TACTIC_LABEL: Record<string, string> = { cautious: 'Prudent', balanced: 'Équilibré', aggressive: 'Offensif' };

export const ATTR_KEYS = [
  'sprint', 'endurance', 'speed', 'power', 'aspiration', 'mental', 'recovery',
  'pronePrecision', 'standingPrecision', 'proneSpeed', 'standingSpeed',
];

export function attrColor(v: number): string {
  if (v >= 75) return '#34d399';
  if (v >= 60) return '#a3e635';
  if (v >= 48) return '#fbbf24';
  if (v >= 36) return '#fb923c';
  return '#f87171';
}

export function overallColor(v: number): string {
  if (v >= 72) return '#34d399';
  if (v >= 62) return '#a3e635';
  if (v >= 52) return '#fbbf24';
  if (v >= 42) return '#fb923c';
  return '#94a3b8';
}

export function relTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'à l’instant';
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(ts).toLocaleDateString('fr-FR');
}

export function segmentAt(course: any, dist: number): any {
  const segs = course?.segments || [];
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = segs[mid];
    if (dist < s.start + s.len) hi = mid;
    else lo = mid + 1;
  }
  return segs[lo];
}

export function eloColor(v: number): string {
  return overallColor(v);
}

export function traitSummary(labels: any[] | undefined): string {
  if (!labels || !labels.length) return '';
  return labels.map((t) => `${t.icon || ''} ${t.name || t}`).join(' · ');
}
