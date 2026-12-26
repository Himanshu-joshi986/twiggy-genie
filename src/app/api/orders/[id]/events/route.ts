import { trackOrder } from "@/domain/orders";
import { authed } from "@/lib/http";

export const maxDuration = 300;

/** Server-sent events: one message per status change, until the order is finished. EventSource reconnects by itself. */
export const GET = authed<{ id: string }>(async ({ req, db, user, params }) => {
  const first = await trackOrder(db, user, params.id); // 404 before the stream starts
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const stopAt = Date.now() + 280_000;
      let order = first;
      let last = "";
      try {
        while (!req.signal.aborted && Date.now() < stopAt) {
          if (order.status !== last) controller.enqueue(enc.encode(`data: ${JSON.stringify(order)}\n\n`));
          else controller.enqueue(enc.encode(": keep-alive\n\n"));
          last = order.status;
          if (last === "DELIVERED" || last === "CANCELLED") break;
          await new Promise((r) => setTimeout(r, 3000));
          order = await trackOrder(db, user, params.id);
        }
        controller.close();
      } catch {
        // The client went away mid-write.
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
});
