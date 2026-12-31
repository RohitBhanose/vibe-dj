import type { ReactNode } from 'react';
import type { StageInfo } from '@/lessons/curriculum';

/** A standing figure, 100 units tall, feet at the origin. `up` raises an arm. */
function Figure({ x, y, h, up = 0, fill = '#120e0b', flip = false }: { x: number; y: number; h: number; up?: 0 | 1 | 2; fill?: string; flip?: boolean }): ReactNode {
  return (
    <g transform={`translate(${x} ${y}) scale(${(flip ? -1 : 1) * (h / 100)} ${h / 100})`} fill={fill}>
      <circle cy="-90" r="9.5" />
      <path d="M-13 -78c4-3 22-3 26 0l3 34-5 2-2 42h-7l-2-36-2 36h-7l-2-42-5-2z" />
      {up > 0 && <path d="M9 -76l12-14 1-20 6 1 0 23-14 18z" />}
      {up > 1 && <path d="M-9 -76l-12-14-1-20-6 1 0 23 14 18z" />}
    </g>
  );
}

/** A row of people from behind: shoulders and a head, each a little different. */
function Heads({ y, r, step, from = 0, fill }: { y: number; r: number; step: number; from?: number; fill: string }): ReactNode {
  return (
    <g fill={fill}>
      {Array.from({ length: Math.ceil(400 / step) + 1 }, (_, i) => {
        const x = from + i * step + ((i * 37) % 9) - 4;
        const top = y + ((i * 53) % 11) - 5;
        const n = (v: number): string => v.toFixed(1);
        return <g key={i}><circle cx={n(x)} cy={n(top)} r={r} /><path d={`M${n(x - r * 2)} 250V${n(top + r * 2.4)}Q${n(x - r * 1.9)} ${n(top + r * 1.1)} ${n(x)} ${n(top + r)}Q${n(x + r * 1.9)} ${n(top + r * 1.1)} ${n(x + r * 2)} ${n(top + r * 2.4)}V250z`} /></g>;
      })}
    </g>
  );
}

/** Two platters and a mixer, seen from the front. The left one glows blue and the right one coral, as on the player's desk. */
const Decks = ({ x, y, s = 1 }: { x: number; y: number; s?: number }): ReactNode => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x="-46" y="-7" width="92" height="9" rx="2" fill="#0f0c0a" />
    <ellipse cx="-27" cy="-8" rx="15" ry="4" fill="#2b2520" /><ellipse cx="27" cy="-8" rx="15" ry="4" fill="#2b2520" />
    <rect x="-9" y="-10" width="18" height="4" rx="1" fill="#3a312a" />
    <g className="lights"><ellipse cx="-27" cy="-8.5" rx="12" ry="2.8" fill="#6fbbea" /><ellipse cx="27" cy="-8.5" rx="12" ry="2.8" fill="#f2836a" /></g>
  </g>
);

