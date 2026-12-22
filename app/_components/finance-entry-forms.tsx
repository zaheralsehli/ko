"use client";

import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { clubDate,clubWeek } from "@/lib/club-date";
import { money } from "@/app/_components/admin-shell";
import { ExpenseCategoryField, type CategoryChoice } from "@/app/_components/expense-category-field";

export type FinanceAccount = { id: string; code: string; name: string; kind: string; balance?: number };
export type FinancePartner = { id: string; name: string };

export function useFinanceSubmission() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failure, setFailure] = useState<Record<string, unknown> | null>(null);
  const previous = useRef<{ draft: string; key: string } | null>(null);
  async function submit(path: string, body: object) {
    if (busy) return null;
    const draft = JSON.stringify(body);
    if (previous.current?.draft !== draft) previous.current = { draft, key: crypto.randomUUID() };
    const key = previous.current.key;
    setBusy(true);
    setError("");
    setFailure(null);
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ ...body, idempotencyKey: key }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "تعذر تسجيل العملية.");
        setFailure(result);
        return null;
      }
      previous.current = null;
      return result;
    } catch {
      setError("تعذر الاتصال. أعد المحاولة بنفس البيانات.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error, failure };
}

const operations = {
  receipt: "قبض", expense: "مصروف", withdrawal: "سحب", deposit: "إيداع", transfer: "تحويل بين الحسابات",
};
type Operation = keyof typeof operations;

export function FinanceEntryForm({ accounts, partners, onSaved, supervisor }: {
  supervisor?: boolean;
  accounts: FinanceAccount[]; partners: FinancePartner[]; onSaved: () => void;
}) {
  const [operation, setOperation] = useState<Operation | "">("");
  const [voucher, setVoucher] = useState<{ id: string; voucher_number: string } | null>(null);
  const { submit, busy, error, failure } = useFinanceSubmission();
  const [category, setCategory] = useState<CategoryChoice>({ categoryName: "" });
  const suggestion = (failure?.categorySuggestion as { id: string; name: string } | undefined) ?? null;
  const source = operation === "expense" || operation === "withdrawal" || operation === "transfer";
  const destination = operation === "receipt" || operation === "deposit" || operation === "transfer";

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const allocations = operation === "expense" ? partners.map(partner => ({
      partnerId: partner.id, amount: Number(form.get(`partner-${partner.id}`)),
    })).filter(row => row.amount > 0) : [];
    const result = await submit("/api/finance/transactions", {
      operation, title: form.get("title"), reason: form.get("reason"), amount: Number(form.get("amount")),
      sourceAccountId: form.get("source"), destinationAccountId: form.get("destination"), allocations,
      ...(operation === "expense" ? category : {}),
    });
    if (result) {
      setVoucher(result.voucher);
      setCategory({ categoryName: "" });
      setOperation("");
      onSaved();
    }
  }

  return <section className="panel finance-entry">
    <h2>تسجيل حركة مالية</h2>
    <div className="finance-filters">{(Object.entries(operations) as Array<[Operation, string]>).filter(([value]) => !supervisor || value === "receipt" || value === "expense").map(([value, label]) =>
      <button key={value} disabled={busy || accounts.length === 0} className={operation === value ? "primary-button" : "secondary-button"}
        aria-pressed={operation === value} onClick={() => { setVoucher(null); setOperation(value); }}>{label}</button>
    )}</div>
    {!accounts.length && <p>ما في حسابات مالية مفعّلة.</p>}
    {voucher && <p role="status">تم حفظ السند <Link href={`/dashboard/finance/vouchers/${voucher.id}`}>{voucher.voucher_number}</Link>.</p>}
    {operation && <form key={operation} className="data-form" onSubmit={create}>
      {operation === "expense" && <ExpenseCategoryField value={category} onChange={setCategory} suggestion={suggestion} />}
      <label>البيان<input name="title" maxLength={160} required /></label>
      <label>السبب<input name="reason" maxLength={500} required /></label>
      <label>المبلغ<input name="amount" type="number" min="0.01" step="0.01" required /></label>
      {source && <AccountSelect name="source" label="من حساب" accounts={accounts} />}
      {destination && <AccountSelect name="destination" label="إلى حساب" accounts={accounts} />}
      {operation === "expense" && partners.length > 0 && <details>
        <summary>تحميل جزء من المصروف على الشركاء</summary>
        <p>المبلغ الذي لم يُخصّص لأي شريك يتحمّله النادي.</p>
        {partners.map(partner => <label key={partner.id}>{partner.name}<input name={`partner-${partner.id}`} type="number" min="0" step="0.01" placeholder="0" /></label>)}
      </details>}
      {error && !suggestion && <p role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? "جارِ تسجيل السند…" : "حفظ السند"}</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setOperation("")}>إلغاء</button>
    </form>}
  </section>;
}

