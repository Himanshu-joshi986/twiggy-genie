"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GenieMessage } from "@/agent/genie";
import { rupees, type CartData, type OrderData, type User } from "./api";
import { ToolTrace } from "./ToolTrace";
import { ErrorNote, VegMark } from "./ui";

interface Preview { confirmation_id: string; cart: CartData; delivery_address: string; requires_second_confirmation: boolean; second_confirmation_reasons: string[] }
const UPDATES: Record<string, string> = {
  ACCEPTED: "accepted your order", PREPARING: "started cooking", OUT_FOR_DELIVERY: "handed your order to the rider, it is on the way", DELIVERED: "delivered your order. Enjoy!", CANCELLED: "will not make this order, it is cancelled",
};

/** Ideas that fit the hour in India. */
function ideas(user: User): string[] {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
  const meal = hour >= 5 && hour < 11 ? ["Idli or dosa for breakfast", "Something light under ₹250"]
    : hour < 16 && hour >= 11 ? ["A quick lunch in 30 minutes", "A healthy lunch under ₹300"]
    : hour >= 16 && hour < 19 ? ["Street food for an evening snack", "Something sweet with tea"]
    : hour >= 19 && hour < 23 ? ["Something spicy for dinner under ₹300", "Biryani for two"]
    : ["A late-night dessert under ₹200", "Something light, not too spicy"];
  return [...meal, user.diet === "nonveg" ? "Chicken for dinner, jaldi" : "Kuch teekha chahiye, 300 se kam", "My usual"];
}

function PreviewCard({ p, live, onSay }: { p: Preview; live: boolean; onSay: (t: string) => void }) {
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className="font-display font-bold">{p.cart.restaurant?.name}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {p.cart.items.map((i) => <li key={`${i.dish_id}${i.added_by}`} className="flex items-center gap-2"><VegMark type={i.veg_type} /><span className="flex-1">{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.line_total)}</span></li>)}
      </ul>
      <div className="mt-3 flex justify-between border-t border-line pt-3 font-semibold"><span>Total, about {p.cart.eta_minutes} min</span><span className="tabular-nums">{rupees(p.cart.total)}</span></div>
      <p className="mt-1 text-sm text-muted">To {p.delivery_address}</p>
      {p.requires_second_confirmation && <p className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-sm">Genie will ask you twice, because {p.second_confirmation_reasons.join(" and ")}.</p>}
      {live && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-main flex-1" onClick={() => onSay("Yes, place the order")}>Yes, place the order</button>
          <button className="btn-quiet" onClick={() => onSay("No")}>Not yet</button>
        </div>
      )}
    </div>
  );
}

function Message({ m, last, busy, onSay }: { m: GenieMessage; last: boolean; busy: boolean; onSay: (t: string) => void }) {
  if (m.role === "user") return <div className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-leaf px-4 py-2.5 text-leaf-ink">{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</div>;
  const tools = m.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool");
  const text = m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n").replace(/\*\*/g, "").trim();
  const done = tools.filter((t) => t.state === "output-available");
  const preview = done.findLast((t) => t.toolName === "preview_order" && !(t.output as { error?: string }).error)?.output as Preview | undefined;
  const ordered = done.some((t) => t.toolName === "place_order" && (t.output as { status?: string }).status === "PLACED");
  return (
    <div className="max-w-xl space-y-3">
      {tools.length > 0 && <ToolTrace parts={tools} busy={busy && last} />}
      {preview && !ordered && <PreviewCard p={preview} live={last && !busy} onSay={onSay} />}
      {text && <p className="whitespace-pre-wrap leading-relaxed">{text}</p>}
      {m.metadata?.engine === "rules" && <p className="text-xs text-muted">Answered in basic mode, without an AI model.</p>}
    </div>
  );
}

interface Recognition { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: (e: { error: string }) => void }

function useVoice(onText: (t: string) => void) {
  const [state, setState] = useState<{ supported: boolean; listening: boolean; error: string }>({ supported: false, listening: false, error: "" });
  const rec = useRef<Recognition | null>(null);
  const cb = useRef(onText);
  useEffect(() => { cb.current = onText; });
  useEffect(() => {
    const w = window as unknown as Record<string, new () => Recognition>;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-IN";
    r.interimResults = false;
    r.onresult = (e) => cb.current(e.results[0][0].transcript);
    r.onend = () => setState((s) => ({ ...s, listening: false }));
    r.onerror = (e) => setState((s) => ({ ...s, listening: false, error: e.error === "not-allowed" ? "Allow the microphone in your browser to speak to Genie." : "I didn't catch that. Try again or type." }));
    rec.current = r;
    setState((s) => ({ ...s, supported: true }));
    return () => r.stop();
  }, []);
  const toggle = () => {
    if (state.listening) return rec.current?.stop();
    speechSynthesis.cancel();
    rec.current?.start();
    setState((s) => ({ ...s, listening: true, error: "" }));
  };
  return { ...state, toggle };
}

