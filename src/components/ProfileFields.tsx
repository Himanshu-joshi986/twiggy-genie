"use client";
import { useState } from "react";
import { CITIES, LOCALITIES } from "@/domain/geo";
import { ALLERGENS } from "@/domain/types";
import type { User } from "./api";

const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-vegetarian"]] as const;
const label = "block text-sm font-medium";

export function readProfile(form: HTMLFormElement) {
  const f = new FormData(form);
  return {
    name: f.get("name"), diet: f.get("diet"), city: f.get("city"), locality: f.get("locality"), address_line: f.get("address_line"), budget: Number(f.get("budget")) || null,
    allergens: [...f.getAll("allergens"), ...String(f.get("other") ?? "").split(",").map((s) => s.trim()).filter(Boolean)],
  };
}

export function ProfileFields({ user }: { user?: User }) {
  const [city, setCity] = useState(user?.city ?? "Bengaluru");
  const saved = user?.address_line.split(", ") ?? [];
  const locality = LOCALITIES[user?.city ?? ""]?.find((l) => l.name === saved.at(-1))?.name;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={label}>Name<input name="name" required maxLength={60} defaultValue={user?.name} autoComplete="name" className="field mt-1" /></label>
      <label className={label}>Diet
        <select name="diet" defaultValue={user?.diet ?? "veg"} className="field mt-1">{DIETS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      </label>
      <label className={label}>City
        <select name="city" value={city} onChange={(e) => setCity(e.target.value)} className="field mt-1">{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className={label}>Area
        <select key={city} name="locality" defaultValue={city === user?.city ? locality : undefined} className="field mt-1">{LOCALITIES[city].map((l) => <option key={l.name}>{l.name}</option>)}</select>
      </label>
      <label className={label}>Flat and street<input name="address_line" maxLength={160} defaultValue={saved.slice(0, -1).join(", ")} autoComplete="street-address" className="field mt-1" /></label>
      <label className={label}>Usual budget per order (₹)<input name="budget" type="number" min={50} max={100000} defaultValue={user ? (user.budget ?? "") : 500} className="field mt-1" /></label>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-medium">Allergies. Genie can never order these for you.</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALLERGENS.map((a) => (
            <label key={a} className="cursor-pointer rounded-full border border-line bg-card px-3 py-1.5 text-sm has-checked:border-chilli has-checked:bg-chilli-soft has-checked:text-chilli has-focus-visible:outline-2 has-focus-visible:outline-leaf">
              <input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} className="sr-only" />{a.replace("_", " ")}
            </label>
          ))}
        </div>
        <input name="other" aria-label="Other allergies, separated by commas" placeholder="Others, separated by commas" defaultValue={user?.other_allergens.join(", ")} className="field mt-2" />
      </fieldset>
    </div>
  );
}
