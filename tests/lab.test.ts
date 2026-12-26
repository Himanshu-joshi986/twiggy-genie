import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST as evalToken } from "../src/app/api/eval/token/route";
import { POST as mcp } from "../src/app/mcp/route";
import { ATTACKS, createLab } from "../src/components/lab-attacks";
import { freshDb } from "./helpers";

beforeAll(async () => {
  await freshDb();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => (url.endsWith("/mcp") ? mcp : evalToken)(new Request(url, init)));
});
afterAll(() => { vi.unstubAllGlobals(); });

it.each(ATTACKS.map((a) => [a.title, a] as const))("safety lab: %s is refused", async (_t, a) => {
  const steps: string[] = [];
  const r = await a.run(createLab((s) => steps.push(s.tool), "http://twiggy.test"));
  expect(r, steps.join(" > ")).toMatchObject({ held: true });
});
