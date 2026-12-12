import { staffFilter, type SessionProfile } from "./request-auth";

export const POSTED_VOUCHER_STATUSES = "approved,partially_paid,paid";

export async function voucherScope(session: SessionProfile): Promise<string | null> {
  if (session.role === "admin" || session.role === "investor") return "";
  if (session.role !== "coach" || !session.staffScope?.length) return null;
  if (session.supervisor) return `&department=eq.${session.department}&status=in.(${POSTED_VOUCHER_STATUSES})`;
  return `${staffFilter(session)}&status=in.(${POSTED_VOUCHER_STATUSES})`;
}
