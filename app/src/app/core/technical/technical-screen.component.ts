import { DatePipe } from '@angular/common';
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
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonText,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { forkJoin } from 'rxjs';
import { ApiClientService, DemoStateResponse, HealthResponse } from '../http/api-client.service';
import { I18nService } from '../i18n/i18n.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import { LocaleCode, TranslationKey } from '../i18n/i18n.types';

type ConnectionStatus = 'checking' | 'online' | 'offline';

@Component({
  selector: 'rb-technical-screen',
  standalone: true,
  imports: [
    DatePipe,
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
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonText,
    IonTitle,
    IonToolbar,
    TranslatePipe,
  ],
  templateUrl: './technical-screen.component.html',
  styleUrl: './technical-screen.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TechnicalScreenComponent {
  private readonly api = inject(ApiClientService);
  readonly i18n = inject(I18nService);

  readonly status = signal<ConnectionStatus>('checking');
  readonly health = signal<HealthResponse | null>(null);
  readonly state = signal<DemoStateResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  probeLabel = '';

  constructor() {
    this.refresh();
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
      this.error.set('A label and a branch are required.');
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
      },
      error: (error: Error) => {
        this.loading.set(false);
        this.error.set(error.message);
      },
    });
  }

  statusLabel(): TranslationKey {
    if (this.status() === 'online') return 'technical.serverOnline';
    if (this.status() === 'offline') return 'technical.serverOffline';
    return 'technical.serverChecking';
  }
}
