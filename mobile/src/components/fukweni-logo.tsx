import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/** Fukweni logo: a cross over the waves, on a teal rounded square. */
export function FukweniLogo({ size = 96 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" accessibilityLabel="Fukweni logo">
      <Defs>
        <LinearGradient id="fkLogo" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1FA7C4" />
          <Stop offset="0.55" stopColor="#0E7490" />
          <Stop offset="1" stopColor="#0B3440" />
        </LinearGradient>
      </Defs>
      <Rect width={1024} height={1024} rx={232} fill="url(#fkLogo)" />
      <Path
        d="M512 214V454M420 300H604"
        stroke="#FFFFFF"
        strokeWidth={58}
        strokeLinecap="round"
        fill="none"
      />
      <Path
        d="M196 640c96-118 196-118 262-38s178 86 276-52"
        stroke="#FFFFFF"
        strokeWidth={64}
        strokeLinecap="round"
        fill="none"
      />
      <Path
        d="M236 790c90-74 178-74 246-20s168 54 262-30"
        stroke="#FFFFFF"
        strokeOpacity={0.75}
        strokeWidth={50}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}
