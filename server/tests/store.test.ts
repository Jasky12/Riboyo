import assert from 'node:assert/strict';
import test from 'node:test';
import { DemoService } from '../src/application/demo.service.ts';
import { InMemoryDemoRepository } from '../src/repositories/in-memory-demo.repository.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

test('each MemoryStore instance starts from isolated fixtures', () => {
  const first = new MemoryStore();
  const second = new MemoryStore();
  const firstService = new DemoService(new InMemoryDemoRepository(first));
  const secondService = new DemoService(new InMemoryDemoRepository(second));

  firstService.createProbe({ label: 'client A', branchId: 'branch_001' });

  assert.equal(firstService.getState().probes.length, 1);
  assert.equal(secondService.getState().probes.length, 0);
});

test('repository validates branch relations before writing', () => {
  const service = new DemoService(new InMemoryDemoRepository(new MemoryStore()));
  assert.throws(
    () => service.createProbe({ label: 'invalid', branchId: 'branch_missing' }),
    (error: unknown) => error instanceof Error && error.message.includes('branch does not exist'),
  );
});
