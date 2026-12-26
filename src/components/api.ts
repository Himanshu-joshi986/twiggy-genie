import type { browse } from "@/domain/browse";
import type { cartView } from "@/domain/cart";
import type { orderHistory, trackOrder } from "@/domain/orders";
import type { getMenu } from "@/domain/search";
import type { User } from "@/domain/types";

export type { User };
export type CartData = ReturnType<typeof cartView>;
export type OrderData = Awaited<ReturnType<typeof trackOrder>>;
export type SearchData = Awaited<ReturnType<typeof browse>>;
export type MenuData = Awaited<ReturnType<typeof getMenu>>;
export type HistoryData = Awaited<ReturnType<typeof orderHistory>>;

export class ApiError extends Error {
  constructor(message: string, readonly code?: string) { super(message); }
}
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) })
    .catch(() => { throw new ApiError("You seem to be offline. Check your connection and try again."); });
  const data = await res.json().catch(() => ({ message: "Twiggy did not answer. Please try again." }));
  if (!res.ok) throw new ApiError(data.message ?? "Something went wrong.", data.error);
  return data as T;
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
export const allergenLabel = (a: string) => a.replace("_", " ");
