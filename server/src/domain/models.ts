import type { AuthSession, RecoveryChallenge, RoleAssignment, StoredUser } from './auth-models.ts';

export interface Company {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface AdminAuditEvent {
  id: string;
  actorUserId: string;
  action: 'company.suspended' | 'company.activated';
  companyId: string;
  createdAt: string;
}

export interface Branch {
  id: string;
  companyId: string;
  name: string;
  slug: string;
  city: string;
}

export interface Probe {
  id: string;
  companyId: string;
  branchId: string;
  label: string;
  createdAt: string;
}

export interface SeedData {
  companies: Company[];
  branches: Branch[];
  probes: Probe[];
  users: StoredUser[];
  roleAssignments: RoleAssignment[];
  sessions: AuthSession[];
  recoveryChallenges: RecoveryChallenge[];
  auditEvents: AdminAuditEvent[];
}

export interface DemoState {
  company: Company;
  branches: Branch[];
  probes: Probe[];
}

export interface CreateProbeInput {
  label: string;
  companyId: string;
  branchId: string;
}