type SectionCoach={id:string;full_name:string;partner:boolean;due:number};

export function SectionPayout({cash,department,from,to,totals,onSaved}:{
  cash?:FinanceAccount; department?:string; from:string; to:string;
  totals:{id:string;due:number}[]; onSaved:()=>void;
}){
  const [roster,setRoster]=useState<SectionCoach[]>([]);
  const [selected,setSelected]=useState("");
  const [advance,setAdvance]=useState(false);
  const [notice,setNotice]=useState("");
  const [revision,setRevision]=useState(0);
  const {submit,busy,error}=useFinanceSubmission();
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/finance/coaches/payout",{signal:controller.signal,cache:"no-store"}).then(async response=>{
      if(!response.ok)throw new Error();
      const result=await response.json();
      if(!controller.signal.aborted)setRoster(result.coaches);
    }).catch(()=>{if(!controller.signal.aborted)setNotice("تعذّر تحميل مستحقات القسم. حدّث الصفحة.");});
    return ()=>controller.abort();
  },[revision]);
  const coach=roster.find(c=>c.id===selected);
  const week=clubWeek(from||clubDate());
  const weekly=!coach?.partner&&from===week.start&&to===week.end;
  const due=weekly?Math.min(coach?.due??0,totals.find(t=>t.id===selected)?.due??0):coach?.due??0;
  const limit=Math.min(Number(cash?.balance??0),advance?Infinity:Math.max(0,due));
  const box=department==="women"?"صندوق النساء":"صندوق الشباب";
  return <article className="panel full">
    <h2>صرف دفعة من {box}</h2>
    <p>النقد المتاح {money(cash?.balance??0)} · يُسجَّل السند باسمك.</p>
    <form className="data-form" onSubmit={async e=>{
      e.preventDefault();
      if(!coach||!cash||busy)return;
      const form=new FormData(e.currentTarget);
      const amount=Number(form.get("amount"));
      const kind=coach.partner?(advance?"advance":"share"):"commission";
      if(!confirm(`تأكيد صرف ${money(amount)} إلى ${coach.full_name} من ${box}؟`+(advance?" ستُخصم السلفة من حصته حتى لو تجاوزت الرصيد المعتمد.":"")))return;
      const result=await submit("/api/finance/coaches/payout",{coachId:coach.id,sourceAccountId:cash.id,amount,
        kind,weekStart:weekly?from:undefined,note:form.get("note"),method:"نقدي"});
      if(result){
        setNotice(`تم صرف ${money(amount)} إلى ${coach.full_name} من ${box} وتسجيل السند.`);
        setSelected("");setAdvance(false);setRoster([]);setRevision(v=>v+1);onSaved();
      }
    }}>
      <label>كابتن القسم<select name="coach" required value={selected} onChange={e=>{setSelected(e.target.value);setAdvance(false);setNotice("");}}>
        <option value="">اختر الكابتن</option>
        {roster.map(c=><option key={c.id} value={c.id}>{c.full_name}</option>)}
      </select></label>
      {coach&&<>
        {coach.partner?<><p>{due<0?"رصيد عليه":"رصيد الحصة المعتمد"} {money(Math.abs(due))} · لا توجد عمولة تدريب مستقلة.</p>
          <label>نوع الصرف<select value={advance?"advance":"share"} onChange={e=>setAdvance(e.target.value==="advance")}>
            <option value="share">صرف من الحصة المعتمدة</option><option value="advance">سلفة على حصة الأرباح</option>
          </select></label></>:<p>{weekly?"متبقي الأسبوع المختار":"المتبقي من كل الفترات، الأقدم أولاً"} {money(Math.max(0,due))}</p>}
        <label>المبلغ<input key={selected+advance} name="amount" required type="number" step="0.01" min="0.01" max={limit}/></label>
        <label>ملاحظة<input key={selected} name="note" maxLength={500}/></label>
        {limit<=0&&<p>{Number(cash?.balance??0)<=0?"لا يوجد نقد متاح في صندوق القسم.":"لا توجد مستحقات متاحة لهذا الاختيار."}</p>}
        <button className="primary-button" disabled={busy||!cash||limit<=0}>{busy?"جارٍ التسجيل…":advance?"تسجيل السلفة":"تسجيل الصرف"}</button>
      </>}
      {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    </form>
  </article>;
}

