import test from "node:test";
import assert from "node:assert/strict";
import { memberCounts,incomeReport,periodForMonth } from "../lib/management-report.ts";

test("Dashboard stops at today and handles leap February",()=>{
 assert.equal(periodForMonth("2028-02","2028-03-05").to,"2028-02-29");
 assert.equal(periodForMonth("2028-03","2028-03-05").to,"2028-03-05");
});
test("Current membership excludes frozen, expired and pending, including return day",()=>{
 const data=["2026-12-17","2026-12-24","2026-12-25","2026-12-16","2026-12-18","2026-12-19"].map((renewal_date,i)=>({renewal_date,resume_on:i===4?"2026-12-18":null,membership_status:i===5?"بانتظار الدفع":"نشط"}));
 assert.deepEqual(memberCounts(data,"2026-12-17"),{active:3,expiring:2,expired:1,frozen:1});
 assert.equal(memberCounts(data,"2026-12-18").frozen,0);
});
test("Revenue groups keep cents, unassigned income and zero-commission coaches",()=>{
 const r=incomeReport("2026-12-01","2026-12-31",[
 {day:"2026-12-07",amount:10.1,coach_id:"a"},{day:"2026-12-07",amount:0.2,coach_id:"a"},
 {day:"2026-12-31",amount:20},{day:"2027-01-01",amount:100}],
 [{id:"a",full_name:"A"}],[]);
 assert.deepEqual(r.buckets.map(b=>b.gross),[10.3,0,0,0,20]);
 assert.equal(r.coaches[0].gross,10.3);
 assert.equal(r.coaches[0].earned,0);
});
