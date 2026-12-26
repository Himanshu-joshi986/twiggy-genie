import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { baseName, drawnDishes } from "../src/components/DishArt";

it("every dish in the dataset has its own drawing", () => {
  const names = (JSON.parse(readFileSync("data/dishes.json", "utf8")) as { name: string }[]).map((d) => baseName(d.name));
  expect([...new Set(names)].filter((n) => !drawnDishes.includes(n))).toEqual([]);
});
