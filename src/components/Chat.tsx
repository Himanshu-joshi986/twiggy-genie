"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GenieMessage } from "@/agent/genie";
import { api, type OrderData, type SearchData } from "./api";
import { CuisineTiles } from "./Cuisines";
import { DishArt } from "./DishArt";
import { DishCard, Ticket, type CardDish, type TicketData, type TicketState } from "./food";
import { STATUS } from "./Moments";
import { useShop } from "./shop";
import { ToolTrace } from "./ToolTrace";
import { ErrorNote, Icon } from "./ui";

const UPDATES: Record<string, string> = {
  ACCEPTED: "accepted your order.", PREPARING: "started cooking.", OUT_FOR_DELIVERY: "handed your order to the rider. It is on the way.", DELIVERED: "delivered your order. Enjoy!", CANCELLED: "will not make this order. It is cancelled.",
};

type Out = Record<string, unknown> & { error?: string; status?: string };
type Found = { name: string; dishes: CardDish[] };
const toolsOf = (m: GenieMessage) => m.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool");
const lastOutput = (m: GenieMessage, tool: string) => toolsOf(m).findLast((t) => t.toolName === tool && t.state === "output-available" && !(t.output as Out).error)?.output as Out | undefined;

/** A ticket is live only while it is the newest one and nobody has answered it. */
function ticketStates(messages: GenieMessage[]): Map<string, TicketState> {
  const states = new Map<string, TicketState>();
  let open: string | null = null;
  messages.forEach((m, i) => {
    if (m.role !== "assistant") return;
    if (open && lastOutput(m, "place_order")?.status === "PLACED") { states.set(open, "placed"); open = null; }
    if (lastOutput(m, "preview_order")) {
      if (open) states.set(open, "replaced");
      open = m.id;
      states.set(m.id, i === messages.length - 1 ? "live" : "waiting");
    }
  });
  return states;
}

