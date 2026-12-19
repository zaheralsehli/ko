import { expenseFile } from "@/lib/finance-excel.mjs";
import { rows as readPages } from "@/lib/finance-pages";
import { isCalendarDate } from "@/lib/club-date";
import { requireRole } from "@/lib/request-auth";
import { fileExactMatches } from "@/lib/expense-categories";

type Line = { voucher_id: string; business_day: string; department: string | null; amount: number; category_id: string | null; category_name: string; title: string };

// Expense totals by category, by month and by section (men / women / club).
export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach", "investor"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  if (session.role === "coach" && !session.supervisor) return Response.json({ error: "لا تملك صلاحية لهذه العملية." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) return Response.json({ error: "اختر فترة صحيحة." }, { status: 400 });
  const scope = session.supervisor ? `&department=eq.${session.department}` : "";
  try {
    const query = `expense_category_lines?select=voucher_id,business_day,department,amount,category_id,category_name,title&business_day=gte.${from}&business_day=lte.${to}${scope}&order=business_day.asc,voucher_id.asc`;
    let lines = await readPages<Line>(query);
    if (session.role === "admin" && lines.some(line => !line.category_id) && await fileExactMatches(lines, session.id).catch(() => 0)) {
      lines = await readPages<Line>(query);
    }
    const byCategory = new Map<string, { id: string | null; name: string; total: number; count: number; men: number; women: number; club: number; months: Record<string, number> }>();
    for (const line of lines) {
      const key = line.category_id ?? "none";
      const row = byCategory.get(key) ?? { id: line.category_id, name: line.category_name, total: 0, count: 0, men: 0, women: 0, club: 0, months: {} };
      const amount = Number(line.amount);
      row.total += amount;
      row.count += 1;
      if (line.department === "men") row.men += amount; else if (line.department === "women") row.women += amount; else row.club += amount;
      const month = line.business_day.slice(0, 7);
      row.months[month] = (row.months[month] ?? 0) + amount;
      byCategory.set(key, row);
    }
    const rows = [...byCategory.values()].sort((a, b) => b.total - a.total);
    const months = [...new Set(lines.map(line => line.business_day.slice(0, 7)))].sort();
    if (params.get("format")==="xlsx") return expenseFile(session,rows,months,from,to);
    const uncategorized = lines.filter(line => !line.category_id).map(line => ({ id: line.voucher_id, title: line.title, amount: line.amount, day: line.business_day }));
    return Response.json({ rows, months, total: rows.reduce((sum, row) => sum + row.total, 0), uncategorized });
  } catch (error) {
    console.error("finance/categories/report/route.ts", error);
    return Response.json({ error: "تعذر تحميل تقرير المصروفات." }, { status: 503 });
  }
}