function Bedroom(): ReactNode {
  return (
    <>
      <rect width="400" height="230" fill="#2f251e" />
      <path d="M0 0h400v22H0z" fill="#292019" />
      <rect y="186" width="400" height="44" fill="#231b15" /><rect y="184" width="400" height="4" fill="#3d3027" />
      {/* the window and the sleeping street */}
      <rect x="150" y="30" width="112" height="86" rx="2" fill="#4b3c30" /><rect x="156" y="36" width="100" height="74" fill="#14110f" />
      <circle cx="232" cy="54" r="8" fill="#d8ccb8" /><circle cx="228.5" cy="52" r="7" fill="#14110f" />
      <path d="M156 110V88h12v-9h15v12h9V74h17v17h10v-9h14v13h11v-7h12v22z" fill="#251e19" />
      <g className="lights" fill="#f1d27a"><rect x="172" y="84" width="3" height="4" /><rect x="197" y="80" width="3" height="4" /><rect x="203" y="87" width="3" height="4" /><rect x="223" y="88" width="3" height="4" /></g>
      <path d="M205 36h3v74h-3zM156 71h100v3H156z" fill="#4b3c30" />
      <path d="M140 26h26c-2 34-6 66-22 94h-4zM272 26h-26c2 34 6 66 22 94h4z" fill="#59463a" />
      {/* a poster and the shelf with the harmonium */}
      <path d="M36 34h46v60H36z" fill="#3f3228" /><circle cx="59" cy="60" r="15" fill="#5b483a" /><circle cx="59" cy="60" r="4.5" fill="#3f3228" /><path d="M44 83h30v3H44z" fill="#5b483a" />
      <path d="M296 88h88v5h-88z" fill="#54432f" />
      <g><path d="M308 62h62v26h-62z" fill="#6a4f3a" /><path d="M312 58h54v5h-54z" fill="#7d5f47" /><path d="M312 78h54v6h-54z" fill="#e4d8c4" /><g fill="#231b15">{[318, 324, 334, 340, 346, 356, 362].map((x) => <rect key={x} x={x} y="78" width="3" height="3.6" />)}</g><g stroke="#4f3a2a" strokeWidth="1.5">{[316, 324, 332, 340, 348, 356, 364].map((x) => <path key={x} d={`M${x} 64v11`} />)}</g></g>
      {/* the bed */}
      <path d="M8 146h10v52H8z" fill="#5a4636" /><path d="M14 168h122v24H14z" fill="#4a392d" /><path d="M20 156h34c6 0 8 4 8 12H18c0-8-2-12 2-12z" fill="#cbbda7" /><path d="M56 162c26-9 54-4 80 1v23H56z" fill="#6e5545" /><path d="M56 174c28-7 54-2 80 2v10H56z" fill="#614a3c" />
      {/* the desk with the laptop */}
      <path d="M196 160h140v6H196zM204 166h7v32h-7zM321 166h7v32h-7z" fill="#6a523f" />
      <path d="M238 127h52l4 29h-60z" fill="#171310" /><path d="M241 130h46l3.5 23h-53z" fill="#29221d" />
      <g className="lights"><path d="M243 133h20v7h-20zM243 143h20v3h-20z" fill="#6fbbea" /><path d="M266 133h20v7h-20zM266 143h20v3h-20z" fill="#f2836a" /></g>
      <path d="M230 156h68v4h-68z" fill="#0f0c0a" />
      <path d="M312 160v-30l-14-12 2-2 15 13v31z" fill="#8a705a" /><path d="M288 112l16-10 8 12-14 10z" fill="#8a705a" />
      <g className="lights"><path d="M290 113l12 12-30 62h-66z" fill="#f1d27a" opacity=".17" /><circle cx="297" cy="118" r="4.5" fill="#f1d27a" /></g>
      <path d="M344 198c0-14 4-22 16-22s16 8 16 22z" fill="#4a3a2d" /><path d="M360 178c-3-18-14-26-22-28 3 10 9 22 20 29zM360 178c2-20 10-30 20-34 0 12-6 27-18 35zM359 178c-3-22-1-32 3-40 5 12 4 27 0 40z" fill="#5d5a3c" />
    </>
  );
}

function Party(): ReactNode {
  return (
    <>
      <rect width="400" height="230" fill="#30241d" /><rect y="190" width="400" height="40" fill="#241a14" />
      <path d="M0 0h400v14H0z" fill="#261c16" />
      {/* the balcony door */}
      <rect x="28" y="44" width="92" height="146" fill="#4a382c" /><rect x="34" y="50" width="38" height="134" fill="#15110f" /><rect x="76" y="50" width="38" height="134" fill="#15110f" />
      <path d="M34 184v-46h8v-14h12v20h10v-10h8v50zM76 184v-60h10v12h10v-22h10v30h8v40z" fill="#29211b" />
      <g className="lights" fill="#f1d27a"><rect x="45" y="130" width="3" height="4" /><rect x="57" y="150" width="3" height="4" /><rect x="80" y="132" width="3" height="4" /><rect x="99" y="122" width="3" height="4" /><rect x="99" y="140" width="3" height="4" /><rect x="88" y="152" width="3" height="4" /></g>
      {/* string lights */}
      <path d="M0 30q50 26 100 6t100 2 100 0 100-8" fill="none" stroke="#5a4838" strokeWidth="1.5" />
      {[[14, 36], [38, 43], [62, 45], [86, 42], [112, 34], [138, 34], [164, 39], [190, 40], [216, 36], [242, 36], [268, 39], [294, 38], [320, 34], [346, 32], [372, 33]].map(([x, y]) => <g key={x}><path d={`M${x! - 1.5} ${y! - 1}h3v3h-3z`} fill="#5a4838" /><circle className="lights" cx={x} cy={y! + 5.5} r="4" fill="#f1d27a" /><circle className="lights" cx={x} cy={y! + 5.5} r="11" fill="#f1d27a" opacity=".13" /></g>)}
      {/* a shelf, a picture, a plant */}
      <path d="M330 66h52v4h-52z" fill="#5a4636" /><path d="M335 48h5v18h-5zM342 44h6v22h-6zM350 50h4v16h-4zM357 46h6v20h-6z" fill="#7c614c" /><circle cx="374" cy="59" r="7" fill="#6a523f" />
      <path d="M146 62h38v30h-38z" fill="#4b3a2e" /><path d="M150 88l10-14 7 8 6-5 7 11z" fill="#6d5442" />
      {/* the sofa behind them, pushed to the wall */}
      <path d="M128 142c0-8 4-12 12-12h70c8 0 12 4 12 12v46h-94z" fill="#54413a" /><path d="M120 156c0-6 14-6 14 0v32h-14zM216 156c0-6 14-6 14 0v32h-14z" fill="#644e45" />
      {/* the table with the decks and the speakers */}
      <path d="M262 118h26v72h-26z" fill="#1a1411" /><circle cx="275" cy="136" r="7" fill="#33291f" /><circle cx="275" cy="163" r="10" fill="#33291f" /><circle cx="275" cy="163" r="4" fill="#1a1411" />
      <path d="M372 118h26v72h-26z" fill="#1a1411" /><circle cx="385" cy="136" r="7" fill="#33291f" /><circle cx="385" cy="163" r="10" fill="#33291f" /><circle cx="385" cy="163" r="4" fill="#1a1411" />
      <Figure x={330} y={190} h={82} fill="#15100d" up={1} />
      <path d="M288 152h84v5h-84zM294 157h6v33h-6zM360 157h6v33h-6z" fill="#6a523f" /><Decks x={330} y={152} s={0.8} />
      <Figure x={60} y={216} h={92} up={2} /><Figure x={110} y={222} h={98} up={0} flip /><Figure x={158} y={212} h={84} up={1} /><Figure x={206} y={224} h={102} up={2} /><Figure x={246} y={214} h={82} up={0} />
      <path d="M12 216c0-16 3-24 12-24s12 8 12 24z" fill="#4a3a2d" /><path d="M24 194c-4-24-14-34-22-38 1 14 8 30 20 39zM24 194c0-26 8-36 18-42 2 16-4 32-16 42z" fill="#55533a" />
    </>
  );
}

