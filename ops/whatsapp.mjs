import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {whatsappNumber} from "../lib/club-whatsapp.mjs";

export async function dispatch(config,claim,record,send=fetch) {
  if(config.KO_WA_ENABLED!=="yes") return;
  const {KO_WA_VERSION:version,KO_WA_PHONE_ID:id,KO_WA_TOKEN:token,KO_WA_RECEIPT:receipt,KO_WA_RENEW:renew}=config;
  if(!/^v\d+\.\d+$/.test(version||"") || !/^\d+$/.test(id||"") || !token ||
    ![receipt,renew].every(t=>t&&/^[a-z0-9_]+$/.test(t))) throw Error("Missing WhatsApp settings");
  for(let i=0;i<20;i++){
    const job=claim();
    if(!job) return;
    const to=whatsappNumber(job.phone);
    if(!to || !["receipt","renew"].includes(job.kind) || job.args.some(v=>v==null)) continue;
    const template={name:job.kind==="receipt"?receipt:renew,language:{code:config.KO_WA_LANGUAGE||"ar"},
      components:[{type:"body",parameters:job.args.map(v=>({type:"text",text:String(v).replace(/\s+/g," ").trim()}))}]};
    const response=await send(`https://graph.facebook.com/${version}/${id}/messages`,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",to,type:"template",template})
    });
    if(!response.ok) throw Error("WhatsApp rejected request "+response.status);
    const mid=(await response.json()).messages?.[0]?.id;
    if(!mid) throw Error("Check delivery manually");
    record(job.key,mid);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const sql=(input,...args)=>execFileSync("psql",["-XAt","-v","ON_ERROR_STOP=1",...args],{input,encoding:"utf8"}).trim();
  await dispatch(process.env,()=>JSON.parse(sql("select public.ko_wa_claim();")||"null"),
    (key,mid)=>sql("update public.ko_wa_dispatch set state='accepted',message_id=:'mid' where event_key=:'key';","-v","key="+key,"-v","mid="+mid));
}
