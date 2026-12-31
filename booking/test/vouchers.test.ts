import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { randomCode } from "../src/ids";

function openDb() {
  const db = new Database(":memory:");
  const dir = path.join(import.meta.dirname, "..", "migrations");
  for (const file of fs.readdirSync(dir).sort()) {
    db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  return db;
}

describe("gift voucher codes", () => {
  it("stores unique codes and allows only one redeem", () => {
    const db = openDb();
    const codes = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      let code = randomCode(12);
      while (codes.has(code)) code = randomCode(12);
      codes.add(code);
      db.prepare(
        `INSERT INTO gift_vouchers (
          id, code, public_token, plan_id, party_size, amount, buyer_name, buyer_email,
          recipient_name, message, status, created_at
        ) VALUES (?, ?, ?, 'plan_solo', 1, 2000, 'Buyer', 'buyer@example.com', 'Guest', '', 'unused', '2026-12-31')`,
      ).run(`g${i}`, code, `tok${i}`);
    }
    expect(codes.size).toBe(40);
    const first = [...codes][0];
    const row = db.prepare("SELECT id, status FROM gift_vouchers WHERE code = ?").get(first) as {
      id: string;
      status: string;
    };
    const once = db
      .prepare("UPDATE gift_vouchers SET status = 'redeemed' WHERE id = ? AND status = 'unused'")
      .run(row.id);
    const twice = db
      .prepare("UPDATE gift_vouchers SET status = 'redeemed' WHERE id = ? AND status = 'unused'")
      .run(row.id);
    expect(once.changes).toBe(1);
    expect(twice.changes).toBe(0);
    expect(() =>
      db
        .prepare(
          `INSERT INTO gift_vouchers (
            id, code, public_token, plan_id, party_size, amount, buyer_name, buyer_email,
            recipient_name, message, status, created_at
          ) VALUES ('dup', ?, 'other', 'plan_solo', 1, 2000, 'Buyer', 'buyer@example.com', 'Guest', '', 'unused', '2026-12-31')`,
        )
        .run(first),
    ).toThrow();
  });
});
