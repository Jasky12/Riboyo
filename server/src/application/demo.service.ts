import { AppError } from '../domain/errors.ts';
import { assertRecord, requiredText } from '../domain/validation.ts';
import type { CreateProbeInput, DemoState, Probe } from '../domain/models.ts';
import type { DemoRepository } from '../repositories/demo.repository.ts';

export class DemoService {
  private readonly repository: DemoRepository;

  constructor(repository: DemoRepository) {
    this.repository = repository;
  }

  getState(): DemoState {
    return this.repository.getState();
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
