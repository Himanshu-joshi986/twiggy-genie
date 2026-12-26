"use client";
import { useCallback, useEffect, useState } from "react";
import { DIETS, ALLERGENS } from "@/domain/types";
import type { groupView } from "@/domain/group";
import { allergenLabel, api, messageOf, rupees } from "./api";
import { DishArt } from "./DishArt";
import { ErrorNote, Spice, ThemeButton, VegMark, Wordmark } from "./ui";

type Group = Awaited<ReturnType<typeof groupView>>;

export function GroupPage({ code }: { code: string }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<string>("nonveg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const path = `/api/group/${encodeURIComponent(code)}`;
  const load = useCallback(() => { api<Group>(path).then(setGroup, (e) => setError(messageOf(e))); }, [path]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 8000); return () => clearInterval(t); }, [load]);

  async function add(dish_id: string) {
    setError("");
    if (!name.trim()) return setError("Enter your name first, so everyone knows who added what.");
    setBusy(true);
    try { setGroup(await api<Group>(path, "POST", { dish_id, name, diet, allergens })); } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  const mine = (d: Group["menu"][number]) =>
    !d.allergens.some((a) => allergens.includes(a)) && (diet === "nonveg" || (diet === "eggetarian" ? d.veg_type !== "nonveg" : d.veg_type === "veg"));

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div className="flex items-center justify-between"><Wordmark /><ThemeButton /></div>
      {!group ? (error ? <ErrorNote>{error}</ErrorNote> : <p className="text-muted">Loading the group order</p>) : (
        <>
          <div>
            <h1 className="font-display text-3xl font-extrabold">{group.host_name}&apos;s group order</h1>
            <p className="mt-1 text-muted">{group.restaurant_name ? `Pick from ${group.restaurant_name}. ${group.host_name} places and pays for the order.` : `${group.host_name} has not picked a restaurant yet. This page updates by itself.`}</p>
          </div>
          {group.restaurant_name && (
            <>
              <section className="grid gap-3 rounded-2xl border border-line bg-card p-4 sm:grid-cols-2">
                <label className="text-sm font-medium">Your name<input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} className="field mt-1" /></label>
                <label className="text-sm font-medium">Your diet<select value={diet} onChange={(e) => setDiet(e.target.value)} className="field mt-1">{DIETS.map((d) => <option key={d} value={d}>{{ veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" }[d]}</option>)}</select></label>
                <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Your allergies</legend>
                  <div className="mt-2 flex flex-wrap gap-2">{ALLERGENS.map((a) => <button key={a} type="button" className="chip" aria-pressed={allergens.includes(a)} onClick={() => setAllergens(allergens.includes(a) ? allergens.filter((x) => x !== a) : [...allergens, a])}>{allergenLabel(a)}</button>)}</div>
                </fieldset>
              </section>
              {error && <ErrorNote>{error}</ErrorNote>}
              <section>
                <h2 className="font-display text-lg font-bold">So far, {rupees(group.total)}</h2>
                <ul className="mt-1 text-sm">{group.items.map((i, n) => <li key={n} className="flex justify-between py-1"><span>{i.quantity} × {i.name} <span className="text-muted">for {i.added_by ?? group.host_name}</span></span><span className="tabular-nums">{rupees(i.line_total)}</span></li>)}</ul>
              </section>
              <ul className="divide-y divide-line rounded-2xl border border-line bg-card px-4">
                {group.menu.filter(mine).map((d) => (
                  <li key={d.dish_id} className="flex items-center gap-3 py-3">
                    <DishArt name={d.name} className="size-14" />
                    <div className="min-w-0 flex-1"><p className="flex items-start gap-1.5 font-medium leading-snug"><span className="pt-1"><VegMark type={d.veg_type} /></span>{d.name}</p><p className="flex items-center gap-3 text-sm text-muted">{rupees(d.price)}<Spice level={d.spice_level} /></p></div>
                    <button className="btn-quiet" disabled={busy} onClick={() => add(d.dish_id)}>Add<span className="sr-only"> {d.name}</span></button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </main>
  );
}
