import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';

export interface HealthResponse {
  status: 'ok';
  service: string;
  version: string;
  timestamp: string;
}

export interface DemoCompany {
  id: string;
  name: string;
  slug: string;
}

export interface DemoBranch {
  id: string;
  companyId: string;
  name: string;
  slug: string;
  city: string;
}

export interface DemoProbe {
  id: string;
  companyId: string;
  branchId: string;
  label: string;
  createdAt: string;
}

export interface DemoStateResponse {
  company: DemoCompany;
  branches: DemoBranch[];
  probes: DemoProbe[];
}

export interface AdminCompanyOwnerSummary { displayName: string; createdAt: string; }
export interface AdminCompanySummary extends DemoCompany { status: 'active' | 'suspended'; createdAt: string; ownerCount: number; owners: AdminCompanyOwnerSummary[]; branchCount: number; userCount: number; }
export interface AdminOverview { companies: number; activeCompanies: number; suspendedCompanies: number; users: number; branches: number; recentAudit: Array<{ id: string; actorUserId: string; action: string; companyId: string; createdAt: string }>; }

export type OwnerBranchStatus = 'active' | 'maintenance' | 'inactive';
export type OwnerStaffRole = 'branch_admin' | 'waiter' | 'kitchen' | 'bar';
export type PortalAction = 'read' | 'create' | 'update' | 'delete';
export interface OwnerCompany extends DemoCompany { status: 'active' | 'suspended'; createdAt: string; category: string | null; rut: string | null; phone: string | null; contactEmail: string | null; address: string | null; city: string | null; }
export interface OwnerBranch extends DemoBranch { address: string; capacity: number | null; status: OwnerBranchStatus; currency: string; timeZone: string; paymentMethods: string[]; stations: Array<{ id?: string; name: string; kind: 'kitchen' | 'bar'; active: boolean }>; }
export interface OwnerAssignment { id?: string; branchId: string; role: OwnerStaffRole; actions: PortalAction[]; }
export interface OwnerDashboard { company: OwnerCompany; branches: OwnerBranch[]; staff: Array<{ user: AuthUser; assignments: OwnerAssignment[] }>; invitations: Array<{ id: string; email: string; assignments: Array<Omit<OwnerAssignment, 'id'>>; createdAt: string; expiresAt: string }>; selectedBranchId: string | null; summary: { activeBranches: number; activeStaff: number; pendingInvitations: number; totalBranches: number }; recentActivity: Array<{ id: string; actorUserId: string; action: string; createdAt: string; companyId: string }>; }
export type TableStatus = 'free'|'occupied_unassigned'|'occupied_assigned';
export interface DiningSector { id:string; companyId:string; branchId:string; name:string; createdAt:string; }
export interface DiningTable { id:string; companyId:string; branchId:string; sectorId:string; name:string; capacity:number; status:TableStatus; qrToken:string; qrRevokedAt:string|null; activeVisitId:string|null; assignedUserId:string|null; }
export interface TableDashboard { company:string;staff:{id:string;displayName:string}[]; branch:OwnerBranch; sectors:DiningSector[]; tables:DiningTable[]; visits:Array<{id:string;tableId:string;startedAt:string;expiresAt:string;endedAt:string|null}>; summary:{total:number;free:number;unassigned:number;assigned:number}; }

export interface OwnerMenu { id: string; companyId: string; branchId: string; name: string; description: string | null; published: boolean; createdAt: string; updatedAt: string; }
export interface OwnerCategory { id: string; companyId: string; branchId: string; name: string; slug: string; icon: string | null; sortOrder: number; visible: boolean; createdAt: string; updatedAt: string; }
export interface OwnerModifierOption { id: string; name: string; price: number; }
export interface OwnerModifierGroup { id: string; name: string; min: number; max: number; options: OwnerModifierOption[]; }
export interface OwnerProductTranslation { name: string; description: string; }
export interface OwnerProduct { id: string; companyId: string; branchId: string; categoryId: string; name: string; description: string; price: number; currency: string; imageUrl: string | null; translations: Partial<Record<LocaleCode, OwnerProductTranslation>>; allergens: string[]; available: boolean; availableDays?: number[]; station: 'kitchen' | 'bar'; modifiers: OwnerModifierGroup[]; published: boolean; createdAt: string; updatedAt: string; }
export interface OwnerMenuCatalog { branch: OwnerBranch; menus: OwnerMenu[]; categories: OwnerCategory[]; products: OwnerProduct[]; }

