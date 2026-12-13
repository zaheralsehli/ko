import assert from "node:assert/strict";
import test from "node:test";
import { membershipQuote as quote } from "../lib/membership-term.ts";

test("first membership and expired renewal use today's club date", () => {
  for (const old of [null, "2026-12-12", "2026-12-13"]) {
    assert.deepEqual(quote("2026-12-13", old, 1, 1600), {base:"2026-12-13",endDate:"2027-01-13",amount:"1600"});
  }
});
test("two months extend an early renewal from the paid-through date", () => {
  assert.deepEqual(quote("2026-12-13", "2027-01-13", 2, 1600), {base:"2027-01-13",endDate:"2027-03-13",amount:"3200"});
});
test("end of month, leap day and direct multi-month offsets", () => {
  for (const [start, months, end] of [
    ["2027-01-31",1,"2027-02-28"],["2028-01-31",1,"2028-02-29"],
    ["2028-02-29",12,"2029-02-28"],["2027-01-31",2,"2027-03-31"],
    ["2027-01-31",3,"2027-04-30"],["2027-08-31",6,"2028-02-29"]
  ]) assert.equal(quote(start,null,months,10).endDate,end);
});
test("zero or missing price requires a manual amount, cents remain exact", () => {
  for (const missing of [0,null,undefined,-1]) assert.equal(quote("2026-12-13",null,2,missing).amount,"");
  assert.equal(quote("2026-12-13",null,3,"100.10").amount,"300.3");
  assert.throws(()=>quote("2026-12-13",null,0,10), RangeError);
});
