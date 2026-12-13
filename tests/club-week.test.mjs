import assert from "node:assert/strict";
import test from "node:test";
import { clubDate,clubWeek,clubMidnight,nextCalendarDate } from "../lib/club-date.ts";

test("Saturday and Friday belong to the same KO week",()=>{
  const expected={start:"2026-12-12",end:"2026-12-18"};
  for(const day of ["2026-12-12","2026-12-13","2026-12-18"]) assert.deepEqual(clubWeek(day),expected);
  assert.deepEqual(clubWeek("2026-12-19",-1),expected);
});

test("Damascus week boundaries also work across the new year",()=>{
  const range=clubWeek("2027-01-01");
  assert.deepEqual(range,{start:"2026-12-26",end:"2027-01-01"});
  const end=Date.parse(clubMidnight(nextCalendarDate(range.end)));
  assert.equal(clubDate(new Date(end-1)),range.end);
  assert.equal(clubWeek(clubDate(new Date(end))).start,"2027-01-02");
});
