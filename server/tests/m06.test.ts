import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/http/app.ts";
process.env["NODE_ENV"] = "test";
test("M06 public QR limits catalog to published, available, visible local products", async (ctx) => {
  const server = createApp({ testMemory: true }).listen(0, "127.0.0.1");
  ctx.after(() => {
    server.close();
  });
  await new Promise((resolve) => server.once("listening", resolve));
  const url =
    "http://127.0.0.1:" + (server.address() as { port: number }).port + "/api/";
  let cookie = "";
  async function write(path: string, data = {}, method = "POST") {
    const r = await fetch(url + "owner/" + path, {
      method,
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    assert.ok(r.ok, path + " " + r.status);
    return r.json();
  }
  async function setup(name: string) {
    const r = await fetch(url + "auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: name + "@example.test",
        displayName: "Owner QA",
        password: "Tables-Owner!123Aa",
        companyName: name,
        branchName: "Centro",
        city: "Santiago",
      }),
    });
    cookie = r.headers.get("set-cookie")!.split(";")[0];
    const branchId = (await r.json()).profile.branches[0].id;
    const { sector } = await write("tables/sectors", { name: "Salon" });
    const { table } = await write("tables", {
      sectorId: sector.id,
      name: "Mesa 05",
      capacity: 4,
    });
    const { category } = await write("menu/categories", {
      branchId,
      name: "Entradas",
      visible: true,
      sortOrder: 1,
    });
    const { product } = await write("menu/products", {
      branchId,
      categoryId: category.id,
      name,
      description: "Descripción",
      price: 5000,
      station: "kitchen",
      published: true,
      available: true,
      translations: { en: { name: "Soup", description: "Fresh" } },
      allergens: ["gluten"],
    });
    return { table, category, product, branchId };
  }
  const foreign = await setup("Foreign");
  const { table, category, product, branchId } = await setup("Local");
  const path = url + "public/tables/" + table.qrToken + "/menu";
  const read = async () => {
    const r = await fetch(path + "?branchId=" + foreign.branchId);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    return r.json();
  };
  const data = await read();
  assert.deepEqual(
    [
      data.company,
      data.branch,
      data.table,
      data.products.length,
      data.products[0].translations.en.name,
    ],
    ["Local", "Centro", "Mesa 05", 1, "Soup"],
  );
  assert.doesNotMatch(
    JSON.stringify(data),
    /companyId|branchId|qrToken|session|Foreign|station/,
  );
  for (const change of [
    { available: false },
    { available: true, published: false },
    { published: true, availableDays: [1] },
  ]) {
    await write("menu/products/" + product.id, change, "PATCH");
    if (change.availableDays) {
      await write(
        "menu/products/" + product.id,
        { availableDays: [(await read()).products.length ? 2 : 1] },
        "PATCH",
      );
    }
    assert.equal((await read()).products.length, 0);
  }
  await write(
    "menu/products/" + product.id,
    { availableDays: [1, 2, 3, 4, 5, 6, 7] },
    "PATCH",
  );
  assert.equal((await read()).products.length, 1);
  await write("menu/categories/" + category.id, { visible: false }, "PATCH");
  assert.equal((await read()).categories.length, 0);
  await write("menu/categories/" + category.id, { visible: true }, "PATCH");
  const { menu } = await write("menu/menus", {
    branchId,
    name: "Carta",
    published: false,
  });
  assert.equal((await read()).products.length, 0);
  await write("menu/menus/" + menu.id, { published: true }, "PATCH");
  assert.equal((await read()).products.length, 1);
  assert.equal((await fetch(path, { method: "POST" })).status, 405);
  await write("tables/" + table.id + "/qr/revoke");
  assert.equal((await fetch(path)).status, 404);
});
