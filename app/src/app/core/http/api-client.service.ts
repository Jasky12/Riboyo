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
  createdAt: string;
}

export interface AuthProfile {
  user: AuthUser;
  roles: AuthRoleAssignment[];
  permissions: string[];
  branches: DemoBranch[];
  activeBranchId: string | null;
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

  private handleError(error: HttpErrorResponse): Observable<never> {
    const payload = error.error?.error;
    const message = typeof payload?.message === 'string' ? payload.message : 'HTTP request failed';
    const code = typeof payload?.code === 'string' ? payload.code : undefined;
    return throwError(() => new ApiError(message, code, error.status));
  }
}
