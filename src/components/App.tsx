"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, messageOf, rupees, type CartData, type OrderData, type User } from "./api";
import { AuthScreen } from "./AuthScreen";
import { CartPanel } from "./CartPanel";
import { Chat } from "./Chat";
import { ProfileFields, readProfile } from "./ProfileFields";
import { Dialog, ErrorNote, Wordmark } from "./ui";

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => { api<{ user: User }>("/api/me").then((r) => setUser(r.user), () => setUser(null)); }, []);
  if (user === undefined) return <main className="grid h-full place-items-center"><Wordmark /></main>;
  return user ? <Home key={user.id} user={user} setUser={setUser} /> : <AuthScreen onUser={setUser} />;
}

function Home({ user, setUser }: { user: User; setUser: (u: User | null) => void }) {
  const [cart, setCart] = useState<CartData | null>(null);
  const [order, setOrder] = useState<OrderData | null>(null);
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const say = useRef<((t: string) => void) | null>(null);
  const refreshCart = useCallback(() => { api<CartData>("/api/cart").then(setCart, () => {}); }, []);

  useEffect(() => {
    api<{ recent_orders: OrderData[] }>("/api/orders").then((r) => {
      const o = r.recent_orders[0];
      if (o && o.status !== "DELIVERED" && o.status !== "CANCELLED") setOrder(o);
    }, () => {});
    // Friends on a group link, or Claude over MCP, can change this cart too.
    const t = setInterval(() => { if (!document.hidden) refreshCart(); }, 10_000);
    return () => clearInterval(t);
  }, [refreshCart]);

  const count = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const panel = <CartPanel user={user} cart={cart} order={order} busy={busy} setCart={setCart} setOrder={setOrder} onReview={() => { setCartOpen(false); say.current?.("Show me the order preview"); }} />;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-line bg-card px-4 py-2.5">
        <Wordmark />
        <nav className="flex gap-2">
          <button className="btn-quiet hidden sm:inline-flex" onClick={() => setDialog("connect")}>Use in Claude or Cursor</button>
          <button className="btn-quiet" onClick={() => setDialog("profile")}>Profile</button>
          <button className="btn-quiet lg:hidden" aria-expanded={cartOpen} onClick={() => setCartOpen(!cartOpen)}>{cartOpen ? "Chat" : `Cart${count ? ` ${count}, ${rupees(cart!.total)}` : ""}`}</button>
        </nav>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className={`min-w-0 flex-1 ${cartOpen ? "hidden lg:block" : ""}`}><Chat user={user} order={order} setOrder={setOrder} refreshCart={refreshCart} onBusy={setBusy} sayRef={say} /></main>
        <aside className={`w-full overflow-y-auto border-line p-4 lg:block lg:w-96 lg:border-l ${cartOpen ? "" : "hidden"}`}>{panel}</aside>
      </div>
      {dialog === "profile" && <ProfileDialog user={user} onClose={() => setDialog(null)} onSaved={(u) => { setUser(u); refreshCart(); setDialog(null); }} onLogout={() => api("/api/auth/logout", "POST").finally(() => setUser(null))} onConnect={() => setDialog("connect")} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function ProfileDialog({ user, onClose, onSaved, onLogout, onConnect }: { user: User; onClose: () => void; onSaved: (u: User) => void; onLogout: () => void; onConnect: () => void }) {
  const [error, setError] = useState("");
  return (
    <Dialog title="Profile" onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); api<{ user: User }>("/api/me", "PUT", readProfile(e.currentTarget)).then((r) => onSaved(r.user), (x) => setError(messageOf(x))); }}>
        <ProfileFields user={user} />
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" className="btn-quiet" onClick={onLogout}>Log out</button>
          <button type="button" className="btn-quiet sm:hidden" onClick={onConnect}>Use in Claude or Cursor</button>
          <button className="btn-main">Save profile</button>
        </div>
      </form>
    </Dialog>
  );
}

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState("");
  const [note, setNote] = useState("");
  const url = `${location.origin}/mcp`;
  const configs = [
    ["Cursor", JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)],
    ["Claude Desktop", JSON.stringify({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${AUTH}"], env: { AUTH: `Bearer ${token}` } } } }, null, 2)],
    ["Claude Code", `claude mcp add --transport http twiggy ${url} --header "Authorization: Bearer ${token}"`],
  ];
  return (
    <Dialog title="Use Twiggy in your own assistant" onClose={onClose}>
      <p className="text-sm">Twiggy is an MCP server at <code className="rounded bg-card px-1">{url}</code>. A token lets an assistant order as you, with the same diet, allergy and confirmation rules.</p>
      {!token ? <button className="btn-main mt-4" onClick={() => api<{ token: string }>("/api/me/token", "POST").then((r) => setToken(r.token), (e) => setNote(messageOf(e)))}>Create my token</button> : (
        <div className="mt-4 space-y-4">
          <p className="rounded-lg bg-marigold-soft px-3 py-2 text-sm">Copy this now, it is shown once. It works for 60 days. Anyone who has it can order as you.</p>
          {configs.map(([name, text]) => (
            <div key={name}>
              <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{name}</h3><button className="btn-quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setNote(`Copied the ${name} setup.`), () => setNote("Select the text and copy it."))}>Copy</button></div>
              <pre className="mt-1 overflow-x-auto rounded-lg border border-line bg-card p-3 text-xs">{text}</pre>
            </div>
          ))}
        </div>
      )}
      {note && <p role="status" className="mt-3 text-sm text-muted">{note}</p>}
    </Dialog>
  );
}
