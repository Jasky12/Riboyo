import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/http/app.ts';

test('HTTP health and shared demo routes respond with JSON', async () => {
  const server = createApp({ testMemory: true }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const healthResponse = await fetch(`${baseUrl}/api/health`);
    const health = (await healthResponse.json()) as { status: string };
    assert.equal(healthResponse.status, 200);
    assert.equal(health.status, 'ok');
    assert.equal(healthResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthResponse.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthResponse.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    const cors = await fetch(`${baseUrl}/api/health`, { headers: { origin: 'http://127.0.0.1:54624' } });
    assert.equal(cors.headers.get('access-control-allow-origin'), 'http://127.0.0.1:54624');
    const deniedPreflight = await fetch(`${baseUrl}/api/health`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    assert.equal(deniedPreflight.status, 403);

    const registration = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: randomUUID() + '@example.test', password: randomUUID(),
        displayName: 'QA', companyName: 'QA Technical', branchName: 'Centro', city: 'Santiago' }),
    });
    assert.equal(registration.status, 201);
    const cookie = registration.headers.getSetCookie()[0].split(';')[0];
    const { profile } = await registration.json();
    const invalidResponse = await fetch(`${baseUrl}/api/demo/probes`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-riboyo-technical': '1' },
      body: JSON.stringify({ label: '', branchId: profile.activeBranchId }),
    });
    const invalidBody = (await invalidResponse.json()) as { error: { code: string } };
    assert.equal(invalidResponse.status, 400);
    assert.equal(invalidBody.error.code, 'INVALID_FIELD');

    const deniedResponse = await fetch(`${baseUrl}/api/demo/state`);
    assert.equal(deniedResponse.status, 404);

    const oversizedResponse = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email: 'a'.repeat(20_000), password: 'x' }),
      headers: { 'content-type': 'application/json' },
    });
    assert.equal(oversizedResponse.status, 413);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