export interface CreateProbeRequest {
  label: string;
  branchId: string;
}

export type LocaleCode = 'es' | 'en' | 'fr' | 'ht' | 'pt' | 'it';
export type RoleCode = 'super_admin' | 'owner' | 'branch_admin' | 'waiter' | 'kitchen' | 'bar';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  companyId: string | null;
  status: 'active' | 'disabled';
  preferredLocale: LocaleCode;
  emailVerified: boolean;
  createdAt: string;
}

export interface AuthRoleAssignment {
  id: string;
  userId: string;
  companyId: string | null;
  branchId: string | null;
  role: RoleCode;
  actions?: PortalAction[];
  createdAt: string;
}

export interface AuthProfile {
  user: AuthUser;
  roles: AuthRoleAssignment[];
  permissions: string[];
  branches: DemoBranch[];
  activeBranchId: string | null;
  branchPermissions: Record<string, PortalAction[]>;
  operations?: Record<string, ('waiter' | 'kitchen' | 'bar')[]>;
}

export interface AuthEnvelope {
  authenticated: boolean;
  profile: AuthProfile | null;
}

export interface OwnerRegistrationRequest {
  displayName: string;
  email: string;
  password: string;
  companyName: string;
  branchName: string;
  city: string;
  preferredLocale?: LocaleCode;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ProfileUpdateRequest {
  displayName: string;
  preferredLocale: LocaleCode;
}

export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = '/api';

  health(): Observable<HealthResponse> {
    return this.http.get<HealthResponse>(`${this.baseUrl}/health`).pipe(catchError(this.handleError));
  }

  authMe(): Observable<AuthEnvelope> {
    return this.http.get<AuthEnvelope>(`${this.baseUrl}/auth/me`, { withCredentials: true }).pipe(catchError(this.handleError));
  }

