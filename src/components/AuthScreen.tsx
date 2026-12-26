"use client";
import { useState } from "react";
import { api, messageOf, type User } from "./api";
import { ProfileFields, readProfile } from "./ProfileFields";
import { ErrorNote, Wordmark } from "./ui";

const GUESTS = [
  { title: "Asha", detail: "Vegetarian, peanut allergy, Bengaluru", profile: { name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 } },
  { title: "Kabir", detail: "Eats everything except shellfish, Chennai", profile: { name: "Kabir", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 } },
  { title: "Mehul", detail: "Jain, no gluten, Mumbai", profile: { name: "Mehul", diet: "jain", allergens: ["gluten"], city: "Mumbai", budget: 600 } },
];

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
    <main className="mx-auto grid min-h-full max-w-5xl content-center gap-10 px-4 py-10 lg:grid-cols-[1fr_26rem]">
      <section>
        <Wordmark />
        <h1 className="mt-8 max-w-lg font-display text-4xl font-extrabold leading-tight sm:text-5xl">Say what you feel like eating. Genie orders it.</h1>
        <p className="mt-4 max-w-md text-muted">Your diet and allergies are checked on every dish, and nothing is ordered until you say yes.</p>
        <h2 className="mt-10 text-sm font-semibold">Try it now, no sign-up</h2>
        <ul className="mt-3 grid max-w-md gap-2">
          {GUESTS.map((g) => (
            <li key={g.title}>
              <button disabled={busy} onClick={() => go("/api/auth/demo", g.profile)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 text-left hover:border-leaf disabled:opacity-50">
                <span><span className="block font-semibold">Order as {g.title}</span><span className="block text-sm text-muted">{g.detail}</span></span>
                <span aria-hidden className="text-leaf">→</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="self-center rounded-2xl border border-line bg-card p-5">
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-paper p-1">
          {(["login", "signup"] as const).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => { setMode(m); setError(""); }} className="rounded-md py-2 text-sm font-semibold text-muted aria-pressed:bg-card aria-pressed:text-ink">{m === "login" ? "Log in" : "Sign up"}</button>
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
    </main>
  );
}
