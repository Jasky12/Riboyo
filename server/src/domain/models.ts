import type { AuthSession, LocaleCode, PortalAction, RecoveryChallenge, RoleAssignment, StoredUser } from './auth-models.ts';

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
  action: 'company.suspended' | 'company.activated' | 'company.profile_updated' | 'branch.created' | 'branch.updated' | 'branch.status_updated' | 'branch.payment_methods_updated' | 'branch.stations_updated' | 'staff.invited' | 'staff.access_updated' | 'staff.deactivated' | 'staff.reactivated' | 'menu.created' | 'menu.updated' | 'menu.deleted' | 'menu.published' | 'category.created' | 'category.updated' | 'category.deleted' | 'product.created' | 'product.updated' | 'product.deleted' | 'product.availability_updated' | 'product.publication_updated' | 'security.account_registered' | 'security.login_succeeded' | 'security.logout' | 'security.password_changed' | 'security.recovery_completed';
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
  assignments: Array<{ branchId: string; role: 'branch_admin' | 'waiter' | 'kitchen' | 'bar'; actions?: PortalAction[] }>;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

export interface Menu {
  id: string;
  companyId: string;
  branchId: string;
  name: string;
  description: string | null;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuCategory {
  id: string;
  companyId: string;
  branchId: string;
  name: string;
  slug: string;
  icon: string | null;
  sortOrder: number;
  visible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductTranslation {
  name: string;
  description: string;
}

export interface ProductModifierOption {
  id: string;
  name: string;
  price: number;
}

export interface ProductModifierGroup {
  id: string;
  name: string;
  min: number;
  max: number;
  options: ProductModifierOption[];
}

export interface MenuProduct {
  id: string;
  companyId: string;
  branchId: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  imageUrl: string | null;
  translations: Partial<Record<LocaleCode, ProductTranslation>>;
  allergens: string[];
  available: boolean;
  availableDays?: number[]; // ISO weekdays, Monday = 1. Missing means every day.
  station: 'kitchen' | 'bar';
  modifiers: ProductModifierGroup[];
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuCatalog {
  branch: Branch;
  menus: Menu[];
  categories: MenuCategory[];
  products: MenuProduct[];
}

export type TableStatus = 'free' | 'occupied_unassigned' | 'occupied_assigned';
export interface DiningSector { id: string; companyId: string; branchId: string; name: string; createdAt: string; }
export interface DiningTable { id: string; companyId: string; branchId: string; sectorId: string; name: string; capacity: number; status: TableStatus; qrToken: string; qrRevokedAt: string | null; activeVisitId: string | null; assignedUserId: string | null; }
export interface DiningVisit { id: string; companyId: string; branchId: string; tableId: string; token: string; startedAt: string; expiresAt: string; endedAt: string | null; }
export type OrderStatus = 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'REJECTED' | 'PREPARING' | 'READY' | 'DELIVERED' | 'SERVED';
export type PreparationStatus = 'PENDING' | 'PREPARING' | 'READY' | 'SERVED';
export interface DiningOrder { dinerId?:string; dinerName?:string; id:string; companyId:string; branchId:string; tableId:string; visitId:string; status:OrderStatus; source:'guest'|'waiter'; createdAt:string; updatedAt:string; waiterId:string|null; note:string; total:number; lines:Array<{productId:string;name:string;imageUrl:string|null;quantity:number;unitPrice:number;extras:Array<{id:string;name:string;price:number}>;subtotal:number;station:'kitchen'|'bar'; prepStatus?:PreparationStatus}>; }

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
  menus: Menu[];
  categories: MenuCategory[];
  products: MenuProduct[];
  sectors: DiningSector[];
  tables: DiningTable[];
  visits: DiningVisit[];
  orders?: DiningOrder[];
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
