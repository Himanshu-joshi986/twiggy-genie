import type { cartView } from "@/domain/cart";
import type { trackOrder } from "@/domain/orders";
import type { User } from "@/domain/types";

export type { User };
export type CartData = ReturnType<typeof cartView>;
export type OrderData = Awaited<ReturnType<typeof trackOrder>>;

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) });
  const data = await res.json().catch(() => ({ message: "Twiggy did not answer. Please try again." }));
  if (!res.ok) throw new Error(data.message ?? "Something went wrong.");
  return data as T;
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
