import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

type IconProps = { color: ColorValue; size?: number };

function Base({ color, size = 24, children }: IconProps & { children: React.ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round">
      {children}
    </Svg>
  );
}

export function HomeIcon(p: IconProps) {
  return (
    <Base {...p}>
      <Path d="M3 11l9-7 9 7" />
      <Path d="M5 10v10h14V10" />
      <Path d="M3 17c3-2 6 2 9 0s6 2 9 0" strokeWidth={1.6} />
    </Base>
  );
}

export function BibleIcon(p: IconProps) {
  return (
    <Base {...p}>
      <Path d="M2 5h6a4 4 0 014 4v11a3 3 0 00-3-3H2z" />
      <Path d="M22 5h-6a4 4 0 00-4 4v11a3 3 0 013-3h7z" />
    </Base>
  );
}

export function QAIcon(p: IconProps) {
  return (
    <Base {...p}>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5" />
      <Path d="M12 17h.01" />
    </Base>
  );
}

export function ChurchIcon(p: IconProps) {
  return (
    <Base {...p}>
      <Path d="M12 2v4M10 4h4" />
      <Path d="M6 21V11l6-5 6 5v10" />
      <Path d="M3 21h18" />
      <Path d="M10 21v-4a2 2 0 014 0v4" />
    </Base>
  );
}

export function ProfileIcon(p: IconProps) {
  return (
    <Base {...p}>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </Base>
  );
}
