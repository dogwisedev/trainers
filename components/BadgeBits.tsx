import { BADGE_ICONS, TIERS, type BadgeDef } from "@/lib/badges";

/** A badge: a hexagon in the metal of its level with a plain icon inside. level 0 = not earned yet (grey); hidden = a "?" */
export function Emblem({ def, level, size = 64, hidden = false }: { def: Pick<BadgeDef, "icon" | "name" | "levels">; level: number; size?: number; hidden?: boolean }) {
  const one = def.levels.length === 1;
  const tier = level > 0 ? TIERS[one ? 2 : Math.min(level, 4) - 1] : null;
  const ring = tier ? tier.color : "#CFC9E3", inner = hidden ? "rgb(var(--surface))" : tier ? "#281870" : "#F1EDF9", stroke = tier ? "#FFFFFF" : "#8A84A8";
  const label = hidden ? "A hidden badge" : `${def.name}${tier ? `, ${one ? "earned" : tier.name}` : ", not earned yet"}`;
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" role="img" aria-label={label} className="block shrink-0">
      <path d="M48 6 L84 27 V69 L48 90 L12 69 V27 Z" fill={inner} stroke={ring} strokeWidth="8" strokeLinejoin="round" strokeDasharray={hidden ? "7 6" : undefined} />
      <g transform="translate(27 27) scale(1.75)" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={BADGE_ICONS[hidden ? "what" : def.icon] || BADGE_ICONS.star} /></g>
    </svg>
  );
}
export const Flame = ({ size = 18, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}><path d={BADGE_ICONS.flame} /></svg>
);
export function Pips({ level }: { level: number }) {
  return <span aria-hidden className="flex gap-1">{TIERS.map((t, i) => <span key={t.key} className="h-[7px] w-[7px] rounded-full" style={{ background: i < level ? t.color : "#DAD5EA" }} />)}</span>;
}
export function Bar({ pct, color = "#6E4FE0" }: { pct: number; color?: string }) {
  return <div aria-hidden className="h-2 overflow-hidden rounded-full bg-paper"><div className="h-full rounded-full" style={{ width: `${Math.max(4, Math.min(100, Math.round(pct * 100)))}%`, background: color }} /></div>;
}
export const tierName = (def: BadgeDef, level: number) => (def.levels.length === 1 ? "One of a kind" : level > 0 ? TIERS[Math.min(level, 4) - 1].name : "");
