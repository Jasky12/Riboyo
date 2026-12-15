import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonBadge, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { AuthService } from './auth.service';
import { TranslatePipe } from '../i18n/translate.pipe';

@Component({
  selector: 'rb-protected-screen',
  standalone: true,
  imports: [IonBadge, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent, IonHeader, IonTitle, IonToolbar, TranslatePipe],
  templateUrl: './protected-screen.component.html',
  styleUrl: './protected-screen.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProtectedScreenComponent {
  readonly auth = inject(AuthService);
}
