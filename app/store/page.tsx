"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AdminShell, EmptyState, ErrorState, LoadingState, money, StatusBadge } from "@/app/_components/admin-shell";

type Product = { id: string; name: string; stock: number; amount: number; status: string };
type Store = { records: Product[]; canSell: boolean };

export default function StorePage() {
  const [data, setData] = useState<Store | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [product, setProduct] = useState<Product | null>(null);
  const [voucher, setVoucher] = useState<{ id: string; voucher_number: string } | null>(null);
  const retry = useRef<{ draft: string; key: string } | null>(null);
  const load = useCallback(() => fetch("/api/records/store").then(async response => {
    if (!response.ok) throw new Error();
    setData(await response.json());
    setError("");
  }).catch(() => setError("تعذر تحميل مخزون المتجر.")), []);
  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent<HTMLFormElement>, sale: boolean) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const draft = JSON.stringify({ productId: product?.id, ...fields });
    if (retry.current?.draft !== draft) retry.current = { draft, key: crypto.randomUUID() };
    setBusy(true);
    setNotice("");
    setVoucher(null);
    try {
      const response = await fetch(sale ? "/api/store/sales" : "/api/records/store", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, productId: product?.id, idempotencyKey: retry.current.key }),
      });
      const result = await response.json();
      if (!response.ok) { setNotice(result.error || "تعذر الحفظ."); return; }
      retry.current = null;
      setVoucher(result.voucher ?? null);
      setNotice(sale ? "تم تسجيل البيع وتحديث المخزون." : "تم حفظ المنتج.");
      setProduct(null);
      setAdding(false);
      await load();
    } catch {
      setNotice("تعذر الاتصال. أعد المحاولة بنفس البيانات.");
    } finally { setBusy(false); }
  }

  return <AdminShell title="المتجر والمخزون" active="/store"
    action={data?.canSell && <button className="primary-button" onClick={() => { setAdding(value => !value); setProduct(null); }}>إضافة منتج</button>}>
    {notice && <p role="status">{notice} {voucher && <Link href={`/dashboard/finance/vouchers/${voucher.id}`}>{voucher.voucher_number}</Link>}</p>}
    {adding && <article className="panel"><h2>منتج جديد</h2><form className="data-form" onSubmit={event => save(event, false)}>
      <label>الاسم<input name="name" required /></label><label>الوصف<input name="detail" /></label>
      <label>سعر البيع<input name="amount" type="number" min="0" required /></label>
      <label>التكلفة<input name="costPrice" type="number" min="0" defaultValue="0" required /></label>
      <label>المخزون الأولي<input name="stock" type="number" min="0" defaultValue="0" required /></label>
      <button className="primary-button" disabled={busy}>حفظ المنتج</button>
    </form></article>}
    {product && <article className="panel"><h2>بيع {product.name}</h2><form key={product.id} className="data-form" onSubmit={event => save(event, true)}>
      <label>الكمية<input name="quantity" type="number" min="1" max={product.stock} defaultValue="1" required /></label>
      <label>طريقة الدفع<select name="method"><option>نقدي</option><option>تحويل بنكي</option><option>محفظة إلكترونية</option></select></label>
      <button className="primary-button" disabled={busy}>تسجيل البيع</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => setProduct(null)}>إلغاء</button>
    </form></article>}
    {error ? <ErrorState message={error} /> : !data ? <LoadingState /> : !data.records.length
      ? <EmptyState title="لا يوجد منتجات" detail="أضف أول منتج لعرضه في المخزون." />
      : <article className="panel table-card"><div className="data-table"><table>
        <thead><tr><th>المنتج</th><th>المخزون</th><th>السعر</th><th>الحالة</th>{data.canSell && <th>البيع</th>}</tr></thead>
        <tbody>{data.records.map(row => <tr key={row.id}><td><b>{row.name}</b></td><td>{row.stock}</td><td>{money(row.amount)}</td>
          <td><StatusBadge>{row.status}</StatusBadge></td>
          {data.canSell && <td><button className="secondary-button" disabled={busy || row.stock < 1 || row.amount <= 0}
            onClick={() => { setProduct(row); setAdding(false); }}>بيع</button></td>}
        </tr>)}</tbody>
      </table></div></article>}
  </AdminShell>;
}
