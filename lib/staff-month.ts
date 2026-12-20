import {clubDate,isCalendarDate} from "./club-date";
import {supabaseRest} from "./supabase-rest";
import type {Cash,Sheet} from "@/app/_components/staff-month";

export async function staffMonth(actor:string,month=clubDate().slice(0,7),staff?:string){
  if(!isCalendarDate(month+"-01")||month>clubDate().slice(0,7)||month<"2000-01")throw Error("Invalid month");
  const response=await supabaseRest("rpc/ko_staff_month",{method:"POST",body:JSON.stringify({p_actor:actor,p_month:month+"-01",p_staff:staff??null})});
  if(!response.ok)throw Error("Staff statement unavailable");
  return response.json() as Promise<{rows:Record<string,Sheet>;cash:Cash|null}>;
}
