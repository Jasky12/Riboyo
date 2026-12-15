import { seedData } from '../fixtures/seed.js';
import type { Branch, Company, CreateProbeInput, DemoState, Probe, SeedData } from '../domain/models.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryStore {
  private readonly data: SeedData;
  private nextProbeNumber = 1;

  constructor(initialData: SeedData = seedData as SeedData) {
    this.data = clone(initialData);
  }

  getCompany(companyId: string): Company | undefined {
    const company = this.data.companies.find((item) => item.id === companyId);
    return company ? clone(company) : undefined;
  }

  getBranch(branchId: string): Branch | undefined {
    const branch = this.data.branches.find((item) => item.id === branchId);
    return branch ? clone(branch) : undefined;
  }

  getState(): DemoState {
    const company = this.data.companies[0];
    if (!company) {
      throw new Error('Seed data must contain a company');
    }
    return {
      company: clone(company),
      branches: clone(this.data.branches),
      probes: clone(this.data.probes),
    };
  }

  createProbe(input: CreateProbeInput): Probe {
    const probe: Probe = {
      id: `probe_${String(this.nextProbeNumber++).padStart(3, '0')}`,
      companyId: input.companyId,
      branchId: input.branchId,
      label: input.label,
      createdAt: new Date().toISOString(),
    };
    this.data.probes.push(probe);
    return clone(probe);
  }
}
