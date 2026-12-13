import assert from "node:assert/strict";
import test from "node:test";
import { visibleNavigation } from "../lib/booking-navigation.ts";

test("appointment shortcuts stay hidden while courses, attendance and lessons remain visible", () => {
  for (const path of ["/schedule", "/schedule/online", "/dashboard/online-bookings", "/book"]) assert.equal(visibleNavigation(path),false);
  for (const path of ["/dashboard/today","/dashboard/courses","/attendance/scan","/online-learning","/dashboard/finance"]) assert.equal(visibleNavigation(path),true);
});
