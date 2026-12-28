import type { Branch, Company, CreateProbeInput, DemoState, Probe } from '../domain/models.ts';
import type { DemoRepository } from './demo.repository.ts';
import type { OperationalRepository } from './operational.repository.ts';

export class PostgresDemoRepository implements DemoRepository {
  private readonly repository: OperationalRepository;
  constructor(repository: OperationalRepository) { this.repository = repository; }
  getState(): DemoState { return this.repository.getState(); }
  getCompany(companyId: string): Company | undefined { return this.repository.getCompany(companyId); }
  getBranch(branchId: string): Branch | undefined { return this.repository.getBranch(branchId); }
  createProbe(input: CreateProbeInput): Probe { return this.repository.createProbe(input); }
}
