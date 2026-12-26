import type { ReactNode } from "react";

/**
 * The dataset has no photos, and a stock photo of someone else's dosa would be a small lie. So each of the
 * 46 dishes gets a drawing, seen from above, built from a dozen shapes and the dish's own colours.
 */
const Plate = ({ children }: { children: ReactNode }) => (
  <><circle cx="50" cy="50" r="46" fill="var(--plate-rim)" /><circle cx="50" cy="50" r="42" fill="var(--plate)" />{children}</>
);
const Bowl = ({ fill, children }: { fill: string; children?: ReactNode }) => (
  <><circle cx="50" cy="50" r="44" fill="#8a5a34" /><circle cx="50" cy="50" r="40" fill="#6d4426" /><circle cx="50" cy="50" r="37" fill={fill} />{children}</>
);
const Dots = ({ at, r, fill }: { at: [number, number][]; r: number; fill: string }) => <>{at.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={r} fill={fill} />)}</>;
const Leaf = ({ x, y, a = 0 }: { x: number; y: number; a?: number }) => <path transform={`translate(${x} ${y}) rotate(${a})`} d="M0 0c3-6 9-7 12-5-1 5-6 8-12 5Z" fill="#4d9a3f" />;
const Katori = ({ x, y, fill, r = 11 }: { x: number; y: number; fill: string; r?: number }) => <><circle cx={x} cy={y} r={r} fill="#b9c2bd" /><circle cx={x} cy={y} r={r - 2.5} fill={fill} /></>;
const GRAINS: [number, number, number][] = [[36, 38, 20], [47, 33, -30], [60, 37, 50], [67, 48, 10], [63, 61, -40], [52, 67, 25], [39, 63, -15], [33, 51, 70], [46, 46, 35], [56, 50, -60], [49, 57, 5], [41, 55, 80], [58, 43, 15]];

const chunks: [number, number][] = [[38, 42], [58, 36], [64, 56], [44, 62], [51, 49]];
const curry = (fill: string, piece: string, square = false) => (
  <Bowl fill={fill}>
    <path d="M24 44c10-14 34-16 48-4" stroke="#fff" strokeOpacity=".28" strokeWidth="4" fill="none" strokeLinecap="round" />
    {chunks.map(([x, y], i) => <rect key={i} x={x - 6} y={y - 6} width="12" height="12" rx={square ? 2 : 6} transform={`rotate(${i * 27} ${x} ${y})`} fill={piece} />)}
    <Leaf x={52} y={70} a={-20} /><Leaf x={30} y={54} a={-70} />
  </Bowl>
);
const rice = (grain: string, bits: string, extra?: ReactNode) => (
  <Plate><circle cx="50" cy="50" r="29" fill={grain} />
    {GRAINS.map(([x, y, a], i) => <rect key={i} x={x - 5} y={y - 1.5} width="10" height="3" rx="1.5" transform={`rotate(${a} ${x} ${y})`} fill={i % 3 ? "#fffbe9" : bits} />)}
    {extra}<Leaf x={60} y={32} a={10} />
  </Plate>
);
const dosa = (chutney: string) => (
  <Plate><path d="M14 60 62 20c6-4 14 4 10 10L34 78c-8 6-24-8-20-18Z" fill="#d99a3d" /><path d="M20 62 64 24M27 70 69 30" stroke="#b97725" strokeWidth="2.5" strokeLinecap="round" /><Katori x={68} y={66} fill={chutney} /><Katori x={48} y={80} fill="#f4f1e2" r={9} /></Plate>
);
const bread = (fill: string, spot: string, side: string) => (
  <Plate><circle cx="42" cy="47" r="27" fill={fill} /><Dots r={3.2} fill={spot} at={[[32, 38], [46, 33], [55, 45], [38, 54], [50, 60], [28, 50]]} /><Katori x={72} y={68} fill={side} r={14} /></Plate>
);
const rounds = (fill: string, hole: string | null, side: string) => (
  <Plate>{([[36, 36], [62, 38], [44, 62]] as const).map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="14" fill={fill} />{hole && <circle cx={x} cy={y} r="4.5" fill={hole} />}</g>)}<Katori x={71} y={66} fill={side} r={12} /></Plate>
);
const greens = (bits: string[]) => (
  <Bowl fill="#cfe3b0"><path d="M22 52c4-20 20-26 28-22 10-8 28 4 28 20-2 20-20 28-28 25-14 2-26-8-28-23Z" fill="#7cb256" /><Leaf x={34} y={44} a={-30} /><Leaf x={55} y={40} a={20} /><Leaf x={46} y={66} />{bits.map((c, i) => <Dots key={c} r={4.5} fill={c} at={[[38 + i * 9, 56 - i * 6], [60 - i * 7, 60 - i * 3], [46 + i * 6, 38 + i * 3]]} />)}</Bowl>
);
const buns = (fill: string, inside: string) => (
  <Plate>{[34, 62].map((x) => <g key={x}><rect x={x - 15} y="30" width="30" height="34" rx="10" fill={fill} /><rect x={x - 15} y="45" width="30" height="6" fill={inside} /></g>)}<Dots r={2.6} fill="#c23a22" at={[[44, 76], [52, 78], [60, 75]]} /></Plate>
);
const seafood = (shape: ReactNode, sauce: string) => <Bowl fill={sauce}>{shape}<Leaf x={62} y={66} a={-10} /><Leaf x={26} y={44} a={-60} /></Bowl>;
const prawn = (x: number, y: number, a: number) => <path key={x} transform={`translate(${x} ${y}) rotate(${a})`} d="M-10 4A11 11 0 1 1 8 8" stroke="#ff9d77" strokeWidth="7" strokeLinecap="round" fill="none" />;

