import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

type Model = Exclude<LanguageModel, string>;
type ModelV4 = Extract<Model, { specificationVersion: "v4" }>;

const PROVIDERS: Record<string, { key: string; make: (key: string, id: string) => Model }> = {
  google: { key: "GOOGLE_GENERATIVE_AI_API_KEY", make: (apiKey, id) => createGoogle({ apiKey })(id) },
  groq: { key: "GROQ_API_KEY", make: (apiKey, id) => createGroq({ apiKey })(id) },
  openrouter: { key: "OPENROUTER_API_KEY", make: (apiKey, id) => createOpenRouter({ apiKey })(id) as Model },
};
const DEFAULT_CHAIN = "google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,google:gemini-3.5-flash,groq:openai/gpt-oss-20b";

/** Models to try, in order. Entries without an API key are skipped. */
export function configuredModels(): ModelV4[] {
  return (process.env.GENIE_MODELS || DEFAULT_CHAIN).split(",").flatMap((entry) => {
    const [provider, ...rest] = entry.trim().split(":");
    const p = PROVIDERS[provider];
    const key = p && process.env[p.key];
    return key ? [p.make(key, rest.join(":")) as ModelV4] : [];
  });
}

const coolingUntil = new Map<string, number>();
const COOLDOWN_MS = 60_000;
/** A per-minute limit often clears in seconds. Waiting that long beats dropping to the backup engine. */
const MAX_WAIT_MS = 12_000;
function cooldown(e: unknown) {
  const after = Number((e as { responseHeaders?: Record<string, string> })?.responseHeaders?.["retry-after"]);
  return after > 0 ? after * 1000 + 250 : COOLDOWN_MS;
}

/**
 * One model that is really several. Free tiers run out mid-demo, so each step goes to the first provider that
 * answers, and one that failed is left alone for as long as it asks. `onUse` reports which model actually replied.
 */
export function modelChain(models: ModelV4[], onUse: (modelId: string) => void): ModelV4 {
  async function first<T>(signal: AbortSignal | undefined, call: (m: ModelV4) => PromiseLike<T>): Promise<T> {
    let last: unknown = new Error("No model is configured");
    const until = (m: ModelV4) => coolingUntil.get(m.modelId) ?? 0;
    const deadline = Date.now() + MAX_WAIT_MS;
    for (;;) {
      // The best model that is free now, or else the one that will be free soonest.
      const m = models.find((x) => until(x) <= Date.now()) ?? [...models].sort((a, b) => until(a) - until(b))[0];
      if (until(m) > deadline) break;
      if (until(m) > Date.now()) await new Promise((r) => setTimeout(r, until(m) - Date.now()));
      try {
        const out = await call(m);
        onUse(m.modelId);
        return out;
      } catch (e) {
        if (signal?.aborted) throw e; // the user pressed Stop: nothing is wrong with the model
        last = e;
        coolingUntil.set(m.modelId, Date.now() + cooldown(e));
        console.warn(`[genie] ${m.modelId} failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
      }
    }
    throw last;
  }
  const withTimeout = <O extends { abortSignal?: AbortSignal }>(o: O): O => ({
    ...o, abortSignal: AbortSignal.any([AbortSignal.timeout(30_000), ...(o.abortSignal ? [o.abortSignal] : [])]),
  });
  // Picking a dish needs little deliberation, and reasoning tokens count against the same limit.
  const tuned = <O extends object>(m: ModelV4, o: O): O => (m.modelId.startsWith("openai/gpt-oss") ? { ...o, providerOptions: { groq: { reasoningEffort: "low" } } } : o);
  return {
    specificationVersion: "v4", provider: "genie-chain", modelId: "chain", supportedUrls: {},
    doGenerate: (o) => first(o.abortSignal, (m) => m.doGenerate(tuned(m, withTimeout(o)))),
    doStream: (o) => first(o.abortSignal, (m) => m.doStream(tuned(m, withTimeout(o)))),
  };
}