export function CoachPayoutForm({ accounts, onSaved,from,to,totals }: { from:string;to:string;totals:{id:string;due:number}[];accounts: FinanceAccount[]; onSaved: () => void }) {
  const week=clubWeek(from||clubDate());
  const weekly=from===week.start&&to===week.end;
  const [coach,setCoach]=useState("");
  const due=totals.find(c=>c.id===coach)?.due??0;
  const [coaches, setCoaches] = useState<Array<{ id: string; full_name: string }>>([]);
  const [notice, setNotice] = useState("");
  const { submit, busy, error } = useFinanceSubmission();
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/coaches", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      setCoaches(data.coaches);
    }).catch(() => { if (!controller.signal.aborted) setNotice("تعذر تحميل قائمة الكباتن."); });
    return () => controller.abort();
  }, []);

  return <article className="panel full">
    <h2>{weekly?"صرف دفعة أسبوعية":"صرف مستحقات كابتن"}</h2>
    <p>{weekly?`من ${from} حتى ${to} · الصرف من عمولات هذا الأسبوع فقط`:"للعمولات، أدخل كامل المستحق أو أي دفعة جزئية خلال الشهر. سلفة فهد من قسم الشركاء. الصرف العام يسدد الأقدم أولاً. اختر هذا الأسبوع أو الأسبوع السابق من أعلى الصفحة لصرف أسبوع محدد."}</p>
    <form className="data-form" onSubmit={async event => {
      event.preventDefault();
      const formElement = event.currentTarget;
      const form = new FormData(formElement);
      const account = accounts.find(row => row.id === form.get("source"));
      if (!account) return;
      setNotice("");
      const method = account.code === "WALLET-MAIN" ? "محفظة إلكترونية" : account.kind === "bank" ? "تحويل بنكي" : "نقدي";
      const result = await submit("/api/finance/coaches/payout", {
        weekStart:weekly?from:undefined,coachId: form.get("coach"), sourceAccountId: account.id, amount: Number(form.get("amount")),
        note: form.get("note"), method,
      });
      if (result) { formElement.reset(); setCoach("");setNotice("تم تسجيل الصرف مع السند."); onSaved(); }
    }}>
      <label>الكابتن<select name="coach" value={coach} onChange={e=>setCoach(e.target.value)} required><option value="">اختر الكابتن</option>
        {coaches.map(coach => <option key={coach.id} value={coach.id}>{coach.full_name}</option>)}
      </select></label>
      <AccountSelect name="source" label="حساب الصرف" accounts={accounts} />
      {weekly&&coach&&<p>متبقي الأسبوع {money(due)}</p>}
      <label>المبلغ<input key={coach} name="amount" type="number" min="0.01" max={weekly?due:undefined} defaultValue={weekly&&due?due:""} step="0.01" required /></label>
      <label>ملاحظة<input name="note" maxLength={500} /></label>
      {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
      <button className="primary-button" disabled={busy || (weekly&&!due) || !coaches.length || !accounts.length}>{busy ? "جارِ التسجيل…" : "تسجيل الصرف"}</button>
    </form>
  </article>;
}

