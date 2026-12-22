import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import {
  hashPassword,
  safeSharedItems,
  safeStats,
  validPassword,
  validState,
  validUsername,
  verifyPassword,
} from "../api/_lib.js";

test("usernames and passwords are validated for custom accounts", () => {
  assert.equal(validUsername("lockin_user"), true);
  assert.equal(validUsername("Uppercase"), false);
  assert.equal(validUsername("ab"), false);
  assert.equal(validPassword("correct-horse"), true);
  assert.equal(validPassword("short"), false);
});

test("new passwords are stored as salted scrypt hashes", async () => {
  const { salt, hash } = await hashPassword("test-password-123");
  const user = { password_salt: salt, password_hash: hash, password_scheme: "scrypt" };
  assert.notEqual(hash, "test-password-123");
  assert.equal(await verifyPassword("test-password-123", user), true);
  assert.equal(await verifyPassword("wrong-password", user), false);
});

test("legacy bcrypt hashes can be verified during account migration", async () => {
  const password_hash = await bcrypt.hash("existing-password", 4);
  assert.equal(
    await verifyPassword("existing-password", { password_hash, password_scheme: "bcrypt" }),
    true,
  );
  assert.equal(
    await verifyPassword("different-password", { password_hash, password_scheme: "bcrypt" }),
    false,
  );
  assert.equal(
    await verifyPassword("existing-password" + "x".repeat(80), { password_hash, password_scheme: "bcrypt" }),
    false,
  );
});

test("profile stats and shared plan payloads reject invalid data", () => {
  assert.equal(safeStats({
    date: "2026-12-22",
    today: "2 of 5",
    week: [null, 20, 40, 60, 80, 100, null],
    onPlan: 2,
    days: 5,
  }).week.length, 7);
  assert.equal(safeStats({ date: "bad" }), null);
  assert.equal(validState({ fields: [], days: {} }), true);
  assert.equal(validState({ data: "x".repeat(250001) }), false);

  const items = safeSharedItems([
    { g: "Morning", n: "Drink water", t: "yn", days: [1, 2] },
    { g: "Mine", n: "starve myself", t: "yn" },
    { g: "Unknown", n: "Skip", t: "yn" },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].n, "Drink water");
});
