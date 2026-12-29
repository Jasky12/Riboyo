import { AppError } from '../domain/errors.ts';
import { assertRecord, requiredText } from '../domain/validation.ts';
import type { CreateProbeInput, DemoState, Probe } from '../domain/models.ts';
import type { DemoRepository } from '../repositories/demo.repository.ts';

export class DemoService {
  private readonly repository: DemoRepository;

  constructor(repository: DemoRepository) {
    this.repository = repository;
  }

  getState(companyId?: string): DemoState {
    const state = this.repository.getState();
    if (companyId === undefined) return state;
    const company = this.repository.getCompany(companyId);
    if (!company) throw new AppError('RESOURCE_NOT_FOUND', 404, 'Company unavailable');
    return { company, branches: state.branches.filter(b => b.companyId === companyId),
      probes: state.probes.filter(p => p.companyId === companyId) };
  }

  createProbe(input: unknown): Probe {
    assertRecord(input);
    const branchId = requiredText(input['branchId'], 'branchId', 80);
    const label = requiredText(input['label'], 'label', 120);
    const branch = this.repository.getBranch(branchId);
    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', 404, 'The requested branch does not exist', { branchId });
    }
    const company = this.repository.getCompany(branch.companyId);
    if (!company) {
      throw new AppError('COMPANY_NOT_FOUND', 500, 'The branch has no valid company relation', { branchId });
    }
    const data: CreateProbeInput = { label, branchId, companyId: company.id };
    return this.repository.createProbe(data);
  }
}
