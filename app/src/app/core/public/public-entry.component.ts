import { AccentTitle } from '../accent-title';
import { hero } from '../i18n/hero';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';
import { AuthModalHostComponent } from '../auth/auth-modal-host.component';
import { AuthModalMode, AuthModalResult } from '../auth/auth-modal.component';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import type { LocaleCode } from '../i18n/i18n.types';

@Component({
  selector: 'rb-public-entry',
  host: {
    '(document:keydown.escape)': 'menu = false',
    '(document:click)': 'closeMenuOutside($event)',
  },
  standalone: true,
  imports: [AccentTitle, IonContent, AuthModalHostComponent, TranslatePipe],
  templateUrl: './public-entry.component.html',
  styleUrl: './public-entry.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicEntryComponent {
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  readonly modalMode = signal<AuthModalMode | null>(null);

  menu = false;
  tour = false;
  expandedPillar: number | null = null;
  readonly names = { es:'Español', en:'English', fr:'Français', ht:'Kreyòl', pt:'Português', it:'Italiano' };
  get copy() { return hero[this.i18n.locale()]; }
  pillarDetail(index: number): string { return (this.copy.pillars[index] as { detail?: string }).detail ?? ''; }
  toggleTourBanner() { this.tour = !this.tour; }
  closeMenuOutside(event: Event) {
    if (!(event.target instanceof Element && event.target.closest('#lang-menu-btn'))) this.menu = false;
  }
  toggleLangDropdown() { this.menu = !this.menu; }
  togglePillar(index: number) { this.expandedPillar = this.expandedPillar === index ? null : index; }

  constructor() { this.auth.load().subscribe((profile) => { if (profile?.user.preferredLocale) this.i18n.setLocale(profile.user.preferredLocale); }); }
  get locales(): readonly LocaleCode[] { return this.i18n.availableLocales(); }
  open(mode: AuthModalMode): void {
    this.menu = false;
    if (this.auth.profile()) return this.continueToWorkspace();
    this.modalMode.set(mode);
  }
  close(): void {
    this.modalMode.set(null);
    if (this.auth.profile()) window.setTimeout(() => this.continueToWorkspace(), 80);
  }
  complete(result: AuthModalResult): void {
    if (result.profile?.user.preferredLocale) this.i18n.setLocale(result.profile.user.preferredLocale);
    if (result.close !== false) this.close();
  }
  continueToWorkspace(): void {
    const profile = this.auth.profile();
    if (profile) void this.router.navigateByUrl(this.auth.workspace(profile), { replaceUrl: true });
  }
}
