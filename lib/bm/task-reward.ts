export type TaskRewardCurrency = "points" | "tokens";

/** Existing records without a currency are legacy point tasks. Zero earns nothing. */
export function taskRewardLabel(amount: number, currency?: string | null, prefix = ""): string {
  if (amount === 0) return "No reward";
  const unit = currency === "tokens"
    ? amount === 1 ? "Pet Token" : "Pet Tokens"
    : amount === 1 ? "Point" : "Points";
  return prefix + amount + " " + unit;
}
