// Run: node --experimental-strip-types lib/date-range.test.mjs
import assert from "node:assert/strict";
import { endDateError, assignDateError, isMultiDayPlan } from "./date-range.ts";

assert.equal(endDateError("2026-08-16", "2027-02-12"), null);
assert.equal(endDateError("2026-08-16", "2026-08-17"), null, "one day later is fine");
assert.match(endDateError("2026-08-16", "2026-04-08"), /after the start date/, "Sabina's case");
assert.match(endDateError("2026-08-16", "2026-08-16"), /after the start date/, "same day rejected");
assert.equal(endDateError("2026-08-16", ""), null, "open-ended is fine");
assert.equal(endDateError("", "2026-04-08"), null, "no start yet");
assert.equal(endDateError(null, undefined), null);
// Assigning plans
const quarter = { billingCycle: "quarterly", durationDays: null }; // "QUARTER SEASON-WITHOUT KIT"
const session = { billingCycle: "one-time", durationDays: null }; // ESA 1 hour, padel
const dayPass = { billingCycle: "one-time", durationDays: 1 };
const ptBlock = { billingCycle: "per-session", durationDays: 60 };
assert.equal(isMultiDayPlan(quarter), true);
assert.equal(isMultiDayPlan(ptBlock), true);
assert.equal(isMultiDayPlan(session), false);
assert.equal(isMultiDayPlan(dayPass), false);
assert.match(assignDateError("2026-12-03", "2026-12-03", [quarter]), /longer than a day/, "Hassan's case");
assert.match(assignDateError("2026-12-03", "", [quarter]), /no duration/);
assert.equal(assignDateError("2026-12-03", "2027-03-03", [quarter]), null);
assert.equal(assignDateError("2026-12-03", "2026-12-03", [session]), null);
assert.equal(assignDateError("2026-12-03", "", [session]), null);
assert.equal(assignDateError("2026-12-03", "2026-12-03", [dayPass]), null);
assert.equal(assignDateError("2026-12-03", "", [{ billingCycle: "monthly", durationDays: 30 }]), null, "server computes it");
assert.match(assignDateError("2027-11-26", "2027-05-31", [session]), /before the start/);
assert.match(assignDateError("2026-12-03", "2026-12-03", [session, quarter]), /longer than a day/, "extra plan counts");

console.log("date-range tests passed");
