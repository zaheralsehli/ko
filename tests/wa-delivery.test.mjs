import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatch} from '../ops/whatsapp.mjs';
test('disabled sender takes no jobs',async()=>dispatch({},()=>assert.fail()));
test('template dispatch uses approved config, skips malformed numbers and records acceptance',async()=>{
 const jobs=[{kind:'renew',phone:'123',args:[]},{kind:'renew',key:'r',phone:'0947823402',args:['نور','2026-12-01']},{kind:'receipt',key:'p',phone:'0947823402',args:['نور','PAY','2026-12-01',100,'نقدي']}];
 const sent=[];
 await dispatch({KO_WA_ENABLED:'yes',KO_WA_PHONE_ID:'123',KO_WA_VERSION:'v1.0',KO_WA_TOKEN:'test',KO_WA_RENEW:'notice',KO_WA_RECEIPT:'payment'},()=>jobs.shift(),(k,id)=>sent.push([k,id]),async(url,options)=>{
   const data=JSON.parse(options.body);
   assert.equal(data.to,'963947823402');
   assert.equal(data.template.components[0].parameters.length,data.template.name==='notice'?2:5);
   return Response.json({messages:[{id:data.template.name}]});
 });
 assert.deepEqual(sent,[['r','notice'],['p','payment']]);
});