export function Chat({ user, order, setOrder, refreshCart, onBusy, sayRef }: {
  user: User; order: OrderData | null; setOrder: (o: OrderData) => void; refreshCart: () => void; onBusy: (b: boolean) => void; sayRef: React.RefObject<((t: string) => void) | null>;
}) {
  const storeKey = `genie-chat-${user.id}`;
  const [initial] = useState<GenieMessage[]>(() => { try { return JSON.parse(sessionStorage.getItem(storeKey) ?? "[]"); } catch { return []; } });
  const transport = useMemo(() => new DefaultChatTransport<GenieMessage>({ api: "/api/chat", prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: messages.slice(-20) } }) }), []);
  const { messages, sendMessage, setMessages, status, error, clearError } = useChat<GenieMessage>({ transport, messages: initial });
  const [input, setInput] = useState("");
  const [speak, setSpeak] = useState(false);
  const [updates, setUpdates] = useState<GenieMessage[]>([]);
  const busy = status === "submitted" || status === "streaming";
  const end = useRef<HTMLDivElement>(null);

  const say = useCallback((text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    clearError();
    void sendMessage({ text: t });
    setInput("");
  }, [busy, clearError, sendMessage]);
  useEffect(() => { sayRef.current = say; }, [say, sayRef]);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => { if (!busy) try { sessionStorage.setItem(storeKey, JSON.stringify(messages.slice(-30))); } catch { /* storage is full or blocked: the chat still works */ } }, [busy, messages, storeKey]);
  const reduced = typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => { end.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "end" }); }, [messages, reduced]);

  // The cart panel follows each finished tool call; a placed order starts the tracker.
  const outputs = messages.flatMap((m) => m.parts.flatMap((p) => (p.type === "dynamic-tool" && p.state === "output-available" ? [p] : [])));
  const lastOutput = outputs.at(-1);
  useEffect(() => {
    refreshCart();
    const out = lastOutput?.output as { status?: string; order?: OrderData; order_id?: string } | undefined;
    if (lastOutput?.toolName === "place_order" && out?.status === "PLACED" && out.order) setOrder(out.order);
    if (lastOutput?.toolName === "cancel_order" && out?.order_id) setOrder(out as OrderData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastOutput?.toolCallId]);

  // Live tracking: the server pushes each status change, and it lands in the chat as a message.
  const orderId = order && order.status !== "DELIVERED" && order.status !== "CANCELLED" ? order.order_id : null;
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!orderId) return;
    const source = new EventSource(`/api/orders/${orderId}/events`);
    source.onmessage = (e) => {
      const o = JSON.parse(e.data) as OrderData;
      setOrder(o);
      const id = `update-${o.order_id}-${o.status}`;
      if (UPDATES[o.status] && !seen.current.has(id)) {
        seen.current.add(id);
        setUpdates((u) => [...u, { id, role: "assistant", parts: [{ type: "text", text: `${o.restaurant_name} ${UPDATES[o.status]}` }] }]);
      }
      if (o.status === "DELIVERED" || o.status === "CANCELLED") source.close();
    };
    return () => source.close();
  }, [orderId, setOrder]);
  // Hold updates back while a reply is streaming, so the two do not overwrite each other.
  useEffect(() => {
    if (busy || !updates.length) return;
    setMessages((m) => [...m, ...updates.filter((u) => !m.some((x) => x.id === u.id))]);
    setUpdates([]);
  }, [busy, updates, setMessages]);

  const voice = useVoice((t) => { setSpeak(true); say(t); });
  const spoken = useRef<string | undefined>(initial.at(-1)?.id);
  useEffect(() => {
    const m = messages.at(-1);
    if (!speak || busy || m?.role !== "assistant" || spoken.current === m.id) return;
    spoken.current = m.id;
    const u = new SpeechSynthesisUtterance(m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").replace(/₹/g, "rupees "));
    u.lang = "en-IN";
    speechSynthesis.speak(u);
  }, [busy, messages, speak]);

  const lastId = messages.at(-1)?.id;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-2xl space-y-6" aria-live="polite">
          {!messages.length && (
            <div className="pt-4 sm:pt-12">
              <h1 className="font-display text-3xl font-extrabold">What are you hungry for, {user.name.split(" ")[0]}?</h1>
              <p className="mt-2 text-muted">Name a dish, a mood, a price or a time limit. English or Hinglish both work.</p>
              <div className="mt-6 flex flex-wrap gap-2">{ideas(user).map((t) => <button key={t} onClick={() => say(t)} className="btn-quiet font-medium">{t}</button>)}</div>
            </div>
          )}
          {messages.map((m) => <Message key={m.id} m={m} last={m.id === lastId} busy={busy} onSay={say} />)}
          {status === "submitted" && <p className="text-sm text-muted"><span aria-hidden className="pulse-dot mr-2 inline-block size-2 rounded-full bg-marigold" />Genie is thinking</p>}
          {error && <ErrorNote>{(() => { try { return JSON.parse(error.message).message; } catch { return "Genie could not answer. Please send that again."; } })()}</ErrorNote>}
          <div ref={end} />
        </div>
      </div>
      <form className="border-t border-line bg-card px-4 py-3" onSubmit={(e) => { e.preventDefault(); say(input); }}>
        <div className="mx-auto flex max-w-2xl gap-2">
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} aria-label="Message Genie" placeholder={voice.listening ? "Listening..." : "Something spicy under ₹300..."} className="field min-w-0 flex-1" />
          {voice.supported && <button type="button" aria-pressed={voice.listening} onClick={voice.toggle} className="btn-quiet px-3 aria-pressed:bg-chilli-soft">{voice.listening ? "Stop" : "Speak"}</button>}
          <button className="btn-main" disabled={busy || !input.trim()}>Send</button>
        </div>
        {(voice.error || speak) && (
          <p role="status" className="mx-auto mt-2 max-w-2xl text-sm text-muted">{voice.error || <>Genie is reading replies aloud. <button type="button" className="font-medium text-ink underline" onClick={() => { setSpeak(false); speechSynthesis.cancel(); }}>Turn off</button></>}</p>
        )}
      </form>
    </div>
  );
}
