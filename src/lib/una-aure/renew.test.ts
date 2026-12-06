import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { openDatabase } from "../db.ts";
import { nowMs } from "../time.ts";
import { accountExpiry, claimRenewal, parseAccount, saveAccount } from "./account.ts";
import { renewedAccount } from "./qq.ts";

test("parseAccount separates QQ renewal grant from playback cookies and validates renewed reply", () => {
  const row = (name: string, value: string) => ({ name, value, domain: ".qq.com" });
  const rows = [
    row("uin", "o123"),
    row("qm_keyst", "test-old"),
    row("psrf_qqopenid", "test-open"),
    row("psrf_qqaccess_token", "test-access"),
    row("psrf_qqrefresh_token", "test-refresh"),
    row("psrf_access_token_expiresAt", "1800000000"),
  ];
  assert.equal(parseAccount(rows.slice(0, 2)).grant, undefined);
  const account = parseAccount(rows);
  assert.equal(account.grant?.refreshToken, "test-refresh");
  assert.deepEqual(Object.keys(account.fields).sort(), ["qm_keyst", "uin"]);

  const at = nowMs();
  account.expires = at + 10000;
  const reply = {
    musicid: 123,
    musickey: "test-new",
    musickeyCreateTime: Math.floor(at / 1000),
    keyExpiresIn: 259200,
    refresh_token: "test-next",
  };
  const next = renewedAccount(account, reply, at);
  assert.ok(next);
  assert.equal(next.grant?.refreshToken, "test-next");
  assert.equal(next.fields.qm_keyst, "test-new");
  assert.equal(renewedAccount(account, { ...reply, musicid: 456 }, at), null);
  assert.equal(renewedAccount(account, { ...reply, keyExpiresIn: 1 }, at), null);
  assert.equal(renewedAccount(account, { ...reply, musickey: "test-old" }, at), null);
});

test("claimRenewal claims within 12h window, retries after cooldown, and respects newer manual upload", (t) => {
  const before = process.env.MASTER_KEY;
  process.env.MASTER_KEY = randomBytes(32).toString("hex");
  const db = openDatabase(":memory:");
  t.after(() => {
    db.close();
    if (before === undefined) delete process.env.MASTER_KEY;
    else process.env.MASTER_KEY = before;
  });

  const at = nowMs();
  const old = {
    fields: { uin: "o123", qm_keyst: "test-old" },
    expires: at + 13 * 3600000,
    grant: {
      openid: "test-open",
      accessToken: "test-access",
      refreshToken: "test-refresh",
      accessExpires: 1800000000,
    },
  };
  saveAccount({ ...old, expires: old.expires + 0.5 }, undefined, db);
  assert.equal(accountExpiry(db), old.expires);
  assert.equal(claimRenewal(at, db), null);

  const first = claimRenewal(at + 3600000, db);
  assert.ok(first);
  assert.equal(claimRenewal(at + 3600001, db), null);

  const retry = claimRenewal(at + 5400000, db);
  assert.ok(retry);
  assert.equal(saveAccount(old, first, db), false);

  const manual = { ...old, expires: at + 72 * 3600000 };
  saveAccount(manual, undefined, db);
  assert.equal(saveAccount(old, retry, db), false);
  assert.equal(accountExpiry(db), manual.expires);
});
