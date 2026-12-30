import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedOrigins, isAllowedOrigin } from '../src/http/origins.ts';

test('origins use an explicit environment allowlist', () => {
  assert.equal(isAllowedOrigin('http://127.0.0.1:54624', { NODE_ENV: 'development' }), true);
  assert.equal(isAllowedOrigin('http://192.168.1.20:54624', { NODE_ENV: 'development' }), false);
  assert.equal(isAllowedOrigin('http://192.168.1.20:54624', { NODE_ENV: 'development', RIBOYO_ALLOWED_ORIGINS: 'http://192.168.1.20:54624' }), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:54624', { NODE_ENV: 'production' }), false);
  assert.deepEqual([...allowedOrigins({ NODE_ENV: 'production', RIBOYO_ALLOWED_ORIGINS: 'https://riboyo.example' })], ['https://riboyo.example']);
});
