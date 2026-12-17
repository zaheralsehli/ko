export type MemberState = {membership_status:string; renewal_date:string|null; resume_on:string|null};
export type IncomeRow = {day:string; amount:number; coach_id?:string|null};
export type TeamRow = {id:string; full_name:string};
export type CommissionTotal = {id:string; earned:number; paid:number; due:number};

export function periodForMonth(month:string,today:string) {
  const [year,index]=month.split("-").map(Number);
  const last=new Date(Date.UTC(year,index,0)).toISOString().slice(0,10);
  return {from:month+"-01",to:last<today?last:today};
}

export function memberCounts(rows:MemberState[],today:string) {
  const end=new Date(today+"T00:00:00Z");
  end.setUTCDate(end.getUTCDate()+7);
  const week=end.toISOString().slice(0,10);
  let active=0, frozen=0, expiring=0, expired=0;
  for (const row of rows) {
    if (row.resume_on && row.resume_on>today) { frozen++; continue; }
    if (row.membership_status!=="نشط" || !row.renewal_date) continue;
    if (row.renewal_date<today) { expired++; continue; }
    active++;
    if (row.renewal_date<=week) expiring++;
  }
  return {active,frozen,expiring,expired};
}

export function incomeReport(from:string,to:string,rows:IncomeRow[],team:TeamRow[],commission:CommissionTotal[]) {
  const buckets=Array.from({length:Math.ceil(Number(to.slice(-2))/7)},(_,i)=>({
    start:i*7+1,end:Math.min(i*7+7,Number(to.slice(-2))),gross:0
  }));
  const totals=new Map<string,number>();
  for (const row of rows) {
    if (row.day<from || row.day>to) continue;
    const cents=Math.round(Number(row.amount)*100);
    buckets[Math.floor((Number(row.day.slice(-2))-1)/7)].gross+=cents;
    if (row.coach_id) totals.set(row.coach_id,(totals.get(row.coach_id)??0)+cents);
  }
  const earnings=new Map(commission.map(c=>[c.id,c]));
  const coaches=team.map(t=>{
    const c=earnings.get(t.id);
    return {id:t.id,name:t.full_name,gross:(totals.get(t.id)??0)/100,earned:c?.earned??0,paid:c?.paid??0,due:c?.due??0};
  }).sort((a,b)=>b.gross-a.gross);
  return {buckets:buckets.map(b=>({...b,gross:b.gross/100})),coaches};
}