  registerOwner(request: OwnerRegistrationRequest): Observable<AuthEnvelope> {
    return this.http
      .post<AuthEnvelope>(`${this.baseUrl}/auth/register`, request, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  login(request: LoginRequest): Observable<AuthEnvelope> {
    return this.http
      .post<AuthEnvelope>(`${this.baseUrl}/auth/login`, request, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  logout(): Observable<{ authenticated: false }> {
    return this.http
      .post<{ authenticated: false }>(`${this.baseUrl}/auth/logout`, {}, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  requestRecovery(email: string): Observable<{ accepted: true }> {
    return this.http
      .post<{ accepted: true }>(`${this.baseUrl}/auth/recovery/request`, { email }, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  confirmRecovery(newPassword: string): Observable<{ accepted: true }> {
    return this.http
      .post<{ accepted: true }>(`${this.baseUrl}/auth/recovery/confirm`, { newPassword }, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  updateProfile(request: ProfileUpdateRequest): Observable<AuthEnvelope> {
    return this.http
      .patch<AuthEnvelope>(`${this.baseUrl}/auth/profile`, request, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  changePassword(request: PasswordChangeRequest): Observable<AuthEnvelope> {
    return this.http
      .post<AuthEnvelope>(`${this.baseUrl}/auth/change-password`, request, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  switchBranch(branchId: string): Observable<AuthEnvelope> {
    return this.http
      .patch<AuthEnvelope>(`${this.baseUrl}/auth/session/branch`, { branchId }, { withCredentials: true })
      .pipe(catchError(this.handleError));
  }

  demoState(): Observable<DemoStateResponse> {
    return this.http.get<DemoStateResponse>(`${this.baseUrl}/demo/state`, { headers: { 'X-Riboyo-Technical': '1' } }).pipe(catchError(this.handleError));
  }

  createProbe(request: CreateProbeRequest): Observable<DemoProbe> {
    return this.http
      .post<DemoProbe>(`${this.baseUrl}/demo/probes`, request, { headers: { 'X-Riboyo-Technical': '1' } })
      .pipe(catchError(this.handleError));
  }

  adminOverview(): Observable<AdminOverview> { return this.http.get<AdminOverview>(`${this.baseUrl}/admin/overview`, { withCredentials: true }).pipe(catchError(this.handleError)); }
  adminCompanies(query = ''): Observable<{ companies: AdminCompanySummary[] }> { return this.http.get<{ companies: AdminCompanySummary[] }>(`${this.baseUrl}/admin/companies`, { params: query ? { q: query } : {}, withCredentials: true }).pipe(catchError(this.handleError)); }
  setCompanyStatus(companyId: string, status: 'active' | 'suspended'): Observable<{ company: AdminCompanySummary }> { return this.http.patch<{ company: AdminCompanySummary }>(`${this.baseUrl}/admin/companies/${companyId}/status`, { status }, { withCredentials: true }).pipe(catchError(this.handleError)); }

  ownerDashboard(branchId?: string): Observable<OwnerDashboard> { return this.http.get<OwnerDashboard>(`${this.baseUrl}/owner/dashboard`, { params: branchId ? { branchId } : {}, withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerCompany(patch: Partial<Pick<OwnerCompany, 'name' | 'category' | 'rut' | 'phone' | 'contactEmail' | 'address' | 'city'>>): Observable<{ company: OwnerCompany }> { return this.http.patch<{ company: OwnerCompany }>(`${this.baseUrl}/owner/company`, patch, { withCredentials: true }).pipe(catchError(this.handleError)); }
  createOwnerBranch(branch: Partial<OwnerBranch> & Pick<OwnerBranch, 'name' | 'city'>): Observable<{ branch: OwnerBranch }> { return this.http.post<{ branch: OwnerBranch }>(`${this.baseUrl}/owner/branches`, branch, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerBranch(id: string, patch: Partial<OwnerBranch>): Observable<{ branch: OwnerBranch }> { return this.http.patch<{ branch: OwnerBranch }>(`${this.baseUrl}/owner/branches/${id}`, patch, { withCredentials: true }).pipe(catchError(this.handleError)); }
  createOwnerInvitation(input: { email: string; assignments: Array<Omit<OwnerAssignment, 'id'>> }): Observable<{ invitation: OwnerDashboard['invitations'][number] & { token?: string } }> { return this.http.post<{ invitation: OwnerDashboard['invitations'][number] & { token?: string } }>(`${this.baseUrl}/owner/invitations`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  revokeOwnerInvitation(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/owner/invitations/${id}`, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerStaffAssignments(id: string, assignments: Array<Omit<OwnerAssignment, 'id'>>): Observable<unknown> { return this.http.patch(`${this.baseUrl}/owner/staff/${id}/assignments`, { assignments }, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerStaffStatus(id: string, status: 'active' | 'disabled'): Observable<unknown> { return this.http.patch(`${this.baseUrl}/owner/staff/${id}/status`, { status }, { withCredentials: true }).pipe(catchError(this.handleError)); }
  acceptStaffInvitation(input: { token: string; displayName: string; password: string; preferredLocale: LocaleCode }): Observable<AuthEnvelope> { return this.http.post<AuthEnvelope>(`${this.baseUrl}/owner/invitations/accept`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }

  ownerMenu(branchId?: string): Observable<OwnerMenuCatalog> { return this.http.get<OwnerMenuCatalog>(`${this.baseUrl}/owner/menu`, { params: branchId ? { branchId } : {}, withCredentials: true }).pipe(catchError(this.handleError)); }
  createOwnerMenu(input: { branchId?: string; name: string; description?: string; published?: boolean }): Observable<{ menu: OwnerMenu }> { return this.http.post<{ menu: OwnerMenu }>(`${this.baseUrl}/owner/menu/menus`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerMenu(id: string, input: Partial<Pick<OwnerMenu, 'name' | 'description' | 'published'>>): Observable<{ menu: OwnerMenu }> { return this.http.patch<{ menu: OwnerMenu }>(`${this.baseUrl}/owner/menu/menus/${id}`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  deleteOwnerMenu(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/owner/menu/menus/${id}`, { withCredentials: true }).pipe(catchError(this.handleError)); }
  createOwnerCategory(input: { branchId?: string; name: string; icon?: string; sortOrder?: number; visible?: boolean }): Observable<{ category: OwnerCategory }> { return this.http.post<{ category: OwnerCategory }>(`${this.baseUrl}/owner/menu/categories`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerCategory(id: string, input: Partial<Pick<OwnerCategory, 'name' | 'icon' | 'sortOrder' | 'visible'>>): Observable<{ category: OwnerCategory }> { return this.http.patch<{ category: OwnerCategory }>(`${this.baseUrl}/owner/menu/categories/${id}`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  deleteOwnerCategory(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/owner/menu/categories/${id}`, { withCredentials: true }).pipe(catchError(this.handleError)); }
  createOwnerProduct(input: Partial<OwnerProduct> & Pick<OwnerProduct, 'categoryId' | 'name' | 'description' | 'price'>): Observable<{ product: OwnerProduct }> { return this.http.post<{ product: OwnerProduct }>(`${this.baseUrl}/owner/menu/products`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  updateOwnerProduct(id: string, input: Partial<OwnerProduct>): Observable<{ product: OwnerProduct }> { return this.http.patch<{ product: OwnerProduct }>(`${this.baseUrl}/owner/menu/products/${id}`, input, { withCredentials: true }).pipe(catchError(this.handleError)); }
  deleteOwnerProduct(id: string): Observable<void> { return this.http.delete<void>(`${this.baseUrl}/owner/menu/products/${id}`, { withCredentials: true }).pipe(catchError(this.handleError)); }
  ownerTables(branchId?:string):Observable<TableDashboard>{return this.http.get<TableDashboard>(`${this.baseUrl}/owner/tables`,{params:branchId?{branchId}:{},withCredentials:true}).pipe(catchError(this.handleError));}
  createSector(input:{branchId?:string;name:string}):Observable<{sector:DiningSector}>{return this.http.post<{sector:DiningSector}>(`${this.baseUrl}/owner/tables/sectors`,input,{withCredentials:true}).pipe(catchError(this.handleError));}
  createTable(input:{branchId?:string;sectorId:string;name:string;capacity:number}):Observable<{table:DiningTable}>{return this.http.post<{table:DiningTable}>(`${this.baseUrl}/owner/tables`,input,{withCredentials:true}).pipe(catchError(this.handleError));}
  updateTable(id:string,input:Partial<Pick<DiningTable,'name'|'sectorId'|'capacity'|'assignedUserId'>>):Observable<{table:DiningTable}>{return this.http.patch<{table:DiningTable}>(`${this.baseUrl}/owner/tables/${id}`,input,{withCredentials:true}).pipe(catchError(this.handleError));}
  revokeTableQr(id:string):Observable<{table:DiningTable}>{return this.http.post<{table:DiningTable}>(`${this.baseUrl}/owner/tables/${id}/qr/revoke`,{}, {withCredentials:true}).pipe(catchError(this.handleError));}
  startTableVisit(id:string):Observable<unknown>{return this.http.post(`${this.baseUrl}/owner/tables/${id}/visits`,{}, {withCredentials:true}).pipe(catchError(this.handleError));}
  endTableVisit(id:string):Observable<void>{return this.http.delete<void>(`${this.baseUrl}/owner/tables/${id}/visits`,{withCredentials:true}).pipe(catchError(this.handleError));}

  private handleError(error: HttpErrorResponse): Observable<never> {
    const payload = error.error?.error;
    const message = typeof payload?.message === 'string' ? payload.message : 'HTTP request failed';
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    return throwError(() => new ApiError(message, code, error.status));
  }
}
