import type { AuthSession, RecoveryChallenge, RoleAssignment, StoredUser } from './auth-models.ts';

export interface Company {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'suspended';
  createdAt: string;
  category: string | null;
  rut: string | null;
  phone: string | null;
  contactEmail: string | null;
  address: string | null;
  city: string | null;
}

export interface AdminAuditEvent {
  id: string;
  actorUserId: string;
  action: 'company.suspended' | 'company.activated' | 'company.profile_updated' | 'branch.created' | 'branch.updated' | 'branch.status_updated' | 'branch.payment_methods_updated' | 'branch.stations_updated' | 'staff.invited' | 'staff.access_updated' | 'staff.deactivated' | 'staff.reactivated';
  companyId: string;
  createdAt: string;
}

export interface Branch {
  id: string;
  companyId: string;
  name: string;
  slug: string;
  city: string;
  address: string;
  capacity: number | null;
  status: BranchStatus;
  currency: CurrencyCode;
  timeZone: string;
  paymentMethods: PaymentMethodCode[];
  stations: PreparationStation[];
}

export type BranchStatus = 'active' | 'maintenance' | 'inactive';
export type CurrencyCode = 'CLP' | 'USD' | 'EUR' | 'BRL' | 'HTG';
export type PaymentMethodCode = 'cash' | 'debit_card' | 'credit_card' | 'transfer' | 'other';
export interface PreparationStation { id: string; name: string; kind: 'kitchen' | 'bar'; active: boolean; }
export interface StaffInvitation {
  id: string;
  companyId: string;
  email: string;
  tokenHash: string;
  assignments: Array<{ branchId: string; role: 'branch_admin' | 'waiter' | 'kitchen' | 'bar' }>;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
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
  invitations: StaffInvitation[];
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
