import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonBadge, IonButton, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { AuthModalHostComponent } from './auth-modal-host.component';
import { AuthModalMode, AuthModalResult } from './auth-modal.component';
import { AuthService } from './auth.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import { Router } from '@angular/router';
import type { RoleCode } from '../http/api-client.service';
import type { TranslationKey } from '../i18n/i18n.types';

@Component({
  selector: 'rb-protected-screen',
  standalone: true,
  imports: [IonBadge, IonButton, IonContent, IonHeader, IonTitle, IonToolbar, AuthModalHostComponent, TranslatePipe],
  templateUrl: './protected-screen.component.html',
  styleUrl: './protected-screen.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProtectedScreenComponent {
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  readonly modalMode = signal<AuthModalMode | null>(null);
  private readonly router = inject(Router);

  open(mode: AuthModalMode): void { this.modalMode.set(mode); }
  close(): void { this.modalMode.set(null); }
  complete(result: AuthModalResult): void { if (result.profile?.user.preferredLocale) this.i18n.setLocale(result.profile.user.preferredLocale); if (result.close !== false) this.close(); }
  roleLabel(role: RoleCode | undefined): TranslationKey {
    switch (role) { case 'super_admin': return 'auth.roleSuperAdmin'; case 'owner': return 'auth.roleOwner'; case 'branch_admin': return 'auth.roleBranchAdmin'; case 'waiter': return 'auth.roleWaiter'; case 'kitchen': return 'auth.roleKitchen'; case 'bar': return 'auth.roleBar'; default: return 'auth.roleManagement'; }
  }
  activeBranchName(): string {
    const profile = this.auth.profile();
    return profile?.branches.find((branch) => branch.id === profile.activeBranchId)?.name ?? this.i18n.translate('auth.noBranches');
  }
  logout(): void { this.auth.logout().subscribe(() => void this.router.navigateByUrl('/', { replaceUrl: true })); }
}
