export type ErrorCode =
  | "NOT_FOUND" | "INVALID_INPUT" | "UNAUTHORIZED" | "RATE_LIMITED" | "EMAIL_TAKEN"
  | "ALLERGEN_BLOCKED" | "DIET_BLOCKED" | "RESTAURANT_CLOSED" | "OUT_OF_DELIVERY_AREA" | "DIFFERENT_RESTAURANT"
  | "CART_EMPTY" | "OVER_STATED_LIMIT"
  | "CONFIRMATION_INVALID" | "CONFIRMATION_EXPIRED" | "CONFIRMATION_USED" | "CART_CHANGED" | "USER_HAS_NOT_CONFIRMED"
  | "CANNOT_CANCEL";

const HTTP: Partial<Record<ErrorCode, number>> = { NOT_FOUND: 404, INVALID_INPUT: 400, UNAUTHORIZED: 401, RATE_LIMITED: 429 };

/** An expected business-rule failure. The message is safe to show to users and to models. */
export class DomainError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
  }
  get status() {
    return HTTP[this.code] ?? 409;
  }
  toJSON() {
    return { error: this.code, message: this.message, ...this.details };
  }
}
