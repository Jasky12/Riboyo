import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonBadge,
  IonButton,
  IonCard,
  IonCardContent,
  IonCardHeader,
  IonCardTitle,
  IonContent,
  IonHeader,
  IonItem,
  IonLabel,
  IonList,
  IonModal,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiClientService, AuthProfile, RoleCode, DemoStateResponse, HealthResponse } from '../http/api-client.service';
import { AuthModalComponent, AuthModalMode, AuthModalResult } from '../auth/auth-modal.component';
import { TechnicalProbeModalComponent } from './technical-probe-modal.component';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import { LocaleCode, TranslationKey } from '../i18n/i18n.types';

type ConnectionStatus = 'checking' | 'online' | 'offline';

@Component({
  selector: 'rb-technical-screen',
  standalone: true,
  imports: [
    FormsModule,
    IonBadge,
    IonButton,
    IonCard,
    IonCardContent,
    IonCardHeader,
    IonCardTitle,
    IonContent,
    IonHeader,
    IonItem,
    IonLabel,
    IonList,
    IonModal,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonText,
    IonTitle,
    IonToolbar,
    AuthModalComponent,
    TechnicalProbeModalComponent,
    TranslatePipe,
  ],
  templateUrl: './technical-screen.component.html',
  styleUrl: './technical-screen.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TechnicalScreenComponent {
  private readonly api = inject(ApiClientService);
  private readonly router = inject(Router);
  readonly i18n = inject(I18nService);
  readonly auth = inject(AuthService);

  readonly status = signal<ConnectionStatus>('checking');
  readonly health = signal<HealthResponse | null>(null);
  readonly state = signal<DemoStateResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly modalMode = signal<AuthModalMode | null>(null);
  readonly authNotice = signal<TranslationKey | null>(null);
  readonly probeModalOpen = signal(false);
  probeLabel = '';

  constructor() {
    this.refresh();
    this.auth.load().subscribe((profile) => {
      if (profile?.user.preferredLocale) this.i18n.setLocale(profile.user.preferredLocale);
    });
  }

  get locales(): readonly LocaleCode[] {
    return this.i18n.availableLocales();
  }

  refresh(): void {
    this.loading.set(true);
    this.status.set('checking');
    this.error.set(null);
    forkJoin({ health: this.api.health(), state: this.api.demoState() }).subscribe({
      next: ({ health, state }) => {
        this.health.set(health);
        this.state.set(state);
        this.status.set('online');
        this.loading.set(false);
      },
      error: (error: Error) => {
        this.status.set('offline');
        this.loading.set(false);
        this.error.set(error.message);
      },
    });
  }

  createProbe(): void {
    const label = this.probeLabel.trim();
    const branchId = this.state()?.branches[0]?.id;
    if (!label || !branchId) {
      this.error.set(this.i18n.translate('technical.validationRequired'));
      return;
    }

    this.loading.set(true);
    this.api.createProbe({ label, branchId }).subscribe({
      next: (probe) => {
        const current = this.state();
        if (current) {
          this.state.set({ ...current, probes: [...current.probes, probe] });
        }
        this.probeLabel = '';
        this.notice.set(this.i18n.translate('technical.probeCreated'));
        this.loading.set(false);
        this.error.set(null);
        this.probeModalOpen.set(false);
      },
      error: (error: Error) => {
        this.loading.set(false);
        this.error.set(error.message);
      },
    });
  }

  openAuth(mode: AuthModalMode): void {
    this.authNotice.set(null);
    this.modalMode.set(mode);
  }

  openProbeModal(): void { this.probeModalOpen.set(true); }
  closeProbeModal(): void { this.probeModalOpen.set(false); }

  closeAuth(): void {
    this.modalMode.set(null);
  }

  handleAuthCompleted(result: AuthModalResult): void {
    if (result.profile?.user.preferredLocale) this.i18n.setLocale(result.profile.user.preferredLocale);
    if (result.close !== false) this.modalMode.set(null);
  }

  logout(): void {
    this.auth.logout().subscribe({
      next: () => this.authNotice.set('auth.sessionRevoked'),
      error: () => this.authNotice.set('technical.error'),
    });
  }

  openProtected(): void {
    void this.router.navigate(['/private']);
  }

  roleLabel(role: RoleCode): TranslationKey {
    switch (role) {
      case 'super_admin': return 'auth.roleSuperAdmin';
      case 'owner': return 'auth.roleOwner';
      case 'branch_admin': return 'auth.roleBranchAdmin';
      case 'waiter': return 'auth.roleWaiter';
      case 'kitchen': return 'auth.roleKitchen';
      case 'bar': return 'auth.roleBar';
    }
  }

  activeBranchName(profile: AuthProfile): string {
    return profile.branches.find((branch) => branch.id === profile.activeBranchId)?.name ?? this.i18n.translate('auth.noBranches');
  }

  statusLabel(): TranslationKey {
    if (this.status() === 'online') return 'technical.serverOnline';
    if (this.status() === 'offline') return 'technical.serverOffline';
    return 'technical.serverChecking';
  }

  formatDate(value: string): string {
    return this.i18n.formatDate(value);
  }
}
