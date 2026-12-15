import type { Branch, Company, CreateProbeInput, DemoState, Probe } from '../domain/models.ts';
import { MemoryStore } from '../store/memory-store.ts';
import type { DemoRepository } from './demo.repository.ts';

export class InMemoryDemoRepository implements DemoRepository {
  private readonly store: MemoryStore;

  constructor(store: MemoryStore) {
    this.store = store;
  }

  getState(): DemoState {
    return this.store.getState();
  }

  getCompany(companyId: string): Company | undefined {
    return this.store.getCompany(companyId);
  }

  getBranch(branchId: string): Branch | undefined {
    return this.store.getBranch(branchId);
  }

  createProbe(input: CreateProbeInput): Probe {
    return this.store.createProbe(input);
  }
}