function Club(): ReactNode {
  return (
    <>
      <rect width="400" height="230" fill="#1c1613" /><path d="M60 40h280v110H60z" fill="#271e19" />
      <path d="M0 0h400L340 40H60z" fill="#161110" /><path d="M0 0l60 40v110L0 214zM400 0l-60 40v110l60 64z" fill="#211915" />
      <g stroke="#30261f" strokeWidth="2">{[90, 130, 170, 210, 250, 290].map((x) => <path key={x} d={`M${x} 40v110`} />)}</g>
      {/* the truss */}
      <path d="M40 26h320v3H40zM40 40h320v3H40z" fill="#4a3c31" /><path d={Array.from({ length: 20 }, (_, i) => `M${40 + i * 16} 41l8-13 8 13`).join('')} fill="none" stroke="#4a3c31" strokeWidth="1.5" />
      {[78, 134, 200, 266, 322].map((x, i) => <g key={x}><path d={`M${x - 5} 43h10v8l3 6h-16l3-6z`} fill="#0f0c0a" /><g className="lights beam" style={{ animationDelay: `${i * -1.3}s`, transformOrigin: `${x}px 56px` }}><path d={`M${x - 5} 57h10l${34 + (i % 2) * 14} 150h-${78 + (i % 2) * 28}z`} fill="#f1d27a" opacity=".1" /><path d={`M${x - 6} 55h12v3h-12z`} fill="#f1d27a" /></g></g>)}
      {/* the booth */}
      <Figure x={200} y={152} h={74} fill="#0d0a08" up={1} />
      <path d="M136 122h128l10 50H126z" fill="#120e0c" /><path d="M140 126h120l8 42H132z" fill="#2a211b" />
      <g className="lights" fill="#f1d27a">{Array.from({ length: 11 }, (_, i) => { const h = [6, 12, 20, 15, 26, 30, 22, 14, 19, 10, 7][i]!; return <rect key={i} x={151 + i * 9.3} y={163 - h} width="5" height={h} opacity=".75" />; })}</g>
      <Decks x={200} y={122} s={1.1} />
      {/* speakers */}
      {[70, 296].map((x) => <g key={x}><path d={`M${x} 82h36v92h-36z`} fill="#0f0c0a" /><circle cx={x + 18} cy="100" r="10" fill="#2f2620" /><circle cx={x + 18} cy="126" r="10" fill="#2f2620" /><circle cx={x + 18} cy="153" r="13" fill="#2f2620" /><circle cx={x + 18} cy="153" r="5" fill="#0f0c0a" /></g>)}
      <Heads y={176} r={7} step={24} from={4} fill="#17120f" />
      <Figure x={92} y={232} h={74} up={2} fill="#0f0b09" /><Figure x={302} y={234} h={78} up={2} fill="#0f0b09" /><Figure x={228} y={236} h={72} up={1} fill="#0f0b09" />
      <Heads y={196} r={10} step={35} from={-6} fill="#0f0b09" />
    </>
  );
}

