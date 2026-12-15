import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonBadge,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonInput,
  IonItem,
  IonLabel,
  IonList,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { ApiError, AuthProfile, LocaleCode, RoleCode } from '../http/api-client.service';
import { AuthService } from './auth.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import type { TranslationKey } from '../i18n/i18n.types';

export type AuthModalMode = 'login' | 'register' | 'recovery-request' | 'recovery-confirm' | 'profile' | 'change-password' | 'branch' | 'roles';

export interface AuthModalResult {
  profile?: AuthProfile | null;
  close?: boolean;
}

interface RoleRow {
  code: RoleCode;
  label: TranslationKey;
}

@Component({
  selector: 'rb-auth-modal',
  standalone: true,
  imports: [FormsModule, IonBadge, IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList, IonSelect, IonSelectOption, IonSpinner, IonText, IonTitle, IonToolbar, TranslatePipe],
  templateUrl: './auth-modal.component.html',
  styleUrl: './auth-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthModalComponent {
  private readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);

  @Input({ required: true }) mode: AuthModalMode = 'login';
  @Input() profile: AuthProfile | null = null;
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly completed = new EventEmitter<AuthModalResult>();

  readonly busy = signal(false);
  readonly errorKey = signal<TranslationKey | null>(null);
  readonly noticeKey = signal<TranslationKey | null>(null);
  readonly roles: readonly RoleRow[] = [
    { code: 'super_admin', label: 'auth.roleSuperAdmin' },
    { code: 'owner', label: 'auth.roleOwner' },
    { code: 'branch_admin', label: 'auth.roleBranchAdmin' },
    { code: 'waiter', label: 'auth.roleWaiter' },
    { code: 'kitchen', label: 'auth.roleKitchen' },
    { code: 'bar', label: 'auth.roleBar' },
  ];
  readonly form = {
    displayName: '',
    email: '',
    password: '',
    companyName: '',
    branchName: '',
    city: '',
    currentPassword: '',
    newPassword: '',
    preferredLocale: 'es' as LocaleCode,
    branchId: '',
  };

  ngOnChanges(): void {
    this.errorKey.set(null);
    this.noticeKey.set(null);
    if (this.mode === 'profile' && this.profile) {
      this.form.displayName = this.profile.user.displayName;
      this.form.preferredLocale = this.profile.user.preferredLocale;
    }
    if (this.mode === 'branch' && this.profile) this.form.branchId = this.profile.activeBranchId ?? this.profile.branches[0]?.id ?? '';
  }

  titleKey(): TranslationKey {
    switch (this.mode) {
      case 'register': return 'auth.registerTitle';
      case 'recovery-request': return 'auth.recoveryTitle';
      case 'recovery-confirm': return 'auth.recoveryConfirmTitle';
      case 'profile': return 'auth.profileTitle';
      case 'change-password': return 'auth.changePasswordTitle';
      case 'branch': return 'auth.branchTitle';
      case 'roles': return 'auth.rolesTitle';
      default: return 'auth.loginTitle';
    }
  }

  submit(): void {
    this.errorKey.set(null);
    this.noticeKey.set(null);
    if (!this.validForMode()) return;
    this.busy.set(true);
    if (this.mode === 'login') {
      this.auth.login({ email: this.form.email, password: this.form.password }).subscribe(this.success);
    } else if (this.mode === 'register') {
      this.auth.registerOwner({
        displayName: this.form.displayName,
        email: this.form.email,
        password: this.form.password,
        companyName: this.form.companyName,
        branchName: this.form.branchName,
        city: this.form.city,
        preferredLocale: this.form.preferredLocale,
      }).subscribe(this.success);
    } else if (this.mode === 'recovery-request') {
      this.auth.requestRecovery(this.form.email).subscribe({
        next: () => {
          this.busy.set(false);
          this.noticeKey.set('auth.recoveryAccepted');
          this.mode = 'recovery-confirm';
        },
        error: this.failure,
      });
    } else if (this.mode === 'recovery-confirm') {
      this.auth.confirmRecovery(this.form.newPassword).subscribe({
        next: () => {
          this.busy.set(false);
          this.noticeKey.set('auth.recoveryCompleted');
          this.mode = 'login';
          this.form.password = '';
          this.form.newPassword = '';
        },
        error: this.failure,
      });
    } else if (this.mode === 'profile') {
      this.auth.updateProfile({ displayName: this.form.displayName, preferredLocale: this.form.preferredLocale }).subscribe(this.success);
    } else if (this.mode === 'change-password') {
      this.auth.changePassword({ currentPassword: this.form.currentPassword, newPassword: this.form.newPassword }).subscribe(this.success);
    } else if (this.mode === 'branch') {
      this.auth.switchBranch(this.form.branchId).subscribe(this.success);
    } else {
      this.busy.set(false);
    }
  }

  chooseMode(mode: AuthModalMode): void {
    this.errorKey.set(null);
    this.noticeKey.set(null);
    this.mode = mode;
  }

  roleLabel(role: RoleCode): TranslationKey {
    return this.roles.find((item) => item.code === role)?.label ?? 'auth.roleManagement';
  }

  private readonly success = {
    next: (profile: AuthProfile) => {
      this.busy.set(false);
      this.completed.emit({ profile, close: true });
    },
    error: (error: unknown) => this.failure(error),
  };

  private readonly failure = (error: unknown): void => {
    this.busy.set(false);
    this.errorKey.set(this.errorTranslation(error));
  };

  private validForMode(): boolean {
    const required = this.mode === 'login' || this.mode === 'recovery-request'
      ? [this.form.email, this.mode === 'login' ? this.form.password : '']
      : this.mode === 'register'
        ? [this.form.displayName, this.form.email, this.form.password, this.form.companyName, this.form.branchName, this.form.city]
        : this.mode === 'recovery-confirm'
          ? [this.form.newPassword]
          : this.mode === 'profile'
            ? [this.form.displayName]
            : this.mode === 'change-password'
              ? [this.form.currentPassword, this.form.newPassword]
              : [this.form.branchId];
    if (required.some((value) => !value.trim())) {
      this.errorKey.set('auth.formRequired');
      return false;
    }
    if (['register', 'recovery-confirm', 'change-password'].includes(this.mode) && this.form.newPassword.length > 0 && this.form.newPassword.length < 12) {
      this.errorKey.set('auth.passwordRule');
      return false;
    }
    if (this.mode === 'register' && this.form.password.length < 12) {
      this.errorKey.set('auth.passwordRule');
      return false;
    }
    return true;
  }

  private errorTranslation(error: unknown): TranslationKey {
    if (!(error instanceof ApiError)) return 'auth.genericError';
    switch (error.code) {
      case 'AUTH_INVALID_CREDENTIALS': return 'auth.invalidCredentials';
      case 'ACCOUNT_ALREADY_EXISTS': return 'auth.accountExists';
      case 'AUTH_SESSION_REVOKED': return 'auth.sessionRevoked';
      default: return 'auth.genericError';
    }
  }
}
