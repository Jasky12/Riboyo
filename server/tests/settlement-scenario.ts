import assert from 'node:assert/strict';

export async function settlementScenario(
  url: string,
  branchId: string,
  credentials: { email: string; password: string },
  persisted?: { qr: string; table: string; product: string },
) {
  const guest = '/public/tables/' + (persisted?.qr ?? 'demo-qr-mesa-02'),
    staff = '/waiter/' + branchId,
    bill = staff + '/tables/' + (persisted?.table ?? 'table_002') + '/bill';
  function client() {
    let cookie = '';
    return async (path: string, body?: unknown, allow = false) => {
      const r = await fetch(url + path, {
        headers: { cookie, origin: 'http://127.0.0.1', 'content-type': 'application/json' },
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
      });
      if (r.headers.getSetCookie().length)
        cookie = r.headers
          .getSetCookie()
          .map((c) => c.split(';')[0])
          .join('; ');
      const data = await r.json().catch(() => null);
      if (allow) return r.status;
      assert.ok(
        r.ok,
        path.replace(/tables\/[^/]+/, 'tables/[redacted]') +
          ' ' +
          r.status +
          ' ' +
          JSON.stringify(data)?.slice(0, 150),
      );
      return data;
    };
  }
  const a = client(),
    b = client(),
    w = client(),
    w2 = client();
  await w('/auth/login', credentials);
  await w2('/auth/login', credentials);
  assert.ok((await a(guest + '/bill', undefined, true)) >= 400);
  const [ana, leo] = await Promise.all([
    a(guest + '/visit', { name: 'Ana' }),
    b(guest + '/visit', { name: 'Leo' }),
  ]);
  assert.notEqual(ana.dinerId, leo.dinerId);
  assert.equal((await a(guest + '/visit')).dinerId, ana.dinerId);
  assert.ok(
    (await a((persisted ? guest + 'invalid' : guest.replace('02', '01')) + '/bill', undefined, true)) >= 400,
  );
  const order = {
    lines: [{ productId: persisted?.product ?? 'product_002', quantity: 1, optionIds: [] }],
  };
  const [one, two] = await Promise.all([a(guest + '/orders', order), b(guest + '/orders', order)]);
  assert.equal((await a(guest + '/orders')).length, 1);
  assert.equal((await b(guest + '/orders'))[0].id, two.id);
  const state = () => a(guest + '/bill');
  assert.equal((await state()).total, 0);
  if (!persisted) await w(staff + '/orders/order_demo_002/decision', { decision: 'reject' });
  for (const o of [one, two]) await w(staff + '/orders/' + o.id + '/decision', { decision: 'approve' });
  let s = await state();
  assert.equal(s.total, 15000);
  const req = {
    action: 'request',
    version: s.version,
    mode: 'equal',
    count: 7,
    method: 'card',
  };
  const quote = await a(guest + '/bill', { ...req, action: 'quote' });
  assert.deepEqual(quote.shares, [2143, 2143, 2143, 2143, 2143, 2143, 2142]);
  assert.deepEqual(
    (await Promise.all([a(guest + '/bill', req, true), b(guest + '/bill', req, true)])).sort(),
    [200, 409],
  );
  s = await state();
  s = await w(bill, { action: 'adjust', version: s.version, count: 3 });
  assert.deepEqual(s.request.shares, [5000, 5000, 5000]);
  s = await w(bill, { action: 'cancel', version: s.version });
  s = await a(guest + '/bill', { ...req, version: s.version, mode: 'mine', method: 'cash' });
  assert.deepEqual(s.request.shares, [7500]);
  assert.equal(
    await w(bill, { action: 'pay', version: s.version, amount: 1, target: leo.dinerId }, true),
    409,
  );
  const payment = { version: s.version, action: 'pay', amount: 3001 };
  assert.ok((await a(guest + '/bill', payment, true)) >= 400);
  assert.deepEqual((await Promise.all([w(bill, payment, true), w(bill, payment, true)])).sort(), [200, 409]);
  s = await state();
  assert.equal(s.due, 11999);
  assert.equal(await w(bill, { version: s.version, action: 'close', confirm: true }, true), 409);
  assert.equal(s.people.find((p: { id: string }) => p.id === ana.dinerId).due, 4499);
  s = await b(guest + '/bill', { ...req, version: s.version, mode: 'all', method: 'transfer' });
  assert.deepEqual(s.request.shares, [11999]);
  s = await w(bill, { action: 'cancel', version: s.version });
  const next = await a(guest + '/orders', order);
  await w(staff + '/orders/' + next.id + '/decision', { decision: 'reject' });
  s = await state();
  assert.deepEqual(
    (
      await a(guest + '/bill', {
        ...req,
        count: 2,
        version: s.version,
        action: 'quote',
      })
    ).shares,
    [6000, 5999],
  );
  await w(bill, { version: s.version, action: 'pay', amount: s.due });
  assert.equal(
    await w(bill, { version: (await state()).version, action: 'close', confirm: true }, true),
    409,
  );
  for (const o of [one, two]) {
    for (const action of ['start', 'ready'])
      await w('/station/kitchen/' + branchId + '/orders/' + o.id + '/transition', {
        action,
      });
    await w(staff + '/orders/' + o.id + '/deliver', {});
  }
  const finalVersion = (await state()).version;
  assert.deepEqual(
    (await Promise.all([
      w(bill, { version: finalVersion, action: 'close', confirm: true }, true),
      w2(bill, { version: finalVersion, action: 'close', confirm: true }, true),
    ])).sort(),
    [200, 409],
  );
  const dashboard = await w(staff + '/dashboard');
  const closedTable = dashboard.tables.find((table: { id: string }) => table.id === (persisted?.table ?? 'table_002'));
  assert.equal(closedTable?.status, 'free');
  assert.equal(closedTable?.activeVisitId ?? null, null);
  assert.equal(closedTable?.qrToken, persisted?.qr ?? 'demo-qr-mesa-02');
  for (const user of [a, b]) assert.ok((await user(guest + '/bill', undefined, true)) >= 400);
}
