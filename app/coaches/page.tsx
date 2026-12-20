"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {AdminShell,EmptyState,ErrorState,LoadingState,money,StatusBadge} from "@/app/_components/admin-shell";
import {WhatsAppAction} from "@/app/_components/whatsapp-action";
import {basis,net,SheetDetails,Payout,currentMonth,type Cash,type Sheet} from "@/app/_components/staff-month";
import "./staff-month.css";

type Coach={id:string;staff_code:string;full_name:string;phone:string;specialties:string;employment_status:string;activeCourses:number;traineeCount:number;sheet:Sheet|null};
type Data={coaches:Coach[];cash:Cash|null;canManage:boolean};
export default function CoachesPage(){
  const [month,setMonth]=useState(currentMonth);
  const [data,setData]=useState<Data>();
  const [query,setQuery]=useState("");
  const [notice,setNotice]=useState("");
  const [error,setError]=useState(false);
  const [version,setVersion]=useState(0);
  const [open,setOpen]=useState<{id:string;pay:boolean}>();
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/coaches?month="+month,{signal:controller.signal,cache:"no-store"}).then(async response=>{
      if(!response.ok)throw Error();
      const next=await response.json();
      if(!controller.signal.aborted)setData(next);
    }).catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[month,version]);
  function reload(msg:string){
    setData(undefined);setError(false);setOpen(undefined);setNotice(msg);setVersion(v=>v+1);
  }
  const filtered=data?.coaches.filter(c=>(c.full_name+" "+(c.specialties||"")+" "+(c.phone||"")).includes(query.trim()));
  const selected=filtered?.find(c=>c.id===open?.id);
  return <AdminShell title="إدارة الكباتن والموظفين" subtitle="المستحقات والدفعات حسب الشهر" active="/coaches"
    action={data?.canManage&&<Link className="primary-button" href="/users">＋ إنشاء حساب كوتش</Link>}>
    <div className="data-toolbar">
      <label>شهر الاستحقاق <input type="month" value={month} min="2000-01" max={currentMonth()} onChange={e=>{
        const m=e.target.value;if(m&&m!==month&&m<=currentMonth()&&m>="2000-01"){setMonth(m);reload("");}
      }}/></label>
      <input placeholder="ابحث بالاسم أو الاختصاص أو الهاتف" value={query} onChange={e=>{setOpen(undefined);setQuery(e.target.value);}}/>
      <button className="secondary-button" onClick={()=>reload("")}>تحديث</button>
    </div>
    {notice&&<p className="notice" role="status">{notice}</p>}
    {error?<ErrorState message="تعذّر تحميل كشف الشهر. اضغط تحديث."/>:!filtered?<LoadingState/>:!filtered.length?<EmptyState title="لا توجد نتائج" detail="غيّر عبارة البحث."/>:
      <article className="panel table-card ko-staff"><table><thead><tr><th>الكابتن أو الموظف</th><th>نوع الاستحقاق</th><th>مستحق الشهر</th><th>المدفوع</th><th>متبقي الشهر</th><th>الإجراءات</th></tr></thead>
      <tbody>{filtered.map(c=>{
        const s=c.sheet;
        return <tr key={c.id}>
          <td><Link href={"/coaches/"+c.id}><b>{c.full_name}</b></Link> <StatusBadge>{c.employment_status}</StatusBadge>
            <small>{c.specialties} · {c.activeCourses} دورات · {c.traineeCount} متدربين</small>
            {c.phone&&<WhatsAppAction phone={c.phone} name={c.full_name}/>}
          </td>
          <td data-label="نوع الاستحقاق">{s?basis(s):"—"}</td>
          <td data-label="مستحق الشهر">{s?money(s.earned):"—"}</td>
          <td data-label="المدفوع">{s?money(s.paid):"—"}</td>
          <td data-label="متبقي الشهر"><b>{s?net(s):"—"}</b>{s?.estimated&&<small>تقديري</small>}</td>
          <td><div className="member-row-actions">
            {s&&<button className="secondary-button" onClick={()=>setOpen({id:c.id,pay:false})}>كشف الحساب</button>}
            {s?.canPay&&data?.cash&&<button className="primary-button" onClick={()=>setOpen({id:c.id,pay:true})}>صرف دفعة</button>}
            <Link href={"/coaches/"+c.id}>عرض التفاصيل</Link>
          </div></td>
        </tr>;
      })}</tbody></table></article>}
    {selected?.sheet&&<dialog className="ko-month-dialog" ref={d=>{if(d&&!d.open)d.showModal();}} onCancel={()=>setOpen(undefined)}>
      <button className="secondary-button" onClick={()=>setOpen(undefined)}>إغلاق</button>
      <h2>{selected.full_name} · {month}</h2>
      <p>المستحق {money(selected.sheet.earned)} · المدفوع {money(selected.sheet.paid)} · المتبقي {net(selected.sheet)}</p>
      {open?.pay&&selected.sheet.canPay&&data?.cash&&<Payout sheet={selected.sheet} cash={data.cash} id={selected.id} name={selected.full_name} month={month} done={reload}/>}
      <SheetDetails sheet={selected.sheet}/>
    </dialog>}
  </AdminShell>;
}
