import { Routes } from '@angular/router';
import { TechnicalScreenComponent } from './core/technical/technical-screen.component';

export const routes: Routes = [
  {
    path: '',
    component: TechnicalScreenComponent,
    title: 'Riboyo · Base técnica',
  },
  { path: '**', redirectTo: '' },
];