function Message({ m, last, busy, ticket }: { m: GenieMessage; last: boolean; busy: boolean; ticket?: TicketState }) {
  const { add, say, cart } = useShop();
  if (m.role === "user") return <div className="rise-in ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-leaf px-4 py-2.5 text-leaf-ink">{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</div>;
  const tools = toolsOf(m);
  const text = m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n").replace(/\*\*/g, "").trim();
  const preview = lastOutput(m, "preview_order") as unknown as TicketData | undefined;
  const search = lastOutput(m, "search_restaurants") as { results: Found[]; alternatives: Found[] } | undefined;
  const picked = new Set(preview?.cart.items.map((i) => i.dish_id));
  const options = last && !busy && search ? (search.results.length ? search.results : search.alternatives).flatMap((r) => r.dishes.slice(0, 2).map((d) => ({ d, from: r.name }))).filter(({ d }) => !picked.has(d.dish_id)).slice(0, 6) : [];
  if (m.id.startsWith("update-")) {
    const status = STATUS[m.id.split("-").at(-1)!];
    return (
      <div className="rise-in flex w-fit max-w-full items-center gap-3 rounded-2xl bg-leaf-soft py-2.5 pl-3 pr-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marigold text-[#2b1d02]"><Icon name={status?.icon ?? "bell"} className="size-6" /></span>
        <p><span className="block font-semibold leading-tight">{status?.title}</span><span className="text-sm text-muted">{text}</span></p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {tools.length > 0 && <ToolTrace parts={tools} busy={busy && last} meta={m.metadata} />}
      {preview && ticket && <Ticket t={preview} state={ticket === "live" && busy ? "waiting" : ticket} onYes={() => say("Yes, place the order")} onNo={() => say("No")} />}
      {text && <p className="max-w-xl whitespace-pre-wrap leading-relaxed">{text}</p>}
      {options.length > 0 && (
        <section aria-label={preview ? "Other dishes that fit" : "Dishes you can have"}>
          <h3 className="mb-2 text-sm font-semibold text-muted">{preview ? "Or have one of these" : "Safe for you"}</h3>
          <div className="scroll-row -mx-4 px-4 pb-2 sm:mx-0 sm:px-0">{options.map(({ d, from }) => <DishCard key={d.dish_id} d={d} from={from} disabled={busy} onAdd={() => add([d], () => say("Show me the order preview"))} />)}</div>
        </section>
      )}
      {last && !busy && ticket === "live" && !!cart?.items.length && (
        <div className="flex flex-wrap gap-2">{["Make it two", "Swap it for something less spicy", "Remove it"].map((t) => <button key={t} className="chip" onClick={() => say(t)}>{t}</button>)}</div>
      )}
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

export function Chat() {
  const { user, order, setOrder, refreshCart, setBusy: onBusy, onSay, setCuisines, setView } = useShop();
  const storeKey = `genie-chat-${user.id}`;
  const [initial] = useState<GenieMessage[]>(() => { try { return JSON.parse(sessionStorage.getItem(storeKey) ?? "[]"); } catch { return []; } });
  const transport = useMemo(() => new DefaultChatTransport<GenieMessage>({ api: "/api/chat", prepareSendMessagesRequest: ({ messages }) => ({ body: { messages: messages.slice(-20) } }) }), []);
  const { messages, sendMessage, setMessages, status, error, clearError, stop } = useChat<GenieMessage>({ transport, messages: initial });
  const [input, setInput] = useState("");
  const [ideas, setIdeas] = useState<{ text: string; art: string }[]>([]);
  const [near, setNear] = useState<SearchData | null>(null);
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
  useEffect(() => { onSay(say); }, [say, onSay]);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => { if (!busy) try { sessionStorage.setItem(storeKey, JSON.stringify(messages.slice(-30))); } catch { /* storage is full or blocked: the chat still works */ } }, [busy, messages, storeKey]);
  const reduced = typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => { if (messages.length) end.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "end" }); }, [messages, reduced]);

  // The cart panel follows each finished tool call; a placed order starts the tracker.
  const outputs = messages.flatMap((m) => m.parts.flatMap((p) => (p.type === "dynamic-tool" && p.state === "output-available" ? [p] : [])));
  const newest = outputs.at(-1);
  useEffect(() => {
    refreshCart();
    const out = newest?.output as { status?: string; order?: OrderData; order_id?: string } | undefined;
    if (newest?.toolName === "place_order" && out?.status === "PLACED" && out.order) setOrder(out.order);
    if (newest?.toolName === "cancel_order" && out?.order_id) setOrder(out as OrderData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.toolCallId]);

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

  // Suggestions come from the server, which checks that each one finds something in this city and is safe for this user.
  const fresh = messages.length === 0;
  useEffect(() => { if (fresh) api<{ ideas: { text: string; art: string }[] }>("/api/ideas").then((r) => setIdeas(r.ideas), () => {}); }, [fresh, user]);
  useEffect(() => { if (fresh) api<SearchData>("/api/restaurants?limit=8&sort=eta").then(setNear, () => {}); }, [fresh, user]);

  const lastId = messages.at(-1)?.id;
  const tickets = useMemo(() => ticketStates(messages), [messages]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div className={`mx-auto space-y-6 ${fresh ? "max-w-4xl" : "max-w-2xl"}`} aria-live="polite">
          {!messages.length ? (
            <div>
              <h1 className="font-display text-3xl font-extrabold sm:text-4xl">What are you hungry for, {user.name.split(" ")[0]}?</h1>
              <p className="mt-2 text-muted">Name a dish, a mood, a price or a time limit. English or Hinglish both work.</p>
              <ul className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {!ideas.length && [1, 2, 3, 4].map((n) => <li key={n} aria-hidden className="pulse-dot h-20 rounded-2xl bg-line" />)}
                {ideas.map(({ text, art }) => <li key={text}><button onClick={() => say(text)} className="flex h-full min-h-20 w-full items-center gap-3 rounded-2xl border border-line bg-card p-3 text-left font-medium transition-colors hover:border-leaf hover:bg-leaf-soft"><DishArt name={art} className="size-14" />{text}</button></li>)}
              </ul>
              <h2 className="mb-3 mt-8 font-display text-xl font-bold">Or pick a cuisine</h2>
              <CuisineTiles cuisines={near?.cuisines} chosen={[]} onPick={(name) => { setCuisines([name]); setView("browse"); }} />
              {!!near?.results.length && (
                <section aria-label="Quickest to reach you">
                  <h2 className="mb-3 mt-8 font-display text-xl font-bold">Quickest to reach you</h2>
                  <div className="scroll-row -mx-4 px-4 pb-2 sm:mx-0 sm:px-0">{near.results.map((r) => <DishCard key={r.restaurant_id} d={r.dishes[0]} from={r.name} stepper />)}</div>
                </section>
              )}
            </div>
          ) : (
            <button className="mx-auto block min-h-10 text-sm font-medium text-muted underline" disabled={busy} onClick={() => { setMessages([]); clearError(); }}>Start a new chat</button>
          )}
          {messages.map((m) => <Message key={m.id} m={m} last={m.id === lastId} busy={busy} ticket={tickets.get(m.id)} />)}
          {status === "submitted" && <p className="text-sm text-muted"><span aria-hidden className="pulse-dot mr-2 inline-block size-2 rounded-full bg-marigold" />Genie is thinking</p>}
          {error && <ErrorNote>{(() => { try { return JSON.parse(error.message).message; } catch { return "Genie could not answer. Please send that again."; } })()}</ErrorNote>}
          <div ref={end} />
        </div>
      </div>
      <form className="border-t border-line bg-card px-4 py-3" onSubmit={(e) => { e.preventDefault(); say(input); }}>
        <div className="mx-auto flex max-w-2xl gap-2">
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} aria-label="Message Genie" placeholder={voice.listening ? "Listening" : "Something spicy under ₹300"} className="field min-w-0 flex-1" />
          {voice.supported && <button type="button" aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak to Genie"} onClick={voice.toggle} className="btn-quiet size-11 px-0 aria-pressed:border-chilli aria-pressed:bg-chilli-soft aria-pressed:text-chilli"><Icon name={voice.listening ? "stop" : "mic"} /></button>}
          {busy ? <button type="button" className="btn-quiet" onClick={() => void stop()}>Stop</button> : <button className="btn-main" disabled={!input.trim()}><span className="hidden sm:inline">Send</span><Icon name="send" /><span className="sr-only sm:hidden">Send</span></button>}
        </div>
        {(voice.error || speak) && (
          <p role="status" className="mx-auto mt-2 max-w-2xl text-sm text-muted">{voice.error || <>Genie is reading replies aloud. <button type="button" className="font-medium text-ink underline" onClick={() => { setSpeak(false); speechSynthesis.cancel(); }}>Turn off</button></>}</p>
        )}
      </form>
    </div>
  );
}