export function CashClosingForm({ accounts, onSaved }: { accounts: FinanceAccount[]; onSaved: () => void }) {
  const { submit, busy, error } = useFinanceSubmission();
  const [result, setResult] = useState<{ expected_cash: number; difference: number; status: string } | null>(null);
  return <article className="panel full">
    <h2>إقفال صندوق</h2>
    <form className="data-form" onSubmit={async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const response = await submit("/api/finance/cashboxes/close", {
        accountId: form.get("source"), date: form.get("date"), counted: Number(form.get("counted")),
        explanation: form.get("explanation"), resolveDifference: form.has("resolveDifference"),
      });
      if (response) { setResult(response.closing); onSaved(); }
    }}>
      <AccountSelect name="source" label="الصندوق" accounts={accounts} />
      <label>التاريخ<input name="date" type="date" max={clubDate()} defaultValue={clubDate()} required /></label>
      <label>النقد المعدود<input name="counted" type="number" min="0" step="0.01" required /></label>
      <label>سبب الفرق إن وُجد<input name="explanation" maxLength={500} /></label>
      <label className="check-field"><input name="resolveDifference" type="checkbox" />اعتماد الإقفال مع الفرق الموضّح</label>
      {error && <p role="alert">{error}</p>}
      {result && <p role="status">{result.status === "approved" ? "تم الإقفال." : "تم تسجيل الفرق للمراجعة."} المتوقع {money(result.expected_cash)}، الفرق {money(result.difference)}.</p>}
      <button className="primary-button" disabled={busy || !accounts.length}>حفظ الإقفال</button>
    </form>
  </article>;
}

type PartnerData = {
  canManage: boolean;
  partners: Array<FinancePartner & { partner_type: string; profile_id: string | null; distribution_due: number }>;
  preview: { distributable_net_profit: number; partners: Array<{ partner_id: string; name: string; percentage: number; entitlement: number }> } | null;
  investors: Array<{ id: string; full_name: string }>;
  ledger: Array<{ id: string; partner_id: string; voucher_id: string | null; direction: string; amount: number; occurred_at: string; reason: string }>;
};

