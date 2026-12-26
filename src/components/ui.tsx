"use client";
import { useEffect, useRef, useState } from "react";

export function Dialog({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }} aria-label={title}
      className={`m-auto max-h-[calc(100dvh-2rem)] overflow-hidden rounded-2xl border border-line bg-paper p-0 text-ink backdrop:bg-black/55 ${wide ? "w-[min(46rem,calc(100vw-1.5rem))]" : "w-[min(34rem,calc(100vw-1.5rem))]"}`}>
      <div className="flex max-h-[calc(100dvh-2rem-2px)] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-card px-5 py-3">
          <h2 className="font-display text-lg font-bold">{title}</h2>
          <button className="btn-quiet size-11 px-0" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="close" /></button>
        </div>
        <div className="relative min-h-0 overflow-y-auto p-5">{children}</div>
      </div>
    </dialog>
  );
}

const PATHS = {
  chat: "M4 5h16v11H9l-5 4V5Z", browse: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM15.5 15.5 20 20", orders: "M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6", cart: "M3 5h3l2 10h10l2-7H7M9 19.5h.01M17 19.5h.01",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3ZM8.5 12l2.5 2.5 4.5-5", close: "M6 6l12 12M18 6 6 18", mic: "M12 4a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0v-5A2.5 2.5 0 0 0 12 4ZM6 11a6 6 0 0 0 12 0M12 17v3", stop: "M7 7h10v10H7z", send: "M5 12h14M13 6l6 6-6 6",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19", moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z", user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5", plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4", clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4l3 2", star: "M12 4l2.4 5 5.6.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.6-.8L12 4Z",
  check: "M5 12.5l4.5 4.5L19 7.5", pot: "M4 10h16v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-5ZM2 12h2M20 12h2M9 6c-1-1.5 1-2 0-3.5M14 6c-1-1.5 1-2 0-3.5", scooter: "M6 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM18.5 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8.5 17H14l3-10h-3M3 12h6v-4H3v4Z",
  home: "M4 11.5 12 5l8 6.5M6 10v9h12v-9M10.5 19v-5h3v5", bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16ZM10 20.5h4", sound: "M4 10v4h3l5 4V6L7 10H4ZM15.5 9.5a4 4 0 0 1 0 5M18 7a8 8 0 0 1 0 10", mute: "M4 10v4h3l5 4V6L7 10H4ZM16 10l4.5 4.5M20.5 10 16 14.5",
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={PATHS[name]} /></svg>;
}

const VEG = { veg: ["Vegetarian", "#1c7a40"], egg: ["Contains egg", "#c98500"], nonveg: ["Non-vegetarian", "#b0301a"] } as const;
/** The square-and-dot mark printed on food packs in India. */
export function VegMark({ type }: { type: string }) {
  const [label, color] = VEG[type as keyof typeof VEG] ?? VEG.nonveg;
  return <span role="img" aria-label={label} title={label} style={{ borderColor: color }} className="inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-2 bg-white"><span style={{ background: color }} className="size-1.5 rounded-full" /></span>;
}

export function Spice({ level }: { level: number }) {
  if (!level) return <span className="text-muted">Not spicy</span>;
  return (
    <span role="img" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => <svg key={n} viewBox="0 0 12 16" className={`h-3.5 w-2.5 ${n <= level ? "text-chilli" : "text-line"}`}><path fill="currentColor" d="M7 1c-.4 1.2-.4 2 .1 3 2.6.8 3 4 1.6 7C7.5 13.8 4.5 15.5 1.5 15.3 4 13 3.2 10.5 3.4 8c.1-2.2 1-3.6 2.4-4C5.5 3 5.9 1.7 7 1Z" /></svg>)}
    </span>
  );
}

export const ErrorNote = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-xl bg-chilli-soft px-3 py-2 text-sm text-chilli">{children}</p>;
export const Wordmark = ({ onDark }: { onDark?: boolean }) => (
  <span className={`inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight ${onDark ? "text-white" : ""}`}>
    <svg viewBox="0 0 32 32" aria-hidden className="size-7"><rect width="32" height="32" rx="9" fill={onDark ? "#1b6440" : "#0f5b34"} /><path d="M7 25C6 13 13 6 26 6c0 13-7 20-19 19Z" fill="#eda21a" /><path d="M8 24 21 11" stroke="#0f5b34" strokeWidth="2" strokeLinecap="round" /></svg>
    twiggy genie
  </span>
);

export function ThemeButton({ className = "btn-quiet size-11 px-0" }: { className?: string }) {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => setDark(document.documentElement.dataset.theme === "dark"), []);
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.theme = next; } catch { /* private mode: the choice lasts until reload */ }
    setDark(!dark);
  };
  return <button className={className} onClick={flip} aria-label={dark ? "Use light theme" : "Use dark theme"}><Icon name={dark ? "sun" : "moon"} /></button>;
}
