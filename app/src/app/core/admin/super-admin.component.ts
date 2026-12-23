import { AccentTitle } from '../accent-title';
import { Router } from '@angular/router';
import { AuthModalHostComponent } from '../auth/auth-modal-host.component';
import type { AuthModalResult } from '../auth/auth-modal.component';
import { adminCopy } from './admin-copy';
import { filterAdminCompanies, paginate } from './admin-list';
import { forkJoin } from 'rxjs';
import { I18nService } from '../i18n/i18n.service';
import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiClientService, AdminCompanySummary, AdminOverview } from '../http/api-client.service';
import { AuthService } from '../auth/auth.service';

@Component({
  selector: 'rb-super-admin',
  standalone: true,
  imports: [AccentTitle, FormsModule, AuthModalHostComponent],
  templateUrl: './super-admin.component.html',
  styleUrl: './super-admin.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuperAdminComponent {
  readonly api = inject(ApiClientService);
  readonly auth = inject(AuthService);
  readonly overview = signal<AdminOverview | null>(null);
  readonly companies = signal<AdminCompanySummary[]>([]);
  readonly query = signal('');
  readonly companyPage = signal(1);
  readonly companyPageSize = 5;
  readonly loading = signal(true);
  readonly error = signal('');
  readonly pendingCompany = signal<AdminCompanySummary | null>(null);

  readonly i18n = inject(I18nService);
  readonly names = {es:'Español',en:'English',pt:'Português',fr:'Français',it:'Italiano',ht:'Kreyòl'};
  get t() { return adminCopy[this.i18n.locale()]; }
  profileOpen = false;
  modal: 'profile' | 'change-password' | null = null;
  status = '';
  readonly saving = signal(false);
  get filtered() {
    return filterAdminCompanies(this.companies(), this.query(), this.status);
  }
  get pageCount() { return Math.max(1, Math.ceil(this.filtered.length / this.companyPageSize)); }
  get pageCompanies() { return paginate(this.filtered, Math.min(this.companyPage(), this.pageCount), this.companyPageSize); }
  setSearch(value: string): void { this.query.set(value); this.companyPage.set(1); }
  setStatus(value: string): void { this.status = value; this.companyPage.set(1); }
  clearCompanyFilters(): void { this.query.set(''); this.status = ''; this.companyPage.set(1); }
  changeCompanyPage(page: number): void { this.companyPage.set(Math.max(1, Math.min(this.pageCount, page))); }
  companyName(id: string) { return this.companies().find(c => c.id === id)?.name ?? id; }
  statusShare(kind: string): number {
    const data = this.overview();
    const total = data?.companies ?? 0;
    if (!total) return 0;
    const value = kind === 'active' ? data?.activeCompanies ?? 0 : data?.suspendedCompanies ?? 0;
    return Math.round(value / total * 100);
  }
  complete(result: AuthModalResult) {
    if (result.profile) this.i18n.setLocale(result.profile.user.preferredLocale);
    if (result.close !== false) this.modal = null;
  }
  mobile = false;
  collapsed = false;
  languages = false;
  range: '12m'|'6m' = '12m';
  readonly chartData = {
      '12m': [
        { label: 'Ene', val: 84 }, { label: 'Feb', val: 89 }, { label: 'Mar', val: 95 },
        { label: 'Abr', val: 92 }, { label: 'May', val: 100 }, { label: 'Jun', val: 99 },
        { label: 'Jul', val: 104 }, { label: 'Ago', val: 110 }, { label: 'Sep', val: 111 },
        { label: 'Oct', val: 115 }, { label: 'Nov', val: 114 }, { label: 'Dic', val: 124 },
      ],
      '6m': [
        { label: 'Jul', val: 104 }, { label: 'Ago', val: 110 }, { label: 'Sep', val: 111 },
        { label: 'Oct', val: 115 }, { label: 'Nov', val: 114 }, { label: 'Dic', val: 124 },
      ],
    };
  get points() {
    return this.chartData[this.range].map((d,i,data) => ({
      ...d, label: new Intl.DateTimeFormat(this.i18n.locale(), {month:'short'}).format(new Date(2026,12-data.length+i,1)).replace('.', '').slice(0,3), x: 36+i*624/(data.length-1), y: 180-(d.val-80)*3
    }));
  }
  readonly compactCopy = {
    es: ['Crecimiento','Últimos 30 días','Empresas recientes','Ver todas','Buscar empresas…','Ver'],
    en: ['Growth','Last 30 days','Recent companies','View all','Search companies…','View'],
    pt: ['Crescimento','Últimos 30 dias','Empresas recentes','Ver todas','Buscar empresas…','Ver'],
    fr: ['Croissance','30 derniers jours','Entreprises récentes','Tout voir','Rechercher…','Voir'],
    it: ['Crescita','Ultimi 30 giorni','Aziende recenti','Vedi tutte','Cerca aziende…','Vedi'],
    ht: ['Kwasans','Dènye 30 jou','Dènye antrepriz','Wè tout','Chèche antrepriz…','Wè'],
  };
  get compact() { return this.compactCopy[this.i18n.locale()]; }
  expanded = false;
  period: '30d'|'6m'|'12m' = '30d';
  private lastForegroundRefreshAt = 0;
  highlight: number | null = null;
  get mobilePoints() {
    const days = this.period === '30d';
    const values = days ? [40,59,59,81,107,124] : this.chartData[this.period as '6m'|'12m'].map(d=>d.val);
    const fmt = new Intl.DateTimeFormat(this.i18n.locale(), days ? {day:'numeric',month:'short'} : {month:'short'});
    return values.map((value,i)=>({
      value, x: i*100/(values.length-1), y:100-value/1.6,
      label:fmt.format(days ? new Date(2026,0,1+i*6) : new Date(2026,12-values.length+i,1)).replace('.','')
    }));
  }
  get mobileLine() { return this.mobilePoints.map(p=>p.x+','+p.y).join(' '); }
  selectedMonth: number | null = null;
  get growth() {
    const data = this.chartData[this.range];
    return (data[data.length-1].val / data[0].val - 1).toLocaleString(this.i18n.locale(),
      { style: 'percent', signDisplay: 'always', maximumFractionDigits: 1 });
  }
  get line() {
    const points = this.points;
    return points.map((p, i) => {
      if (!i) return 'M' + p.x + ' ' + p.y;
      const prev = points[i-1];
      const dx = (p.x - prev.x) / 3;
      const slope = (j: number) => {
        const a = points[j].y - (points[j-1] ?? points[j]).y;
        const b = (points[j+1] ?? points[j]).y - points[j].y;
        return a*b > 0 ? 2*a*b/(a+b) : a+b && (!j || j===points.length-1) ? a+b : 0;
      };
      return `C${prev.x+dx} ${prev.y+slope(i-1)/3} ${p.x-dx} ${p.y-slope(i)/3} ${p.x} ${p.y}`;
    }).join(' ');
  }

  constructor() { this.refresh(); }
  @HostListener('window:focus')
  refreshOnWindowFocus(): void { this.refreshWhenDashboardReturns(); }
  @HostListener('document:visibilitychange')
  refreshOnVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.refreshWhenDashboardReturns();
  }
  private refreshWhenDashboardReturns(): void {
    if (this.loading() || this.saving()) return;
    const now = Date.now();
    if (now - this.lastForegroundRefreshAt < 750) return;
    this.lastForegroundRefreshAt = now;
    this.refresh();
  }
  refresh(): void {
    this.loading.set(true); this.error.set('');
    forkJoin({stats:this.api.adminOverview(), list:this.api.adminCompanies('')}).subscribe({
      next: ({stats,list}) => {
        this.overview.set(stats);
        this.companies.set(list.companies);
        this.changeCompanyPage(this.companyPage());
        this.loading.set(false);
      },
      error: () => { this.error.set('load'); this.loading.set(false); this.overview.set(null); this.companies.set([]); }
    });
  }
  requestToggle(company: AdminCompanySummary): void { this.pendingCompany.set(company); }
  confirmToggle(): void {
    const company = this.pendingCompany();
    if (!company || this.saving() || this.loading()) return;
    this.saving.set(true);
    const status = company.status === 'active' ? 'suspended' : 'active';
    this.api.setCompanyStatus(company.id, status).subscribe({
      next: () => { this.saving.set(false); this.refresh(); },
      error: () => { this.saving.set(false); this.error.set('status'); }
    });
  }
  private readonly router = inject(Router);
  logout(): void { this.auth.logout().subscribe(() => void this.router.navigateByUrl('/', { replaceUrl: true })); }
}