export function PartnerFinance({ from, to, accounts, onSaved }: {
  from: string; to: string; accounts: FinanceAccount[]; onSaved: () => void;
}) {
  const [data, setData] = useState<PartnerData | null>(null);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [lastVoucher, setLastVoucher] = useState<{ id: string; voucher_number: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const { submit, busy, error } = useFinanceSubmission();
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/finance/partners?from=${from}&to=${to}`, { signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData(result);
      setLoadError("");
    }).catch(failure => { if (!controller.signal.aborted) setLoadError(failure.message || "تعذر تحميل حسابات الشركاء."); });
    return () => controller.abort();
  }, [from, to, revision]);

  async function apply(body: object, success: string) {
    setMessage("");
    setLastVoucher(null);
    const response = await submit("/api/finance/partners", body);
    if (response) {
      setMessage(success);
      if (response.result?.voucher_number) setLastVoucher(response.result);
      setRevision(value => value + 1);
      onSaved();
    }
  }

  if (loadError) return <p role="alert">{loadError}</p>;
  if (!data) return <p>جارٍ تحميل حسابات الشركاء…</p>;
  const investorPartners = data.partners.filter(row => row.partner_type === "investor");
  return <article className="panel full">
    <h2>أرصدة الشركاء</h2>{data.canManage&&<p>لسحب زاهر السحلي اختر شريك الإدارة والصندوق الرئيسي. اختر سلفة قبل الاعتماد أو صرف حصة بعده. السحب يخصم من رصيد الشريك والخزنة فقط.</p>}
    <div className="data-list">{data.partners.map(row => <div key={row.id}><b>{row.name}</b><span>{row.distribution_due<0?"سلفة أو رصيد عليه":"مستحق معتمد"} {money(Math.abs(row.distribution_due))}</span></div>)}</div>
    {!data.partners.length && <p>لا يوجد حساب شريك مرتبط بهذا الدخول.</p>}
    {data.preview && <section>
      <h3>معاينة توزيع الفترة</h3>
      <p>صافي قابل للتوزيع {money(data.preview.distributable_net_profit)}</p>
      <div className="data-list">{data.preview.partners.map((row, index) => <div key={`${row.partner_id}-${index}`}>
        <b>{row.name} · {row.percentage}٪</b><span>{money(row.entitlement)}</span>
      </div>)}</div>
      <button className="primary-button" disabled={busy || to >= clubDate() || from > to || data.preview.distributable_net_profit <= 0}
        onClick={() => {
          if (confirm(`اعتماد توزيع الربح من ${from} إلى ${to}؟`)) void apply({ operation: "approve", from, to }, "تم اعتماد توزيع الفترة.");
        }}>اعتماد الفترة المكتملة</button>
    </section>}
    {data.canManage && <>
      <details><summary>سلفة شريك خلال الشهر</summary>
        <form className="data-form" onSubmit={event=>{
          event.preventDefault();
          const form=new FormData(event.currentTarget);
          if(confirm("ستُخصم السلفة من الصندوق ومن رصيد الشريك حتى لو تجاوزت مستحقاته. تأكيد الصرف؟"))
            void apply({operation:"advance",partnerId:form.get("partner"),accountId:form.get("account"),amount:Number(form.get("amount"))},"تم تسجيل السلفة وخصمها من الرصيد.");
        }}>
          <label>الشريك<select name="partner" required><option value="">اختر الشريك</option>{data.partners.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          <AccountSelect name="account" label="حساب الصرف" accounts={accounts}/>
          <label>المبلغ<input name="amount" type="number" step="0.01" min="0.01" required/></label>
          <button className="primary-button" disabled={busy||!accounts.length}>تسجيل سلفة</button>
        </form></details>
      <details><summary>صرف حصة شريك</summary>
        <form className="data-form" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void apply({ operation: "payout", partnerId: form.get("partner"), accountId: form.get("account"), amount: Number(form.get("amount")) }, "تم صرف الحصة وتسجيل السند.");
        }}>
          <label>الشريك<select name="partner" required><option value="">اختر الشريك</option>
            {data.partners.filter(row => row.distribution_due > 0).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <AccountSelect name="account" label="حساب الصرف" accounts={accounts} />
          <label>المبلغ<input type="number" name="amount" min="0.01" step="0.01" required /></label>
          <button className="primary-button" disabled={busy || !accounts.length}>حفظ الصرف</button>
        </form>
      </details>
      {data.investors.length > 0 && investorPartners.length > 0 && <details><summary>ربط دخول المستثمر بحساب الشريك</summary>
        <form className="data-form" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void apply({ operation: "linkInvestor", partnerId: form.get("partner"), profileId: form.get("profile") }, "تم ربط حساب المستثمر.");
        }}>
          <label>حساب الشريك<select name="partner" required>{investorPartners.map(row =>
            <option key={row.id} value={row.id}>{row.name}{row.profile_id ? " · مرتبط" : ""}</option>)}</select></label>
          <label>حساب الدخول<select name="profile" required><option value="">اختر المستخدم</option>
            {data.investors.map(row => <option key={row.id} value={row.id}>{row.full_name}</option>)}</select></label>
          <button className="secondary-button" disabled={busy}>ربط الحساب</button>
        </form>
      </details>}
    </>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message} {lastVoucher && <Link href={`/dashboard/finance/vouchers/${lastVoucher.id}`}>{lastVoucher.voucher_number}</Link>}</p>}
    <h3>آخر حركات الشركاء</h3>
    <div className="data-list">{data.ledger.map(row => <div key={row.id}>
      <b>{data.partners.find(partner => partner.id === row.partner_id)?.name || "شريك"} · {clubDate(new Date(row.occurred_at))} {row.reason==="سلفة على حصة الشريك"?"· سلفة":""}</b>
      <span>{row.direction === "credit_to_partner" ? "+" : "−"}{money(row.amount)}</span>
      {row.voucher_id && <Link href={`/dashboard/finance/vouchers/${row.voucher_id}`}>السند</Link>}
    </div>)}</div>
  </article>;
}

function AccountSelect({ accounts, label, name }: { accounts: FinanceAccount[]; label: string; name: string }) {
  return <label>{label}<select name={name} defaultValue="" required><option value="">اختر الحساب</option>
    {accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
  </select></label>;
}
