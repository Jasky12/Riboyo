import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { AuthService } from '../src/application/auth.service.ts';
import { createApp } from '../src/http/app.ts';
import { MenuManagementService } from '../src/application/menu-management.service.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

const previousNodeEnv = process.env['NODE_ENV'];
process.env['NODE_ENV'] = 'test';
test.after(() => { if (previousNodeEnv === undefined) delete process.env['NODE_ENV']; else process.env['NODE_ENV'] = previousNodeEnv; });

async function fixture(prefix: string) {
  const store = new MemoryStore();
  const auth = new AuthService(store);
  const owner = await auth.registerOwner({ displayName: `${prefix} Owner`, email: `${randomUUID()}@example.test`, password: `Owner-${randomUUID()}Aa1!`, companyName: `${prefix} Company`, branchName: `${prefix} Main`, city: 'Santiago', preferredLocale: 'es' });
  return { store, auth, menu: new MenuManagementService(auth, store), owner };
}

test('M04 catalog CRUD stores categories, products, translations, images, allergens and modifiers', async () => {
  const a = await fixture('Catalog');
  const branchId = a.owner.profile.branches[0].id;
  const catalog = a.menu.catalog(a.owner.sessionToken, branchId);
  assert.equal(catalog.products.length, 0);
  const category = a.menu.createCategory(a.owner.sessionToken, { branchId, name: 'Postres', icon: '🍰', sortOrder: 8, visible: true });
  const translations = Object.fromEntries(['es', 'en', 'fr', 'ht', 'pt', 'it'].map((locale) => [locale, { name: `Dessert ${locale}`, description: `Description ${locale}` }]));
  const product = a.menu.createProduct(a.owner.sessionToken, {
    branchId, categoryId: category.id, name: 'Tiramisú', description: 'Tiramisú de la casa', price: 8900, imageUrl: '/mesa-riboyo.png', translations,
    allergens: ['gluten', 'dairy'], station: 'kitchen', available: true, published: true,
    modifiers: [{ name: 'Extras', min: 0, max: 2, options: [{ name: 'Cacao', price: 500 }, { name: 'Frutilla', price: 900 }] }],
  });
  assert.equal(product.price, 8900);
  assert.deepEqual(Object.keys(product.translations).sort(), ['en', 'es', 'fr', 'ht', 'it', 'pt']);
  assert.equal(product.modifiers[0].options[1].price, 900);
  const updated = a.menu.updateProduct(a.owner.sessionToken, product.id, { available: false, published: false, price: 9100 });
  assert.equal(updated.available, false);
  assert.equal(updated.published, false);
  assert.equal(a.menu.catalog(a.owner.sessionToken, branchId).products[0].price, 9100);
  assert.equal(a.menu.publishedCatalog(a.owner.sessionToken, branchId).products.some((item) => item.id === product.id), false);
  assert.throws(() => a.menu.createProduct(a.owner.sessionToken, { branchId, categoryId: category.id, name: 'Bad', description: 'Bad', price: 1, imageUrl: 'https://unsafe.example/photo.jpg' }), { code: 'INVALID_FIELD' });
  assert.throws(() => a.menu.createProduct(a.owner.sessionToken, { branchId, categoryId: category.id, name: 'Spoofed', description: 'Bad', price: 1, imageUrl: 'data:image/png;base64,AAAA' }), { code: 'INVALID_FIELD' });
  assert.throws(() => a.menu.createProduct(a.owner.sessionToken, { branchId, categoryId: category.id, name: 'Traversal', description: 'Bad', price: 1, imageUrl: '/../private.png' }), { code: 'INVALID_FIELD' });
  assert.throws(() => a.menu.createProduct(a.owner.sessionToken, { branchId, categoryId: category.id, name: 'Truncated', description: 'Bad', price: 1, imageUrl: 'data:image/png;base64,iVBORw0KGgo=' }), { code: 'INVALID_FIELD' });
});

test('M04 menu publication and availability filters expose only published products', async () => {
  const a = await fixture('Publish');
  const branchId = a.owner.profile.branches[0].id;
  const category = a.menu.createCategory(a.owner.sessionToken, { branchId, name: 'Carta', visible: true });
  const menu = a.menu.createMenu(a.owner.sessionToken, { branchId, name: 'Carta de verano', published: false });
  const product = a.menu.createProduct(a.owner.sessionToken, { branchId, categoryId: category.id, name: 'Jugo natural', description: 'Jugo fresco', price: 2500, station: 'bar', available: true, published: false });
  assert.equal(a.menu.publishedCatalog(a.owner.sessionToken, branchId).products.length, 0);
  a.menu.updateMenu(a.owner.sessionToken, menu.id, { published: true });
  a.menu.updateProduct(a.owner.sessionToken, product.id, { published: true });
  assert.equal(a.menu.publishedCatalog(a.owner.sessionToken, branchId).products[0].name, 'Jugo natural');
  a.menu.updateProduct(a.owner.sessionToken, product.id, { available: false });
  assert.equal(a.menu.publishedCatalog(a.owner.sessionToken, branchId).products.length, 0);
});

