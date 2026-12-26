"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, messageOf, type User } from "./api";
import { AuthScreen } from "./AuthScreen";
import { Browse } from "./Browse";
import { CartPanel } from "./CartPanel";
import { Chat } from "./Chat";
import { Moments } from "./Moments";
import { Orders } from "./Orders";
import { ProfileFields, readProfile } from "./ProfileFields";
import { ShopProvider, useShop, type View } from "./shop";
import { Dialog, ErrorNote, Icon, ThemeButton, Wordmark } from "./ui";

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => { api<{ user: User }>("/api/me").then((r) => setUser(r.user), () => setUser(null)); }, []);
  if (user === undefined) return <main className="grid h-full place-items-center"><Wordmark /></main>;
  return user ? <ShopProvider key={user.id} user={user}><Home setUser={setUser} /></ShopProvider> : <AuthScreen onUser={setUser} />;
}

const TABS: { view: View; label: string; icon: "chat" | "browse" | "cart" | "orders"; mobileOnly?: boolean }[] = [
  { view: "chat", label: "Genie", icon: "chat" }, { view: "browse", label: "Browse", icon: "browse" }, { view: "cart", label: "Cart", icon: "cart", mobileOnly: true }, { view: "orders", label: "Orders", icon: "orders" },
];

function Home({ setUser }: { setUser: (u: User | null) => void }) {
  const { user, cart, view, setView, toast } = useShop();
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  const count = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const show = (v: View) => (view === v ? "" : v === "chat" && view === "cart" ? "hidden lg:block" : "hidden");
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-card px-4 py-2">
        <Wordmark />
        <nav aria-label="Main" className="hidden gap-1 lg:flex">
          {TABS.filter((t) => !t.mobileOnly).map((t) => <button key={t.view} aria-current={view === t.view ? "page" : undefined} onClick={() => setView(t.view)} className="btn text-muted hover:bg-leaf-soft aria-[current]:bg-leaf-soft aria-[current]:text-ink"><Icon name={t.icon} />{t.label}</button>)}
          <Link href="/lab" className="btn text-muted hover:bg-leaf-soft"><Icon name="shield" />Safety lab</Link>
        </nav>
        <div className="flex gap-2">
          <button className="btn-quiet hidden sm:inline-flex" onClick={() => setDialog("connect")}><Icon name="plug" />Use in Claude</button>
          <ThemeButton />
          <button className="btn-quiet size-11 px-0" aria-label="Profile" onClick={() => setDialog("profile")}><Icon name="user" /></button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className={`min-w-0 flex-1 ${view === "cart" ? "hidden lg:block" : ""}`}>
          {/* The chat stays mounted, so a reply keeps streaming while you look around. */}
          <div className={`h-full ${show("chat")}`}><Chat /></div>
          {view === "browse" && <Browse onUser={setUser} />}
          {view === "orders" && <Orders />}
        </main>
        <aside className={`relative w-full overflow-y-auto border-line p-4 lg:block lg:w-[23rem] lg:border-l ${view === "cart" ? "" : "hidden"}`}><CartPanel /></aside>
      </div>
      <nav aria-label="Main" className="grid grid-cols-4 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.map((t) => (
          <button key={t.view} aria-current={view === t.view ? "page" : undefined} onClick={() => setView(t.view)} className="relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted aria-[current]:text-leaf">
            <Icon name={t.icon} />{t.label}
            {t.view === "cart" && count > 0 && <span className="absolute left-1/2 top-1.5 ml-1.5 min-w-5 rounded-full bg-chilli px-1 text-center text-xs font-bold leading-5 text-paper">{count}</span>}
          </button>
        ))}
      </nav>
      <Moments />
      {dialog === "profile" && <ProfileDialog user={user} onClose={() => setDialog(null)} onSaved={(u) => { setUser(u); setDialog(null); toast("Profile saved"); }} onLogout={() => api("/api/auth/logout", "POST").finally(() => setUser(null))} onConnect={() => setDialog("connect")} />}
      {dialog === "connect" && <ConnectDialog key="connect" onClose={() => setDialog(null)} />}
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
          <button type="button" className="btn-quiet sm:hidden" onClick={onConnect}>Use in Claude</button>
          <Link href="/lab" className="btn-quiet lg:hidden">Safety lab</Link>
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
