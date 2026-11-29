// Run: node --experimental-strip-types lib/email.test.mjs
import assert from "node:assert/strict";
import { isValidEmail, emailProblem } from "./email.ts";

const good = [
  "nosiba.bana@gmail.com",
  "a@b.co",
  "first.last+tag@sub.example.com",
  "o'brien@example.org",
  "user_1@my-company.sa",
  "  padded@example.com  ",
];
for (const e of good) assert.equal(isValidEmail(e), true, `should accept ${e}`);

const bad = [
  "nosiba.bana@gmail.com.", // trailing full stop: the INV-2026-0473 case
  "name@company",            // no TLD
  "name@.com",
  "name@gmail..com",
  ".name@gmail.com",
  "name.@gmail.com",
  "na..me@gmail.com",
  "name@-gmail.com",
  "name@gmail-.com",
  "name@gmail.c",
  "name@gmail.c0m",
  "name@@gmail.com",
  "name @gmail.com",
  "name@gmail .com",
  "@gmail.com",
  "name",
  "",
];
for (const e of bad) assert.equal(isValidEmail(e), false, `should reject ${JSON.stringify(e)}`);

assert.equal(emailProblem(""), null);
assert.equal(emailProblem("   "), null);
assert.equal(emailProblem(null), null);
assert.equal(emailProblem("ok@example.com"), null);
assert.match(emailProblem("nosiba.bana@gmail.com."), /full stop/);
assert.match(emailProblem("nosiba"), /@ sign/);
assert.match(emailProblem("name@company"), /valid email/);

console.log("email tests passed");
