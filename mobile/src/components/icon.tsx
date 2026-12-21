import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

import { useTokens } from '@/profile/tokens';
import { ICONS, type IconName } from '@/components/icon-data';

const SHAPE = { path: Path, circle: Circle, rect: Rect, line: Line, polyline: Polyline, polygon: Polygon, ellipse: Ellipse } as const;
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/**
 * One of our checked Lucide icons (see icons/README.md). Drawn from plain shapes, so no SVG text is read at run time.
 * Decorative by default: give it a label only when there is no text next to it.
 */
export function Icon({ name, size = 20, color, strokeWidth = 2, label }: { name: IconName; size?: number; color?: string; strokeWidth?: number; label?: string }) {
  const t = useTokens();
  return (
    <Svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? t.ink} strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round"
      accessible={!!label} accessibilityLabel={label} accessibilityElementsHidden={!label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    >
      {ICONS[name].map(([tag, attrs], i) => {
        const C = SHAPE[tag] as unknown as React.ComponentType<Record<string, string | number>>;
        return <C key={i} {...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [camel(k), v]))} />;
      })}
    </Svg>
  );
}
