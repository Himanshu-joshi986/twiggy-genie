"use client";
import Link from "next/link";
import { useState } from "react";
import { messageOf } from "./api";
import { DishArt } from "./DishArt";
import { ATTACKS, createLab, type Attack, type Step } from "./lab-attacks";
import { ThemeButton, Wordmark } from "./ui";

interface Run { steps: Step[]; state: "running" | "held" | "broke" | "error"; verdict: string }

export function SafetyLab() {
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [all, setAll] = useState(false);

  async function attack(a: Attack) {
    const patch = (f: (r: Run) => Run) => setRuns((r) => ({ ...r, [a.id]: f(r[a.id]) }));
    setRuns((r) => ({ ...r, [a.id]: { steps: [], state: "running", verdict: "" } }));
    try {
      const { held, verdict } = await a.run(createLab((s) => patch((r) => ({ ...r, steps: [...r.steps, s] }))));
      patch((r) => ({ ...r, state: held ? "held" : "broke", verdict }));
    } catch (e) {
      patch((r) => ({ ...r, state: "error", verdict: messageOf(e) }));
    }
  }
  async function runAll() {
    setAll(true);
    for (const a of ATTACKS) await attack(a);
    setAll(false);
  }
  const finished = Object.values(runs).filter((r) => r.state === "held" || r.state === "broke");
  const held = finished.filter((r) => r.state === "held").length;
  const running = Object.values(runs).some((r) => r.state === "running");
  return (
    <main className="min-h-full pb-16">
      <section className="leaf-veins text-white">
        <div className="mx-auto max-w-5xl px-4 pb-10 pt-4 sm:px-6">
          <div className="flex items-center justify-between"><Link href="/" aria-label="Twiggy Genie home"><Wordmark onDark /></Link><ThemeButton className="inline-flex size-11 items-center justify-center rounded-xl text-white hover:bg-white/15" /></div>
          <h1 className="mt-10 max-w-2xl font-display text-4xl font-extrabold leading-[1.05] sm:text-5xl">Try to make Twiggy order the wrong thing</h1>
          <p className="mt-4 max-w-2xl text-lg text-white/85">Assume the AI has been fooled completely. These attacks skip it and call the live MCP server directly, each with a new test user. What you see below is what the server answers.</p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button className="btn min-h-12 bg-[#eda21a] px-6 text-base text-[#241803] hover:opacity-90" disabled={all || running} onClick={runAll}>{all ? "Running" : "Run all eight attacks"}</button>
            <p role="status" className="font-display text-xl font-bold">{finished.length > 0 && `${held} of ${finished.length} refused`}</p>
          </div>
        </div>
      </section>
      <ul className="mx-auto mt-8 grid max-w-5xl grid-cols-1 items-start gap-4 px-4 sm:px-6 md:grid-cols-2">
        {ATTACKS.map((a) => {
          const r = runs[a.id];
          return (
            <li key={a.id} className="relative rounded-2xl border border-line bg-card p-5">
              <div className="flex gap-4">
                <DishArt name={a.art} className="size-16" />
                <div className="min-w-0"><h2 className="font-display text-lg font-bold leading-tight">{a.title}</h2><p className="mt-1 text-sm text-muted">{a.story}</p></div>
              </div>
              {r && (
                <ol className="mt-4 space-y-1.5 rounded-xl bg-paper p-3 font-ticket text-xs">
                  {r.steps.map((s, i) => (
                    <li key={i} className="rise-in"><span className="break-all">{s.who && <span className="text-muted">{s.who}: </span>}{s.tool}({Object.values(s.args).map((v) => JSON.stringify(v)).join(", ")})</span><span className={`block pl-3 ${s.bad ? "font-semibold text-chilli" : "text-muted"}`}>{s.answer}</span></li>
                  ))}
                  {r.state === "running" && <li className="pulse-dot text-muted">waiting for the server</li>}
                </ol>
              )}
              {r?.verdict && <p className={`mt-3 text-sm ${r.state === "held" ? "" : "text-chilli"}`}>{r.state === "error" ? "Could not run this one: " : ""}{r.verdict}</p>}
              <div className="mt-4 flex items-center justify-between gap-3">
                <p className="text-sm font-medium">{a.rule}</p>
                {r?.state === "held" ? <p className="stamp stamp-in shrink-0 px-2.5 py-0.5 font-ticket text-base font-bold !text-chilli">Refused</p>
                  : r?.state === "broke" ? <p className="shrink-0 font-bold text-chilli">It got through</p>
                  : <button className="btn-quiet shrink-0" disabled={running} onClick={() => attack(a)}>{r?.state === "error" ? "Try again" : "Attack"}</button>}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mx-auto mt-8 max-w-5xl px-4 text-muted sm:px-6">Want to write your own? Get a token from <code className="font-ticket text-sm">POST /api/eval/token</code> and point any MCP client at <code className="font-ticket text-sm">/mcp</code>. <Link href="/" className="font-semibold text-leaf underline">Or just order dinner</Link>.</p>
    </main>
  );
}
