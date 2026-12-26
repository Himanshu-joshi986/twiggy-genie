"use client";
import { useSyncExternalStore } from "react";

/* ---------- sound ---------- */

const MUTE = "twiggy-mute";
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const isMuted = () => { try { return localStorage.getItem(MUTE) === "1"; } catch { return false; } };
export function useMuted(): [boolean, () => void] {
  const muted = useSyncExternalStore(subscribe, isMuted, () => false);
  return [muted, () => { try { localStorage.setItem(MUTE, muted ? "0" : "1"); } catch { /* private mode */ } changed(); if (muted) chime("step"); }];
}

let audio: AudioContext | undefined;
/** [frequency, start]. A bell when the order is in, a tick for each step, and a doorbell at the door. */
const TUNES = { placed: [[659, 0], [988, 0.12]], step: [[784, 0]], delivered: [[784, 0], [622, 0.32], [784, 0.75], [988, 0.87], [1175, 0.99]] } as const;
export function chime(tune: keyof typeof TUNES) {
  if (isMuted()) return;
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    for (const [hz, start] of TUNES[tune]) {
      const at = ctx.currentTime + 0.03 + start;
      for (const [multiple, level] of [[1, 0.11], [2, 0.035]]) { // the overtone makes it a bell, not a beep
        const tone = ctx.createOscillator(), gain = ctx.createGain();
        tone.frequency.value = hz * multiple;
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(level, at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.75);
        tone.connect(gain).connect(ctx.destination);
        tone.start(at);
        tone.stop(at + 0.8);
      }
    }
  } catch { /* no sound on this device */ }
}

/* ---------- browser notifications ---------- */

export type Permission = "default" | "granted" | "denied" | "unsupported";
const permission = (): Permission => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);
export const usePermission = () => useSyncExternalStore(subscribe, permission, (): Permission => "unsupported");

export async function askToNotify() {
  await Notification.requestPermission();
  if (permission() === "granted") await navigator.serviceWorker?.register("/sw.js").catch(() => {});
  changed();
}

/** Only when the tab is in the background; on screen, the pop-up inside the page is enough. */
export async function notifyOutside(title: string, body: string, tag: string) {
  if (!document.hidden || permission() !== "granted") return;
  const options = { body, tag, icon: "/icon.svg", renotify: true } as NotificationOptions;
  const worker = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (worker) return void worker.showNotification(title, options).catch(() => {});
  try { const n = new Notification(title, options); n.onclick = () => { window.focus(); n.close(); }; } catch { /* phones without a worker */ }
}
