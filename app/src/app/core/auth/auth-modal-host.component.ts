import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { IonModal } from '@ionic/angular';
import { AuthModalComponent, AuthModalMode, AuthModalResult } from './auth-modal.component';
import { AuthProfile } from '../http/api-client.service';

@Component({
  selector: 'rb-auth-modal-host',
  standalone: true,
  imports: [IonModal, AuthModalComponent],
  template: `
    <ion-modal [isOpen]="open" [cssClass]="modalClass()" [backdropDismiss]="mode === 'login'" aria-labelledby="modal-heading" (didDismiss)="closed.emit()">
      <ng-template><rb-auth-modal [mode]="mode" [profile]="profile" (closed)="closed.emit()" (completed)="completed.emit($event)" /></ng-template>
    </ion-modal>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthModalHostComponent {
  @Input() open = false;
  @Input() mode: AuthModalMode = 'login';
  @Input() profile: AuthProfile | null = null;
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly completed = new EventEmitter<AuthModalResult>();

  modalClass(): string { return `rb-modal rb-modal--${this.mode}`; }
}
