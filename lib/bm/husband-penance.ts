export type PenanceStatus = "pending" | "accepted" | "declined" | "completed" | "acknowledged" | "cancelled";
export type HusbandPenance = {
  id: string; relationship_id: string; issued_by: string; assigned_to: string;
  title: string; detail: string; state: PenanceStatus; created_at: string; updated_at: string;
};
export const PENANCE_LABEL: Record<PenanceStatus,string> = {
  pending: "Awaiting his agreement", accepted: "Agreed", declined: "Declined",
  completed: "Awaiting her acknowledgement", acknowledged: "Completed", cancelled: "Cancelled",
};
export function penanceActions(row: HusbandPenance, uid: string): PenanceStatus[] {
  const recipient = row.assigned_to === uid;
  const issuer = row.issued_by === uid;
  if (!recipient && !issuer) return [];
  if (row.state === "pending") return recipient ? ["accepted","declined"] : ["cancelled"];
  if (row.state === "accepted") return recipient ? ["completed","cancelled"] : ["cancelled"];
  if (row.state === "completed") return issuer ? ["acknowledged","cancelled"] : ["cancelled"];
  return [];
}
