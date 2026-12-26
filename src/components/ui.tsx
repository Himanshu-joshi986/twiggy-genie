"use client";
import { useEffect, useRef } from "react";

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-line bg-paper p-0 text-ink backdrop:bg-black/50">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="font-display text-lg font-bold">{title}</h2>
        <button className="btn-quiet px-3" onClick={() => ref.current?.close()}>Close</button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

const VEG = { veg: ["Vegetarian", "border-leaf", "bg-leaf"], egg: ["Contains egg", "border-marigold", "bg-marigold"], nonveg: ["Non-vegetarian", "border-chilli", "bg-chilli"] } as const;
/** The square-and-dot mark printed on food packs in India. */
export function VegMark({ type }: { type: string }) {
  const [label, border, dot] = VEG[type as keyof typeof VEG] ?? VEG.nonveg;
  return <span role="img" aria-label={label} title={label} className={`inline-flex size-4 shrink-0 items-center justify-center rounded-[3px] border-2 ${border}`}><span className={`size-1.5 rounded-full ${dot}`} /></span>;
}
export const ErrorNote = ({ children }: { children: React.ReactNode }) => <p role="alert" className="rounded-lg bg-chilli-soft px-3 py-2 text-sm text-chilli">{children}</p>;
export const Wordmark = () => <span className="font-display text-xl font-extrabold tracking-tight">twiggy <span className="text-leaf">genie</span></span>;
