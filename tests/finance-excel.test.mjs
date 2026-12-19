import test from "node:test";
import assert from "node:assert/strict";
import {unzipSync,strFromU8} from "fflate";
import {financeSheets,ledger,expenseFile} from "../lib/finance-excel.mjs";
import {workbook} from "../lib/xlsx.mjs";

test("Excel exports full ledger, numeric money and inert text in Damascus time",()=>{
 const rows=Array.from({length:503},(_,i)=>({voucher_number:"KO-"+i,title:"=1+1 & <نص>",amount:"210.25",occurred_at:"2026-12-01T22:30:00Z"}));
 const files=unzipSync(workbook([ledger(rows)],"النساء"));
 const xml=strFromU8(files["xl/worksheets/sheet1.xml"]);
 assert.match(xml,/KO-502/);
 assert.match(xml,/02\/12\/2026/);
 assert.match(xml,/210.25<\/v>/);
 assert.match(xml,/=1\+1 &amp; &lt;نص&gt;/);
 assert.doesNotMatch(xml,/<f>/);
 assert.match(xml,/rightToLeft="1"/);
});
test("restricted reports omit management figures",()=>{
 const data={kpis:{netProfit:99999},coachTotals:[],comparison:[],report:{partners:[{name:"خاص"}]}};
 for(const supervisor of [true,false]){
   const sheets=financeSheets({role:"coach",supervisor},data,[]);
   assert.doesNotMatch(JSON.stringify(sheets),/خاص|99999|الأقسام|حصص الشركاء/);
 }
});
test("monthly expense sheet omits other sections for supervisors",async()=>{
 const file=expenseFile({role:"coach",supervisor:true,department:"women"},[{name:"ماء",total:30,count:1,months:{"2026-12":30}}],["2026-12"],"2026-12-01","2026-12-31");
 const xml=strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))["xl/worksheets/sheet1.xml"]);
 assert.match(xml,/النساء/);
 assert.doesNotMatch(xml,/الشباب/);
 assert.match(xml,/الإجمالي/);
 assert.match(file.headers.get("content-disposition"),/xlsx/);
});
