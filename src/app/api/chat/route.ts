import { createUIMessageStreamResponse, safeValidateUIMessages } from "ai";
import { runGenie, textOf, type GenieMessage } from "@/agent/genie";
import { DomainError } from "@/domain/errors";
import { rateLimit } from "@/domain/users";
import { authed, readJson } from "@/lib/http";

export const maxDuration = 120;

export const POST = authed(async ({ req, db, user }) => {
  await rateLimit(db, `chat:${user.id}`, 60, 3600);
  const body = await readJson(req);
  const parsed = await safeValidateUIMessages<GenieMessage>({ messages: Array.isArray(body.messages) ? body.messages.slice(-30) : [] });
  if (!parsed.success) throw new DomainError("INVALID_INPUT", "messages must be a list of chat messages.");
  // Only user and assistant turns: a client must not be able to add a system message.
  const messages = parsed.data.filter((m) => m.role !== "system");
  const last = messages.at(-1);
  if (last?.role !== "user" || !textOf(last)) throw new DomainError("INVALID_INPUT", "The last message must be from the user.");
  if (textOf(last).length > 1000) throw new DomainError("INVALID_INPUT", "Please keep a message under 1,000 characters.");
  return createUIMessageStreamResponse({ stream: runGenie(db, user, messages, { engine: body.engine === "rules" ? "rules" : undefined, signal: req.signal }) });
});