test('M04 denies cross-company catalog access and protects category deletion', async () => {
  const a = await fixture('Tenant A');
  const b = await fixture('Tenant B');
  const branchA = a.owner.profile.branches[0].id;
  const category = a.menu.createCategory(a.owner.sessionToken, { branchId: branchA, name: 'A category' });
  const product = a.menu.createProduct(a.owner.sessionToken, { branchId: branchA, categoryId: category.id, name: 'A product', description: 'A description', price: 1000 });
  assert.throws(() => b.menu.catalog(b.owner.sessionToken, branchA), { code: 'RESOURCE_NOT_FOUND' });
  assert.throws(() => b.menu.updateProduct(b.owner.sessionToken, product.id, { price: 1 }), { code: 'RESOURCE_NOT_FOUND' });
  assert.throws(() => a.menu.deleteCategory(a.owner.sessionToken, category.id), { code: 'CATEGORY_IN_USE' });
  a.menu.deleteProduct(a.owner.sessionToken, product.id);
  a.menu.deleteCategory(a.owner.sessionToken, category.id);
  assert.equal(a.menu.catalog(a.owner.sessionToken, branchA).categories.some((item) => item.id === category.id), false);
});

test('M04 HTTP routes expose the owner catalog and reject unauthenticated access', async () => {
  const server = createApp({ testMemory: true }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, body?: unknown, cookie?: string, method = body ? 'POST' : 'GET') => fetch(`${baseUrl}/api${path}`, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    const registration = await request('/auth/register', {
      displayName: 'M04 HTTP Owner', email: `${randomUUID()}@example.test`, password: `Owner-${randomUUID()}Aa1!`,
      companyName: 'M04 HTTP Company', branchName: 'M04 HTTP Main', city: 'Santiago', preferredLocale: 'es',
    });
    assert.equal(registration.status, 201);
    const cookie = registration.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const initial = await request('/owner/menu', undefined, cookie);
    assert.equal(initial.status, 200);
    const catalog = await initial.json() as { branch: { id: string }; categories: unknown[] };
    assert.equal(catalog.categories.length, 0);
    const created = await request('/owner/menu/categories', { branchId: catalog.branch.id, name: 'Entradas', sortOrder: 1 }, cookie);
    assert.equal(created.status, 201);
    const published = await request('/owner/menu/published', undefined, cookie);
    assert.equal(published.status, 200);
    assert.equal((await published.json() as { products: unknown[] }).products.length, 0);
    assert.equal((await request('/owner/menu')).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('M04 respects local weekdays, manual availability and partial updates', async () => {
  const a = await fixture('Week');
  const token = a.owner.sessionToken;
  const branchId = a.owner.profile.branches[0].id;
  const category = a.menu.createCategory(token, { branchId, name: 'Carta', visible: true });
  const input = { branchId, categoryId: category.id, name: 'Sopa', description: 'Tomate', price: 3000, station: 'kitchen', published: true };
  const product = a.menu.createProduct(token, input);
  const count = (date: string) => a.menu.publishedCatalog(token, branchId, new Date(date)).products.length;
  const sunday = '2026-01-05T01:00:00Z'; // Still Sunday in Santiago
  const monday = '2026-01-05T14:00:00Z';
  assert.equal(count(sunday), 1);
  assert.equal(count(monday), 1);
  a.menu.updateProduct(token, product.id, {availableDays:[1]});
  assert.equal(count(sunday), 0);
  assert.equal(count(monday), 1);
  a.menu.updateProduct(token, product.id, {availableDays:[7,1]});
  assert.equal(count(sunday), 1);
  a.menu.updateProduct(token, product.id, {available:false});
  assert.equal(count(monday), 0);
  assert.deepEqual(a.menu.updateProduct(token, product.id, {available:true}).availableDays,[1,7]);
  for (const availableDays of [[], [0], [8], [1,1], ['2'], [2.5], null]) {
    assert.throws(() => a.menu.updateProduct(token, product.id, {availableDays}), /weekdays/);
    assert.throws(() => a.menu.createProduct(token, {...input, availableDays}), /weekdays/);
  }
});
