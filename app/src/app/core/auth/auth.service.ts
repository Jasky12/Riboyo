import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';
import {
  ApiClientService,
  AuthEnvelope,
  AuthProfile,
  LoginRequest,
  LocaleCode,
  OwnerRegistrationRequest,
  PasswordChangeRequest,
  ProfileUpdateRequest,
} from '../http/api-client.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiClientService);
  private ready = false;
  private inFlight?: Observable<AuthProfile | null>;

  readonly profile = signal<AuthProfile | null>(null);
  readonly loading = signal(false);
  readonly isAuthenticated = computed(() => this.profile() !== null);

 workspace(profile: AuthProfile): string {
  const hasRole = (name: string) =>
    profile.roles.some(role => role.role === name);

  if (hasRole('super_admin')) return '/admin';
  if (hasRole('owner')) return '/owner';
  if (hasRole('branch_admin')) return '/owner';
  if (hasRole('waiter')) return '/waiter';
  if (hasRole('kitchen')) return '/kitchen';
  if (hasRole('bar')) return '/bar';

  return '/private';
}

  operatingBranches(area: 'waiter'|'kitchen'|'bar') {
    const p=this.profile();
    return p?.branches.filter(b=>p.operations?.[b.id]?.includes(area)) ?? [];
  }

  operationBranch(area: 'waiter'|'kitchen'|'bar') {
    const allowed=this.operatingBranches(area);
    return allowed.find(b=>b.id===this.profile()?.activeBranchId) ?? (allowed.length===1?allowed[0]:undefined);
  }

  load(refresh=false): Observable<AuthProfile | null> {
    if (this.ready && !refresh) return of(this.profile());
    if (this.inFlight) return this.inFlight;
    this.loading.set(true);
    this.inFlight = this.api.authMe().pipe(
      map((envelope) => this.applyEnvelope(envelope)),
      catchError(() => of(this.applyEnvelope({ authenticated: false, profile: null }))),
      finalize(() => {
        this.ready = true;
        this.loading.set(false);
        this.inFlight = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.inFlight;
  }

  login(request: LoginRequest): Observable<AuthProfile> {
    return this.api.login(request).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  registerOwner(request: OwnerRegistrationRequest): Observable<AuthProfile> {
    return this.api.registerOwner(request).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  requestRecovery(email: string) {
    return this.api.requestRecovery(email);
  }

  confirmRecovery(newPassword: string) {
    return this.api.confirmRecovery(newPassword);
  }

  updateProfile(request: ProfileUpdateRequest): Observable<AuthProfile> {
    return this.api.updateProfile(request).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  changePassword(request: PasswordChangeRequest): Observable<AuthProfile> {
    return this.api.changePassword(request).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  switchBranch(branchId: string): Observable<AuthProfile> {
    return this.api.switchBranch(branchId).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  acceptStaffInvitation(input: { token: string; displayName: string; password: string; preferredLocale: LocaleCode }): Observable<AuthProfile> {
    return this.api.acceptStaffInvitation(input).pipe(map((envelope) => this.requireProfile(this.applyEnvelope(envelope))));
  }

  logout(): Observable<void> {
    return this.api.logout().pipe(
      tap(() => {
        this.profile.set(null);
        this.ready = true;
      }),
      map(() => undefined),
    );
  }

  clear(): void {
    this.profile.set(null);
    this.ready = true;
  }

  private applyEnvelope(envelope: AuthEnvelope): AuthProfile | null {
    const profile = envelope.authenticated ? envelope.profile : null;
    this.profile.set(profile);
    return profile;
  }

  private requireProfile(profile: AuthProfile | null): AuthProfile {
    if (!profile) throw new Error('Authentication response did not include a profile');
    this.ready = true;
    return profile;
  }
}