const ART: Record<string, ReactNode> = {
  "Masala Dosa": dosa("#c9502e"), "Mysore Masala Dosa": dosa("#a8231a"),
  "Idli Sambar": rounds("#fdfbf2", null, "#c96a25"), "Medu Vada": rounds("#c98534", "#7f4b18", "#f0ecd6"),
  "Rava Upma": rice("#f0dfae", "#d17f2b"), "Lemon Rice": rice("#f2cf45", "#b5651d", <Dots r={3} fill="#9a4f1e" at={[[42, 41], [57, 57], [38, 58]]} />), "Jeera Rice": rice("#f7f2df", "#6e4a22"),
  "Millet Khichdi": <Bowl fill="#e0b64c"><Dots r={2.4} fill="#f8e5a4" at={GRAINS.map(([x, y]) => [x, y])} /><Leaf x={46} y={40} /></Bowl>,
  "Veg Dum Biryani": rice("#e7b04a", "#5b9a3c"), "Paneer Biryani": rice("#e7b04a", "#c9502e", <><rect x="38" y="42" width="11" height="11" rx="2" fill="#fff6dd" /><rect x="54" y="53" width="11" height="11" rx="2" fill="#fff6dd" /></>),
  "Hyderabadi Chicken Biryani": rice("#dd9433", "#8c3b17", <path d="M42 60c-8-10 2-22 14-17 9 4 6 16-3 17l-3 10-6-1Z" fill="#93421a" />), "Mutton Biryani": rice("#c9812f", "#5f2712", <Dots r={7} fill="#6d2f17" at={[[42, 46], [58, 52], [47, 62]]} />),
  "Egg Biryani": rice("#e7b04a", "#c9502e", <><ellipse cx="42" cy="47" rx="9" ry="7" fill="#fffdf6" /><circle cx="42" cy="47" r="4" fill="#f2a51f" /><ellipse cx="59" cy="56" rx="9" ry="7" fill="#fffdf6" /><circle cx="59" cy="56" r="4" fill="#f2a51f" /></>),
  "Egg Fried Rice": rice("#f1dfa6", "#5b9a3c", <Dots r={4} fill="#f5c22e" at={[[42, 42], [57, 47], [46, 60]]} />), "Schezwan Fried Rice": rice("#d9532c", "#8f1c12", <Dots r={3} fill="#5b9a3c" at={[[42, 42], [58, 48], [46, 61]]} />),
  "Veg Hakka Noodles": <Bowl fill="#d99b3f">{[34, 42, 50, 58, 66].map((y) => <path key={y} d={`M20 ${y}c10-9 20 9 30 0s20 9 30 0`} stroke="#f6d385" strokeWidth="4" fill="none" strokeLinecap="round" />)}<Dots r={3.5} fill="#c9402a" at={[[38, 40], [62, 55]]} /><Leaf x={46} y={62} /></Bowl>,
  "Veg Manchurian": curry("#7c3316", "#4b1c0c"), "Chilli Paneer": curry("#b8371c", "#fff2d6", true), "Kung Pao Chicken": curry("#8f2f16", "#d98a4b"),
  "Butter Chicken": curry("#e2762b", "#b5501d"), "Chettinad Chicken": curry("#7b2b14", "#b5612c"), "Rogan Josh": curry("#8e2115", "#57190f"), "Paneer Butter Masala": curry("#e8853a", "#fff4dc", true), "Kadai Paneer": curry("#bf4a20", "#fff4dc", true),
  "Dal Makhani": <Bowl fill="#5b2c1a"><path d="M30 50c4-14 30-16 36-2s-20 22-26 12 10-16 16-10" stroke="#f7e8cc" strokeWidth="3.5" fill="none" strokeLinecap="round" /><Leaf x={58} y={68} /></Bowl>,
  "Aloo Paratha": bread("#dfae63", "#a9702b", "#faf7ea"), "Chole Bhature": bread("#eab95f", "#d0953a", "#7a3b1a"),
  "Pav Bhaji": <Plate><rect x="52" y="22" width="28" height="26" rx="9" fill="#d08b3c" /><rect x="58" y="52" width="24" height="24" rx="9" fill="#d08b3c" /><Katori x={34} y={52} fill="#c8431f" r={23} /><rect x="29" y="46" width="10" height="10" rx="2" fill="#ffe28a" /></Plate>,
  "Vada Pav": buns("#d9984a", "#e0b431"), "Dabeli": buns("#d08b3c", "#8b2d1c"),
  "Pani Puri": <Plate>{([[36, 32], [60, 34], [30, 54], [52, 55]] as const).map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="11.5" fill="#d79a45" /><circle cx={x} cy={y - 2} r="5.5" fill="#6d8b2c" /></g>)}<Katori x={70} y={68} fill="#5f8d2f" r={14} /></Plate>,
  "Bhel Puri": <Bowl fill="#e3b45d"><Dots r={3.6} fill="#fbeec4" at={GRAINS.map(([x, y]) => [x, y])} /><Dots r={3} fill="#b5301c" at={[[40, 48], [55, 40], [60, 60]]} /><Leaf x={44} y={36} /><Leaf x={54} y={66} /></Bowl>,
  "Chicken Kathi Roll": <Plate>{[38, 60].map((x) => <g key={x} transform={`rotate(35 ${x} 50)`}><rect x={x - 9} y="20" width="18" height="58" rx="9" fill="#e2b266" /><circle cx={x} cy="28" r="7" fill="#8c3b17" /><circle cx={x - 2} cy="26" r="2.4" fill="#6fae48" /><rect x={x - 9} y="50" width="18" height="28" rx="6" fill="#f7f4ea" /></g>)}</Plate>,
  "Sprouts Chaat": greens(["#e9d9a0", "#c9402a"]), "Quinoa Salad": greens(["#f3e6bd", "#e08a2c"]), "Paneer Tikka Salad": greens(["#fff2d6", "#d9602b"]), "Grilled Chicken Bowl": greens(["#b5672d", "#f3e6bd"]),
  "Gulab Jamun": <Bowl fill="#d98b28"><Dots r={12} fill="#6d2c12" at={[[38, 40], [62, 44], [46, 64]]} /><Dots r={3} fill="#a4552b" at={[[34, 36], [58, 40], [42, 60]]} /></Bowl>,
  "Rasmalai": <Bowl fill="#f8e9b8"><Dots r={12} fill="#fffaf0" at={[[38, 40], [62, 44], [46, 64]]} /><Dots r={2} fill="#6fa844" at={[[36, 40], [41, 43], [60, 42], [65, 47], [45, 62], [50, 67]]} /></Bowl>,
  "Fruit Custard": <Bowl fill="#f8dd7c"><Dots r={6} fill="#d9402f" at={[[38, 40], [60, 60]]} /><Dots r={6} fill="#7a3f91" at={[[60, 38], [42, 62]]} /><Dots r={5} fill="#88b944" at={[[50, 50]]} /></Bowl>,
  "Chocolate Brownie": <Plate><rect x="26" y="30" width="26" height="26" rx="4" fill="#4a2313" transform="rotate(-8 39 43)" /><rect x="50" y="46" width="26" height="26" rx="4" fill="#5b2d18" transform="rotate(10 63 59)" /><path d="M30 40c8-6 12 6 20-1M54 58c8-6 12 6 20-1" stroke="#b87b4b" strokeWidth="3" fill="none" strokeLinecap="round" /></Plate>,
  "Peanut Chikki": <Plate>{([[28, 30], [52, 30], [28, 54], [52, 54]] as const).map(([x, y]) => <g key={`${x}${y}`}><rect x={x} y={y} width="21" height="21" rx="3" fill="#b8701f" /><Dots r={3} fill="#ecc98a" at={[[x + 6, y + 7], [x + 14, y + 6], [x + 10, y + 15]]} /></g>)}</Plate>,
  "Prawn Curry": seafood([prawn(40, 40, 0), prawn(62, 50, 120), prawn(42, 64, 220)], "#d9622a"),
  "Crab Masala": seafood(<g fill="#e85b34"><ellipse cx="50" cy="52" rx="17" ry="13" /><path d="M33 46 22 32M67 46l11-14M34 58l-12 6M66 58l12 6" stroke="#e85b34" strokeWidth="5" strokeLinecap="round" /><circle cx="22" cy="30" r="6" /><circle cx="78" cy="30" r="6" /><Dots r={2} fill="#3a120a" at={[[45, 46], [55, 46]]} /></g>, "#8f2f16"),
  "Fish Fry": <Plate><path d="M18 50c14-22 40-20 50-4l14-12v32L68 54c-10 16-36 18-50-4Z" fill="#c8742a" /><circle cx="30" cy="47" r="2.5" fill="#3a1d0c" /><path d="M42 38v24M51 36v27M60 40v20" stroke="#8f4a16" strokeWidth="2.5" strokeLinecap="round" /><path d="M66 76a10 10 0 0 0 18-8Z" fill="#f0d23c" /></Plate>,
  "Veg Thali": <><circle cx="50" cy="50" r="46" fill="#a9b4ae" /><circle cx="50" cy="50" r="42" fill="#cdd6d1" /><circle cx="50" cy="55" r="14" fill="#fffbe9" /><Katori x={26} y={42} fill="#d9622a" /><Katori x={42} y={25} fill="#5b8d2f" /><Katori x={64} y={28} fill="#e0b64c" /><Katori x={77} y={48} fill="#faf7ea" /><circle cx="35" cy="75" r="12" fill="#dfae63" /><circle cx="66" cy="75" r="11" fill="#dfae63" /></>,
};

export const baseName = (name: string) => name.replace(/(?: \([^)]*\))+$/, "");

export function DishArt({ name, className = "size-16" }: { name: string; className?: string }) {
  return <svg viewBox="0 0 100 100" aria-hidden className={`shrink-0 ${className}`}>{ART[baseName(name)] ?? <Plate><circle cx="50" cy="50" r="22" fill="#e0b64c" /></Plate>}</svg>;
}
export const drawnDishes = Object.keys(ART);
