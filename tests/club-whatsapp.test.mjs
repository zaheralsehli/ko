import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneDigits, phoneVariants, whatsappLink, whatsappNumber, receiptMessage, renewalMessage } from '../lib/club-whatsapp.mjs';

const m = {id:'m', full_name:'نور & علي', renewal_date:'2026-12-17', membership_status:'نشط'};
const p = {id:'p', invoice_number:'PAY-1', member_id:'m', invoice_id:'i', currency:'SYP', amount:400, method:'نقدي'};
const bill = {id:'i', member_id:'m', invoice_number:'INV-1', total:1000, discount_amount:200, amountDue:600, status:'issued'};
const today = m.renewal_date;
test('Syrian, international and invalid numbers',()=>{
  for (const n of ['٠٩٤٧ ٨٢٣ ٤٠٢','00963947823402','+963 947 823 402','۹۴۷۸۲۳۴۰۲']) assert.equal(whatsappNumber(n),'963947823402');
  assert.equal(whatsappNumber('+4915112345678'),'4915112345678');
  for(const n of [null,'','0947','09abc47823402','+9630947823402']) assert.equal(whatsappLink(n,'x'),'');
});
test('partial payment, discount and encoded Arabic text',()=>{
  const text = receiptMessage(m,p,bill,today);
  for(const part of ['400','600','200','1,000','نقدي','PAY-1','INV-1',today]) assert.ok(text.includes(part),part);
  const u = new URL(whatsappLink('0947823402',text));
  assert.equal(u.pathname,'/963947823402');
  assert.equal(u.searchParams.get('text'),text);
});
test('paid invoice and wallet payment',()=>{
  const text = receiptMessage(m,{...p,method:'محفظة إلكترونية',amount:600},{...bill,status:'paid',amountDue:0},today);
  assert.match(text,/الفاتورة: 0 ل.س/);
  assert.match(text,/محفظة إلكترونية/);
});
test('no receipt on refunds, missing, void or mismatched records',()=>{
  for(const change of [{refunded_amount:1},{refunded_amount:400},{member_id:'other'},{amount:0},{currency:'USD'}])
    assert.equal(receiptMessage(m,{...p,...change},bill,today),'');
  for(const b of [null,{...bill,status:'void'},{...bill,member_id:'other'},{...bill,id:'wrong'}])
    assert.equal(receiptMessage(m,p,b,today),'');
});
test('renewal before, on and after due date',()=>{
  assert.match(renewalMessage(m,'2026-12-16',today),/موعد تجديد/);
  assert.match(renewalMessage(m,today,today),/اليوم/);
  assert.match(renewalMessage(m,'2026-12-18',today),/انتهى/);
});
test('no reminder after renewal, during freeze or for pending payment',()=>{
  for(const change of [{resume_on:'2026-12-19'},{renewal_date:'2027-01-17'},{membership_status:'بانتظار الدفع'}])
    assert.equal(renewalMessage({...m,...change},today,today),'');
});

test('legacy member phone digits display, search and link consistently',()=>{
  const forms = ['0947823402','٠٩٤٧٨٢٣٤٠٢','۰۹۴۷۸۲۳۴۰۲'];
  for(const value of [...forms,'٠9۴٧8٢3402']){
    assert.equal(phoneDigits(value),forms[0]);
    assert.ok(forms.every(n=>phoneVariants(value).includes(n)));
    assert.equal(new URL(whatsappLink(value,'مرحبا')).pathname,'/963947823402');
  }
  assert.equal(phoneDigits(null),'');
});
