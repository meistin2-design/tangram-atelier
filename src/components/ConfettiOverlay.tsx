import React, { useMemo } from 'react';

interface ConfettiOverlayProps {
  active: boolean;
}

const COLORS = [
  '#D96B52',
  '#2F6F7E',
  '#E2A83B',
  '#5B8C5A',
  '#8B5E83',
  '#455A8A',
  '#C97A40',
];

export const ConfettiOverlay: React.FC<ConfettiOverlayProps> = ({ active }) => {
  const pieces = useMemo(() => {
    return Array.from({ length: 42 }, (_, idx) => {
      const seed = (idx + 1) * 9301 + 49297;
      const r1 = ((seed * 17) % 1000) / 1000;
      const r2 = ((seed * 31) % 1000) / 1000;
      const r3 = ((seed * 47) % 1000) / 1000;
      const isTriangle = idx % 2 === 0;
      return {
        id: idx,
        left: `${Math.round(r1 * 96 + 2)}%`,
        tx: `${Math.round((r2 - 0.5) * 160)}px`,
        rot: `${Math.round(320 + r3 * 460)}deg`,
        dur: `${(1.8 + r2 * 1.1).toFixed(2)}s`,
        delay: `${(r3 * 0.45).toFixed(2)}s`,
        size: Math.round(9 + r1 * 8),
        color: COLORS[idx % COLORS.length],
        isTriangle,
      };
    });
  }, []);

  if (!active) return null;

  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-50" aria-hidden="true">
      {pieces.map((p) => (
        <div
          key={p.id}
          className="confetti-piece"
          style={
            {
              left: p.left,
              width: p.isTriangle ? 0 : `${p.size}px`,
              height: p.isTriangle ? 0 : `${Math.round(p.size * 0.65)}px`,
              backgroundColor: p.isTriangle ? 'transparent' : p.color,
              borderLeft: p.isTriangle ? `${p.size / 2}px solid transparent` : undefined,
              borderRight: p.isTriangle ? `${p.size / 2}px solid transparent` : undefined,
              borderBottom: p.isTriangle ? `${p.size}px solid ${p.color}` : undefined,
              borderRadius: p.isTriangle ? undefined : '2px',
              '--tx': p.tx,
              '--rot': p.rot,
              '--dur': p.dur,
              '--delay': p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
