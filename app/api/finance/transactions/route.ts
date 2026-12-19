import { transactionsFile } from "@/lib/finance-excel.mjs";
import { rows as readPages } from "@/lib/finance-pages";
import { isUuid, text } from "@/lib/api-utils";
import { voucherScope } from "@/lib/finance-access";
import { createCategory, rememberAlias, resolveCategory } from "@/lib/expense-categories";
import { requireRole, requireBilling, outsideDepartment } from "@/lib/request-auth";
import { assertWriteAccess, supabaseRest } from "@/lib/supabase-rest";

const statuses = new Set(["draft", "pending_approval", "approved", "partially_paid", "paid", "void"]);
const types = new Set(["income", "expense", "payment", "transfer", "distribution", "refund", "adjustment"]);
const categoryByOperation = {
  receipt: { direction: "income", category: "other_income" },
  deposit: { direction: "income", category: "cash_deposit" },
  expense: { direction: "expense", category: "operating_expense" },
  withdrawal: { direction: "expense", category: "cash_withdrawal" },
  transfer: { direction: "transfer", category: "account_transfer" },
} as const;

export async function GET(request: Request) {
  const auth = await requireRole(request, ["admin", "coach", "investor"]);
  if (auth.response) return auth.response;
  const session = auth.session!;
  const { searchParams } = new URL(request.url);
  const search = text(searchParams.get("q"), 120).replace(/[%,()*._]/g, " ").trim();
  const status = searchParams.get("status") || "";
  const type = searchParams.get("type") || "";
  if ((status && !statuses.has(status)) || (type && !types.has(type))) {
    return Response.json({ error: "تصفية السندات غير صالحة." }, { status: 400 });
  }
  try {
    const scope = await voucherScope(session);
    let query = `financial_vouchers?select=id,voucher_number,voucher_type,direction,status,amount,currency,occurred_at,title,category,course_id,members(full_name)&order=occurred_at.desc,id.asc${scope ?? ""}`;
    if (status) query += `&status=eq.${status}`;
    if (type) query += `&voucher_type=eq.${type}`;
    if (search) {
      const term=encodeURIComponent(search);
      query=query.replace("members(full_name)","members(full_name),matching:members()")+
        `&matching.full_name=ilike.*${term}*&or=(voucher_number.ilike.*${term}*,title.ilike.*${term}*,matching.not.is.null)`;
    }
    const json = async (path: string) => {
      const response = await supabaseRest(path);
      if (!response.ok) throw new Error();
      return response.json();
    };
    if (searchParams.get("format")==="xlsx") {
      const vouchers = scope === null ? [] : await readPages(query);
      return transactionsFile(session,vouchers,search);
    }
    const [transactions, accounts, partners] = await Promise.all([
      scope === null ? [] : json(query+"&limit=200"),
      session.supervisor ? json(`department_balances?select=id,name,code,kind,balance&department=eq.${session.department}&order=code.asc`) : session.role === "admin" ? json("finance_accounts?select=id,name,code,kind&active=eq.true&kind=in.(cashbox,bank)&order=code.asc") : [],
      session.role === "admin" ? json("finance_partners?select=id,name&active=eq.true&order=name.asc") : [],
    ]);
    return Response.json({ transactions, accounts, partners, viewerRole: session.role, supervisor: session.supervisor, department: session.department });
  } catch {
    return Response.json({ error: "تعذر تحميل القيود المالية." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await requireBilling(request);
  if (auth.response) return auth.response;
  const body = await request.json().catch(() => null);
  const operation = text(body?.operation, 30);
  const config = Object.hasOwn(categoryByOperation, operation)
    ? categoryByOperation[operation as keyof typeof categoryByOperation]
    : null;
  const amount = Number(body?.amount);
  const title = text(body?.title, 160);
  const reason = text(body?.reason, 500);
  const key = text(request.headers.get("Idempotency-Key"), 100);
  const source = text(body?.sourceAccountId, 40);
  const destination = text(body?.destinationAccountId, 40);
  const allocations: Array<{ partnerId?: string; amount?: number }> = Array.isArray(body?.allocations) ? body.allocations : [];
  if (!config || !Number.isFinite(amount) || Number(amount.toFixed(2)) !== amount || amount <= 0 || amount > 999999999999
    || !title || !reason || !key || allocations.length > 20
    || allocations.some(row => !row || !isUuid(row.partnerId) || !Number.isFinite(row.amount) || Number(row.amount) <= 0)
    || (config.direction !== "income" && !isUuid(source)) || (config.direction !== "expense" && !isUuid(destination))) {
    return Response.json({ error: "تحقق من الحساب والمبلغ والبيان والسبب." }, { status: 400 });
  }
  try {
    const session = auth.session!;
    if (session.supervisor) {
      if (!["receipt","expense"].includes(operation) || allocations.length) return outsideDepartment();
      const account = operation === "expense" ? source : destination;
      const allowed = await supabaseRest(`department_balances?select=id&department=eq.${session.department}&id=eq.${account}`);
      if (!allowed.ok || !(await allowed.json()).length) return outsideDepartment();
    }
    assertWriteAccess();
    let category: { id: string; typed: string } | null = null;
    if (operation === "expense") {
      const typed = text(body?.categoryName, 60);
      if (typed || body?.categoryId) {
        const resolved = await resolveCategory({ categoryId: body?.categoryId, categoryName: typed, confirmNew: body?.confirmNewCategory });
        if (resolved.kind === "invalid") return Response.json({ error: "اختر تصنيف المصروف (مثل كهرباء، إيجار، ضيافة)." }, { status: 400 });
        if (resolved.kind === "suggest") return Response.json({ error: `هل تقصد «${resolved.name}»؟`, categorySuggestion: { id: resolved.id, name: resolved.name } }, { status: 409 });
        const id = resolved.kind === "new" ? (await createCategory(resolved.name, session.id)).id : resolved.id;
        if (typed && resolved.kind === "matched") await rememberAlias(typed, id);
        category = { id, typed: typed || resolved.name };
      } else {
        // Older clients send no category: file it only when the title is exactly a known category.
        const guess = await resolveCategory({ categoryName: title, confirmNew: false }).catch(() => null);
        if (guess?.kind === "matched") category = { id: guess.id, typed: title };
      }
    }
    const payload = {
      p_data: {
        ...config, amount, title, reason, notes: text(body?.notes, 500) || null,
        source_account_id: config.direction === "income" ? null : source,
        destination_account_id: config.direction === "expense" ? null : destination,
        allocations: allocations.map(row => ({ partner_id: row.partnerId, amount: row.amount })),
      },
      p_key: session.supervisor ? session.id + ":" + key : key, p_actor: auth.session!.id,
    };
    const response = await supabaseRest(category ? "rpc/finance_create_expense" : "rpc/finance_create_manual_voucher", {
      method: "POST",
      body: JSON.stringify(category ? { ...payload, p_category: category.id, p_typed: category.typed } : payload),
    });
    const result = await response.json();
    if (response.ok) return Response.json({ voucher: result }, { status: 201 });
    if (result.message === "Cashbox day is closed") return Response.json({error:"الصندوق مقفل اليوم أو توجد جلسة سابقة مفتوحة."},{status:409});
    if (result.message === "Insufficient unit cash") return Response.json({error:"رصيد الصندوق غير كافٍ. تحقق من استلام النقد."},{status:409});
    if (result.message === "Insufficient account balance") return Response.json({ error: "رصيد الحساب لا يكفي." }, { status: 409 });
    if (result.message === "Voucher key already used for another request") return Response.json({ error: "استُخدم مفتاح الحفظ لعملية مختلفة." }, { status: 409 });
    if (result.message === "Invalid expense category") return Response.json({ error: "تصنيف المصروف غير متاح. اختر تصنيفاً آخر." }, { status: 400 });
    if (["Invalid expense allocations", "Account is unavailable", "Invalid voucher data"].includes(result.message)) {
      return Response.json({ error: "الحساب غير متاح أو توزيع المصروف غير صالح." }, { status: 400 });
    }
    throw new Error();
  } catch {
    return Response.json({ error: "تعذر حفظ السند. أعد المحاولة بنفس البيانات." }, { status: 503 });
  }
}
