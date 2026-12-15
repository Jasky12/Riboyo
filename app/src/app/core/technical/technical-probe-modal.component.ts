import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonContent, IonInput, IonItem, IonLabel, IonModal, IonSpinner, IonText } from '@ionic/angular';
import { TranslatePipe } from '../i18n/translate.pipe';

@Component({
  selector: 'rb-technical-probe-modal',
  standalone: true,
  imports: [FormsModule, IonButton, IonContent, IonInput, IonItem, IonLabel, IonModal, IonSpinner, IonText, TranslatePipe],
  template: `
    <ion-modal [isOpen]="open" cssClass="rb-modal rb-modal--technical" [backdropDismiss]="false" (didDismiss)="closed.emit()">
      <ng-template><div class="probe-modal"><header><div><p>Riboyo · dev</p><h2>{{ 'technical.createProbe' | t }}</h2></div><ion-button fill="clear" (click)="closed.emit()" [attr.aria-label]="'auth.close' | t">×</ion-button></header><ion-content><form (ngSubmit)="submit.emit(label.trim())"><ion-text class="helper">{{ 'technical.probeLabel' | t }}</ion-text><ion-item><ion-label position="stacked">{{ 'technical.probeLabel' | t }}</ion-label><ion-input [(ngModel)]="label" name="probeLabel" [placeholder]="'technical.probePlaceholder' | t" /></ion-item><ion-button class="primary-action" expand="block" type="submit" [disabled]="loading || !label.trim()">@if (loading) { <ion-spinner name="dots" /> } @else { {{ 'technical.createProbe' | t }} }</ion-button></form></ion-content></div></ng-template>
    </ion-modal>
  `,
  styles: [`:host{display:block}.probe-modal{background:var(--rb-color-surface);color:var(--rb-color-ink)}header{display:flex;justify-content:space-between;align-items:flex-start;padding:20px 22px 10px;border-bottom:1px solid var(--rb-color-border)}header p{margin:0 0 4px;color:var(--rb-color-green);font-size:.72rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase}h2{margin:0;font-size:1.2rem}ion-content{--background:var(--rb-color-surface);max-height:340px}form{display:grid;gap:14px;padding:18px 22px 22px}.helper{color:var(--rb-color-muted-text);font-size:.88rem}.probe-modal ion-item{--background:transparent;--padding-start:0;--inner-padding-end:0}.primary-action{--background:var(--rb-color-green);--color:white;text-transform:none;font-weight:800}`],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TechnicalProbeModalComponent {
  @Input() open = false;
  @Input() loading = false;
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly submit = new EventEmitter<string>();
  label = '';
}
