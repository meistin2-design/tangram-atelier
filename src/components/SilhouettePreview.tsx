import React, { useMemo } from 'react';
import { computeBoundingBox, polygonsToSvgPath } from '../engine/geometry';
import type { BoundingBox, Polygon } from '../engine/types';

interface SilhouettePreviewProps {
  polygons: Polygon[];
  bounds?: BoundingBox;
  className?: string;
  fill?: string;
}

/** Renders a silhouette right-side-up (Y-flipped from Cartesian math space into SVG space). */
export const SilhouettePreview: React.FC<SilhouettePreviewProps> = ({
  polygons,
  bounds,
  className = 'w-full h-full',
  fill = 'currentColor',
}) => {
  const { pathD, viewBox } = useMemo(() => {
    const flippedPolys = polygons.map((poly) =>
      poly.map((p) => ({ x: p.x, y: -p.y }))
    );
    const box = bounds
      ? {
          minX: bounds.minX,
          maxX: bounds.maxX,
          minY: -bounds.maxY,
          maxY: -bounds.minY,
          width: bounds.width,
          height: bounds.height,
        }
      : computeBoundingBox(flippedPolys);

    const span = Math.max(box.width, box.height, 1);
    const pad = span * 0.16;
    const cx = (box.minX + box.maxX) * 0.5;
    const cy = (box.minY + box.maxY) * 0.5;
    const size = span + pad * 2;
    return {
      pathD: polygonsToSvgPath(flippedPolys),
      viewBox: `${(cx - size * 0.5).toFixed(3)} ${(cy - size * 0.5).toFixed(3)} ${size.toFixed(3)} ${size.toFixed(3)}`,
    };
  }, [polygons, bounds]);

  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true">
      <path d={pathD} fill={fill} fillRule="evenodd" />
    </svg>
  );
};
