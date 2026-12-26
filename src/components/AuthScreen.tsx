"use client";
import Link from "next/link";
import { useState } from "react";
import { api, messageOf, type User } from "./api";
import { DishArt } from "./DishArt";
import { ProfileFields, readProfile } from "./ProfileFields";
import { ErrorNote, Icon, ThemeButton, Wordmark } from "./ui";

const GUESTS = [
  { title: "Asha", detail: "Vegetarian, peanut allergy", place: "Bengaluru", art: "Mysore Masala Dosa", profile: { name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } },
  { title: "Kabir", detail: "Eats anything but shellfish", place: "Chennai", art: "Hyderabadi Chicken Biryani", profile: { name: "Kabir", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 } },
  { title: "Mehul", detail: "Jain, no gluten", place: "Mumbai", art: "Rasmalai", profile: { name: "Mehul", diet: "jain", allergens: ["gluten"], city: "Mumbai", budget: 600 } },
];

/** A finished order, shown as it looks in the app. The ticket is the thing Twiggy does differently, so it leads. */
function Sample() {
  return (
    <div aria-hidden className="w-full max-w-sm">
      <p className="ml-auto w-fit rounded-2xl rounded-br-md bg-white px-4 py-2.5 text-[#11261b]">Something spicy under ₹300, no peanuts</p>
      <div className="mt-4 flex items-end gap-3">
        <DishArt name="Mysore Masala Dosa" className="-mb-2 -mr-10 size-32 drop-shadow-lg sm:size-36" />
        <div className="flex-1 rotate-1 drop-shadow-xl">
          <div className="ticket print-in relative text-xs">
            <p className="pl-6 text-sm font-bold">Sweet Corner 85</p>
            <div className="ticket-rule my-2.5" />
            <p className="flex justify-between gap-2 pl-6"><span>1 x Mysore Masala Dosa</span><span>₹272</span></p>
            <div className="ticket-rule my-2.5" />
            <p className="flex justify-between pl-6 text-sm font-bold"><span>Total</span><span>₹272</span></p>
            <p className="mt-2 pl-6">Checked: veg diet, no peanut</p>
            <p className="stamp stamp-in absolute bottom-10 left-[44%] bg-[#fffcf0]/85 px-2.5 py-0.5 text-base font-bold" style={{ animationDelay: "0.7s" }}>Ordered</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthScreen({ onUser }: { onUser: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function go(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      onUser((await api<{ user: User }>(path, "POST", body)).user);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <main className="min-h-full">
      <section className="leaf-veins text-white">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-4 sm:px-6">
          <div className="flex items-center justify-between"><Wordmark onDark /><ThemeButton className="inline-flex size-11 items-center justify-center rounded-xl text-white hover:bg-white/15" /></div>
          <div className="mt-10 grid grid-cols-1 items-center gap-10 lg:mt-14 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <h1 className="max-w-xl font-display text-4xl font-extrabold leading-[1.05] sm:text-6xl">Say what you feel like eating. Genie orders it.</h1>
              <p className="mt-5 max-w-lg text-lg text-white/85">Every dish is checked against your diet and allergies, and nothing is ordered until you say yes.</p>
            </div>
            <Sample />
          </div>
        </div>
      </section>
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_25rem]">
        <section>
          <h2 className="font-display text-2xl font-extrabold">Try it as a guest</h2>
          <p className="mt-1 text-muted">Pick someone to order for. No sign-up.</p>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {GUESTS.map((g) => (
              <li key={g.title}>
                <button disabled={busy} onClick={() => go("/api/auth/demo", g.profile)} className="flex h-full w-full items-center gap-4 rounded-2xl border border-line bg-card p-4 text-left transition-colors hover:border-leaf hover:bg-leaf-soft disabled:opacity-50 sm:flex-col sm:items-start">
                  <DishArt name={g.art} className="size-16 sm:size-20" />
                  <span><span className="block font-display text-lg font-bold">Order as {g.title}</span><span className="block text-sm text-muted">{g.detail}, {g.place}</span></span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Link href="/lab" className="flex gap-3 rounded-2xl border border-line bg-card p-4 transition-colors hover:border-leaf hover:bg-leaf-soft"><Icon name="shield" className="mt-0.5 size-6 text-leaf" /><span><span className="block font-semibold">Try to break it</span><span className="block text-sm text-muted">Run eight attacks against the live server in the safety lab.</span></span></Link>
            <div className="flex gap-3 rounded-2xl border border-line bg-card p-4"><Icon name="plug" className="mt-0.5 size-6 text-leaf" /><span><span className="block font-semibold">Bring your own assistant</span><span className="block text-sm text-muted">Claude and Cursor can order here too, over MCP. Log in to get a token.</span></span></div>
          </div>
        </section>
        <section className="rounded-2xl border border-line bg-card p-5">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-paper p-1">
            {(["login", "signup"] as const).map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => { setMode(m); setError(""); }} className="min-h-10 rounded-lg text-sm font-semibold text-muted aria-pressed:bg-card aria-pressed:text-ink">{m === "login" ? "Log in" : "Sign up"}</button>
            ))}
          </div>
          <form className="grid gap-4" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const account = { email: f.get("email"), password: f.get("password") };
            void go(`/api/auth/${mode}`, mode === "login" ? account : { ...account, ...readProfile(e.currentTarget) });
          }}>
            <label className="block text-sm font-medium">Email<input name="email" type="email" required autoComplete="email" className="field mt-1" /></label>
            <label className="block text-sm font-medium">Password<input name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} className="field mt-1" /></label>
            {mode === "signup" && <ProfileFields />}
            {error && <ErrorNote>{error}</ErrorNote>}
            <button disabled={busy} className="btn-main">{mode === "login" ? "Log in" : "Create account"}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
