import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonItem, IonLabel, IonSelect, IonSelectOption, IonText } from '@ionic/angular';
import { AuthModalHostComponent } from '../auth/auth-modal-host.component';
import { AuthModalMode, AuthModalResult } from '../auth/auth-modal.component';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import type { LocaleCode } from '../i18n/i18n.types';

@Component({
  selector: 'rb-public-entry',
  standalone: true,
  imports: [IonButton, IonContent, IonItem, IonLabel, IonSelect, IonSelectOption, IonText, AuthModalHostComponent, TranslatePipe],
  templateUrl: './public-entry.component.html',
  styleUrl: './public-entry.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicEntryComponent {
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  readonly modalMode = signal<AuthModalMode | null>(null);

  constructor() { this.auth.load().subscribe((profile) => { if (profile?.user.preferredLocale) this.i18n.setLocale(profile.user.preferredLocale); }); }
  get locales(): readonly LocaleCode[] { return this.i18n.availableLocales(); }
  open(mode: AuthModalMode): void { this.modalMode.set(mode); }
  close(): void { this.modalMode.set(null); }
  complete(result: AuthModalResult): void { if (result.profile?.user.preferredLocale) this.i18n.setLocale(result.profile.user.preferredLocale); if (result.close !== false) this.close(); }
  continueToWorkspace(): void { void this.router.navigate(['/private']); }
}