function Festival(): ReactNode {
  return (
    <>
      <rect width="400" height="230" fill="#1b1613" /><path d="M0 0h400v120H0z" fill="#16120f" />
      <g fill="#cfc2ad">{[[22, 20], [64, 38], [96, 14], [148, 24], [246, 12], [292, 28], [336, 16], [380, 42], [366, 74], [18, 66], [48, 84]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={x! % 3 === 0 ? 1.3 : 0.9} opacity=".7" />)}</g>
      <circle cx="350" cy="44" r="13" fill="#d8ccb8" />
      {/* the Sahyadri hills */}
      <path d="M0 150V112l26-16 18 3 22-21 30 2 14 20 26-9 24 16 40-6 36 8 30-18 18 2 20-20 32-2 16 18 28 4 20 14v43z" fill="#251e19" />
      {/* the stage */}
      <path d="M92 66h216l22 14H70z" fill="#0f0c0a" /><path d="M84 80h10v96H84zM306 80h10v96h-10z" fill="#4a3c31" />
      <path d={Array.from({ length: 12 }, (_, i) => `M84 ${80 + i * 8}l10 8M306 ${80 + i * 8}l10 8`).join('')} stroke="#1b1613" strokeWidth="1.5" />
      <path d="M94 80h212v90H94z" fill="#231b16" />
      <path d="M36 92h42v48H36zM322 92h42v48h-42z" fill="#0f0c0a" /><path d="M39 95h36v42H39zM325 95h36v42h-36z" fill="#2a221c" />
      <g className="lights">
        <path d="M112 90h176v48H112z" fill="#3a2f27" />
        <g fill="#6fbbea">{Array.from({ length: 29 }, (_, i) => { const h = 3 + Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6)) * 17; return <rect key={i} x={116 + i * 6} y={113 - h} width="3.6" height={h} />; })}</g>
        <g fill="#f2836a">{Array.from({ length: 29 }, (_, i) => { const h = 3 + Math.abs(Math.sin(i * 1.7 + 0.2) * Math.cos(i * 0.5)) * 17; return <rect key={i} x={116 + i * 6} y="115" width="3.6" height={h} />; })}</g>
        <Figure x={57} y={137} h={40} fill="#8a705a" up={1} /><Figure x={343} y={137} h={40} fill="#8a705a" up={1} />
      </g>
      {[108, 154, 200, 246, 292].map((x, i) => <g key={x}><path d={`M${x - 4} 80h8v7h-8z`} fill="#0f0c0a" /><path className="lights beam" style={{ animationDelay: `${i * -0.9}s`, transformOrigin: `${x}px 86px` }} d={`M${x - 3} 87h6l${(i - 2) * 22 + 22} 130h-50z`} fill="#f1d27a" opacity=".12" /></g>)}
      <Figure x={200} y={160} h={44} fill="#0b0807" up={2} />
      <path d="M160 146h80l5 26h-90z" fill="#0f0c0a" /><Decks x={200} y={147} s={0.7} />
      <path d="M70 168h260l14 14H56z" fill="#33291f" />
      {/* flags and the sea of people */}
      {[[26, 104, 1], [374, 108, -1], [130, 176, 1], [276, 178, -1]].map(([x, y, d]) => <g key={x}><path d={`M${x} ${y}v${232 - y!}`} stroke="#4a3c31" strokeWidth="2" /><path d={`M${x} ${y}q${10 * d!} -5 ${20 * d!} 1t${14 * d!} 0l${-5 * d!} 8 ${4 * d!} 8q${-9 * d!} 4 ${-17 * d!} 0t${-16 * d!} 0z`} fill="#7c614c" /></g>)}
      <Heads y={182} r={4.5} step={14} from={0} fill="#1a1411" /><Heads y={194} r={6.5} step={21} from={-8} fill="#130f0c" />
      <Figure x={66} y={240} h={64} up={2} fill="#0c0907" /><Figure x={180} y={242} h={62} up={2} fill="#0c0907" /><Figure x={318} y={240} h={66} up={1} fill="#0c0907" />
      <Heads y={208} r={9.5} step={32} from={4} fill="#0c0907" />
    </>
  );
}

const SCENES = { bedroom: Bedroom, party: Party, club: Club, festival: Festival } as const;

/** One place on the player's way. Dark until they may play there. */
export function Venue({ venue, lit, waking = false, title }: { venue: StageInfo['venue']; lit: boolean; waking?: boolean; title: string }): ReactNode {
  const Scene = SCENES[venue];
  return (
    <svg className={`venue ${lit ? 'lit' : 'dark'} ${waking ? 'waking' : ''}`} viewBox="0 0 400 230" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`${title}${lit ? '' : ', still dark'}`}>
      <Scene />
      <rect className="night" width="400" height="230" fill="#0c0907" />
    </svg>
  );
}
