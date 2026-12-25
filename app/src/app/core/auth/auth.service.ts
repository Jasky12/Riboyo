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
    return profile.roles.some(role => role.role === 'super_admin') ? '/admin' : profile.roles.some(role => role.role === 'owner' || role.role === 'branch_admin') ? '/owner' : profile.roles.some(role=>role.role==='waiter')?'/waiter':'/private';
  }

  load(): Observable<AuthProfile | null> {
    if (this.ready) return of(this.profile());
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
