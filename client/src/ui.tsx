import { createPortal } from 'react-dom';
import React, { createContext, useContext, useEffect } from 'react';
import { stateColor, overallColor, overallColor as oc } from './util';

export const MetaCtx = createContext<any>(null);
export const useMeta = () => useContext(MetaCtx);

export function Bar({ value, max = 100, color, height = 8, className = '' }: { value: number; max?: number; color?: string; height?: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`bar ${className}`} style={{ height }}>
      <div className="bar-fill" style={{ width: `${pct}%`, background: color || '#38bdf8' }} />
    </div>
  );
}

export function OverallBadge({ value, small = false }: { value: number; small?: boolean }) {
  return (
    <span className={`overall ${small ? 'overall-sm' : ''}`} style={{ background: oc(value), color: '#08111f' }}>
      {Math.round(value)}
    </span>
  );
}

export function Loading({ text = 'Chargement…' }: { text?: string }) {
  return (
    <div className="loading">
      <div className="spinner" />
      <span>{text}</span>
    </div>
  );
}

export function Modal({ title, onClose, children, wide = false, footer }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>, document.body
  );
}

export function Tag({ children, color = 'slate' }: { children: React.ReactNode; color?: string }) {
  return <span className={`tag tag-${color}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    pending: ['À venir', 'slate'],
    live: ['● En direct', 'red'],
    finished: ['Terminée', 'green'],
    offseason: ['Intersaison', 'amber'],
    preseason: ['Pré-saison', 'blue'],
    season: ['Saison', 'green'],
  };
  const [label, color] = map[status] || [status, 'slate'];
  return <Tag color={color}>{label}</Tag>;
}

export function StatBar({ label, value, max = 100, color, suffix, note }: { label: string; value: number; max?: number; color?: string; suffix?: string; note?: string }) {
  return (
    <div className="statbar">
      <div className="statbar-top">
        <span>{label}</span>
        <strong style={{ color: color || stateColor((value / max) * 100) }}>{Math.round(value * 10) / 10}{suffix || ''}</strong>
      </div>
      <Bar value={value} max={max} color={color || stateColor((value / max) * 100)} height={7} />
      {note && <div className="statbar-note">{note}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
