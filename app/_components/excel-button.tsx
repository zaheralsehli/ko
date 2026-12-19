"use client";
import { useState } from "react";

export function ExcelButton({url,label="تصدير Excel",disabled=false}:{url:string;label?:string;disabled?:boolean}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function save(){
    setBusy(true);
    setError(false);
    try {
      const response=await fetch(url+"&format=xlsx",{cache:"no-store"});
      if(!response.ok || !response.headers.get("content-type")?.includes("spreadsheetml")) throw Error();
      const link=document.createElement("a");
      link.download=response.headers.get("content-disposition")?.match(/filename="([\w.-]+)"/)?.[1]??"KO.xlsx";
      link.href=URL.createObjectURL(await response.blob());
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    } catch {setError(true);}
    finally {setBusy(false);}
  }
  return <>
    <button className="secondary-button" type="button" disabled={busy||disabled} onClick={save}>{busy?"جارٍ تجهيز الملف…":label}</button>
    {error&&<small role="alert">تعذّر تنزيل الملف. تحقق من الفترة وأعد المحاولة.</small>}
  </>;
}
