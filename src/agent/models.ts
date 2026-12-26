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

/**
 * One model that is really several. Free tiers run out mid-demo, so each step goes to the first provider that
 * answers, and one that failed is left alone for a minute. `onUse` reports which model actually replied.
 */
export function modelChain(models: ModelV4[], onUse: (modelId: string) => void): ModelV4 {
  async function first<T>(call: (m: ModelV4) => PromiseLike<T>): Promise<T> {
    let last: unknown = new Error("No model is configured");
    const ready = models.filter((m) => (coolingUntil.get(m.modelId) ?? 0) < Date.now());
    for (const m of ready.length ? ready : models) {
      try {
        const out = await call(m);
        onUse(m.modelId);
        return out;
      } catch (e) {
        last = e;
        coolingUntil.set(m.modelId, Date.now() + COOLDOWN_MS);
        console.warn(`[genie] ${m.modelId} failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
      }
    }
    throw last;
  }
  const withTimeout = <O extends { abortSignal?: AbortSignal }>(o: O): O => ({
    ...o, abortSignal: AbortSignal.any([AbortSignal.timeout(30_000), ...(o.abortSignal ? [o.abortSignal] : [])]),
  });
  return {
    specificationVersion: "v4", provider: "genie-chain", modelId: "chain", supportedUrls: {},
    doGenerate: (o) => first((m) => m.doGenerate(withTimeout(o))),
    doStream: (o) => first((m) => m.doStream(withTimeout(o))),
  };
}
