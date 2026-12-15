import type { Branch, Company, CreateProbeInput, DemoState, Probe } from '../domain/models.ts';

export interface DemoRepository {
  getState(): DemoState;
  getCompany(companyId: string): Company | undefined;
  getBranch(branchId: string): Branch | undefined;
  createProbe(input: CreateProbeInput): Probe;
}
