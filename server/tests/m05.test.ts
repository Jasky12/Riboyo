process.env["NODE_ENV"] = "test";
import assert from "node:assert/strict";
import test from "node:test";
import { AuthService } from "../src/application/auth.service.ts";
import { TableManagementService } from "../src/application/table-management.service.ts";
import { MemoryStore } from "../src/store/memory-store.ts";

async function fixture() {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = await auth.registerOwner({
    displayName: "Tables Owner",
    email: `tables-${Date.now()}@example.test`,
    password: "Tables-Owner!123Aa",
    companyName: "Tables Company",
    branchName: "Centro",
    city: "Santiago",
    preferredLocale: "es",
  });
  const service = new TableManagementService(auth, store);
  service.createSector(owner.sessionToken, { name: "Centro" });
  return { store, auth, owner, service };
}
test("M05 creates isolated tables, rotates QR and prevents duplicate visits", async () => {
  const x = await fixture();
  const dash = x.service.dashboard(x.owner.sessionToken);
  assert.equal(dash.summary.total, 0);
  const table = x.service.createTable(x.owner.sessionToken, {
    branchId: dash.branch.id,
    sectorId: dash.sectors[0].id,
    name: "Terraza 01",
    capacity: 2,
  });
  const qr = table.qrToken;
  const visit = x.service.startVisit(x.owner.sessionToken, table.id);
  assert.equal(
    x.service
      .dashboard(x.owner.sessionToken)
      .tables.find((t) => t.id === table.id)?.status,
    "occupied_unassigned",
  );
  assert.throws(() => x.service.startVisit(x.owner.sessionToken, table.id), {
    code: "CONFLICT",
  });
  assert.notEqual(
    x.service.revokeQr(x.owner.sessionToken, table.id).qrToken,
    qr,
  );
  x.service.endVisit(x.owner.sessionToken, table.id);
  assert.equal(
    x.service
      .dashboard(x.owner.sessionToken)
      .tables.find((t) => t.id === table.id)?.status,
    "free",
  );
  assert.ok(visit.token);
});
test("M05 denies cross-company and write actions without permission", async () => {
  const x = await fixture();
  const other = x.store.createCompany({ name: "Other", slug: "other" });
  const otherBranch = x.store.createBranch({
    companyId: other.id,
    name: "Other",
    slug: "other",
    city: "Santiago",
  });
  assert.throws(
    () => x.service.dashboard(x.owner.sessionToken, otherBranch.id),
    { code: "AUTH_FORBIDDEN" },
  );
});
import { OwnerManagementService } from "../src/application/owner-management.service.ts";
import { createApp } from "../src/http/app.ts";
test("M05 CRUD, branch boundaries, invalid edits and assignment", async () => {
  const { store, service: s, owner: o } = await fixture(),
    k = o.sessionToken,
    d = s.dashboard(k),
    a = d.sectors[0],
    b = s.createSector(k, { name: "Patio" });
  const t = s.createTable(k, { sectorId: a.id, name: "Uno", capacity: 4 }),
    u = s.createTable(k, { sectorId: a.id, name: "Dos", capacity: 2 });
  const other = store.createBranch({
    name: "Norte",
    slug: "norte",
    city: "Santiago",
    companyId: a.companyId,
  });
  const foreign = s.createSector(k, { branchId: other.id, name: "Norte" });
  for (const patch of [
    { name: " DOS " },
    { capacity: -1 },
    { capacity: 1.5 },
    { capacity: 100 },
    { sectorId: "invalid" },
    { sectorId: foreign.id },
    { status: "free" },
  ])
    assert.throws(() => s.updateTable(k, t.id, patch));
  assert.throws(() => s.remove(k, a.id, true));
  assert.equal(s.createSector(k, { name: "Terraza" }, b.id).name, "Terraza");
  assert.equal(
    s.updateTable(k, t.id, { sectorId: b.id, name: "Tres", capacity: 6 })
      .capacity,
    6,
  );
  s.startVisit(k, t.id);
  assert.throws(() => s.remove(k, t.id));
  assert.throws(() => s.updateTable(k, t.id, { assignedUserId: "bad" }));
  assert.equal(
    s.updateTable(k, t.id, { assignedUserId: o.profile.user.id }).status,
    "occupied_assigned",
  );
  s.endVisit(k, t.id);
  s.remove(k, t.id);
  s.remove(k, b.id, true);
  assert.deepEqual(s.dashboard(k).tables, [u]);
});
test("M05 guest expiry, staff expiry, rotation and closure", async (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { service: s, owner: o, auth } = await fixture(),
    k = o.sessionToken,
    t = s.createTable(k, {
      sectorId: s.dashboard(k).sectors[0].id,
      name: "T",
      capacity: 2,
    });
  assert.throws(() => s.guest(t.qrToken, undefined, true));
  s.startVisit(k, t.id);
  const g = s.guest(t.qrToken, undefined, true);
  assert.ok(g.until);
  assert.equal(g.table, "T");
  assert.equal(g.branch, "Centro");
  ctx.mock.timers.tick(1800001);
  assert.equal(s.guest(t.qrToken, g.session).until, null);
  const q = s.revokeQr(k, t.id).qrToken;
  assert.throws(() => s.guest(t.qrToken));
  const g2 = s.guest(q, undefined, true);
  s.endVisit(k, t.id);
  assert.equal(s.guest(q, g2.session).until, null);
  s.startVisit(k, t.id);
  // Keep the authenticated staff session active while advancing the table clock.
  auth.getProfile(k);
  ctx.mock.timers.tick(7200001);
  auth.getProfile(k);
  assert.equal(s.dashboard(k).summary.free, 1);
  s.startVisit(k, t.id);
});
test("M05 manager read-only", async () => {
  const { auth, store, owner, service } = await fixture(),
    os = new OwnerManagementService(auth, store),
    branchId = owner.profile.branches[0].id;
  const inv = os.createInvitation(owner.sessionToken, {
    email: "reader@example.test",
    assignments: [{ branchId, role: "branch_admin", actions: ["read"] }],
  });
  const k = (await os.acceptInvitation({
    token: inv.token,
    displayName: "Test Manager",
    password: "Manager-test-2026!",
    preferredLocale: "es",
  })).sessionToken;
  const sectorId = service.dashboard(k).sectors[0].id,
    t = service.createTable(owner.sessionToken, {
      sectorId,
      name: "T",
      capacity: 4,
    });
  for (const f of [
    () => service.createSector(k, { name: "X" }),
    () => service.startVisit(k, t.id),
    () => service.remove(k, t.id),
    () => service.revokeQr(k, t.id),
  ])
    assert.throws(f, { code: "AUTH_FORBIDDEN" });
});
test("M05 concurrent HTTP requests open one visit", async (ctx) => {
  const server = createApp({ testMemory: true }).listen(0, "127.0.0.1");
  ctx.after(() => {
    server.close();
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const url =
    "http://127.0.0.1:" + (server.address() as { port: number }).port + "/api/";
  let cookie = "";
  const post = (p: string, data = {}) =>
    fetch(url + p, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const r = await post("auth/register", {
    email: "concurrent@example.test",
    password: "Tables-Owner!123Aa",
    displayName: "QA Owner",
    companyName: "Company",
    branchName: "Centro",
    city: "Santiago",
  });
  cookie = r.headers.get("set-cookie")!.split(";")[0];
  const { sector } = await (
    await post("owner/tables/sectors", { name: "Salon" })
  ).json();
  const { table } = await (
    await post("owner/tables", { sectorId: sector.id, name: "T", capacity: 4 })
  ).json();
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      post("owner/tables/" + table.id + "/visits"),
    ),
  );
  const path = "public/tables/" + table.qrToken + "/visit";
  const guest = await post(path);
  assert.equal(guest.status, 200);
  const guestCookie = guest.headers.get("set-cookie")!.split(";")[0];
  const lookup = () => fetch(url + path, { headers: { cookie: guestCookie } });
  assert.ok((await (await lookup()).json()).until);
  await post("owner/tables/" + table.id + "/qr/revoke");
  assert.equal((await lookup()).status, 404);
  assert.equal(results.filter((x) => x.status === 201).length, 1);
  assert.equal(results.filter((x) => x.status === 409).length, 9);
});
