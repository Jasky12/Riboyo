import { AccentTitle } from '../accent-title';
import { Component, ChangeDetectionStrategy, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  homeOutline,
  businessOutline,
  locationOutline,
  personOutline,
  restaurantOutline,
  qrCodeOutline,
  bagHandleOutline,
  barChartOutline,
  settingsOutline,
  searchOutline,
  addOutline,
  closeOutline,
  tabletLandscapeOutline,
  peopleOutline,
  checkmarkCircleOutline,
  banOutline,
  personAddOutline,
  downloadOutline,
  printOutline,
  refreshOutline,
} from 'ionicons/icons';
import {
  ApiClientService,
  DiningTable,
  TableDashboard,
  TableStatus,
} from '../http/api-client.service';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { ownerCopy } from '../owner/owner-copy';

import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TableConfirm } from './table-confirm';
import { DestroyRef } from '@angular/core';
import { copy } from './copy';
import qr from 'qrcode-generator';
import {
  globeOutline,
  listOutline,
  layersOutline,
  createOutline,
  trashOutline,
  storefrontOutline,
  timeOutline,
  menuOutline,
  checkmarkOutline,
  notificationsOutline,
  ellipsisHorizontal,
} from 'ionicons/icons';
type Modal = 'table' | 'sector' | 'qr' | 'detail' | 'assign' | 'confirm' | null;
@Component({
  selector: 'rb-tables',
  standalone: true,
  imports: [AccentTitle, TableConfirm, CommonModule, FormsModule, RouterLink, IonIcon],
  templateUrl: './tables.component.html',
  styleUrl: './tables.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablesComponent {
  readonly auth = inject(AuthService);
  readonly api = inject(ApiClientService);
  readonly i18n = inject(I18nService);
  readonly router = inject(Router);
  readonly dashboard = signal<TableDashboard | null>(null);
  readonly modal = signal<Modal>(null);
  readonly selected = signal<DiningTable | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly search = signal('');
  readonly mobileNav = signal(false);
  readonly tab = signal<'plan' | 'list' | 'qr'>('plan');
  readonly sectorId = signal('');
  readonly locales = {
    es: 'Español',
    en: 'English',
    fr: 'Français',
    ht: 'Kreyòl',
    pt: 'Português',
    it: 'Italiano',
  };
  readonly t = computed(() => ownerCopy[this.i18n.locale()]);
  readonly branches = computed(
    () => this.auth.profile()?.branches.filter((b) => this.can('read', b.id)) ?? [],
  );
  readonly tables = computed(() => {
    const q = this.search().toLowerCase().trim();
    return (this.dashboard()?.tables ?? [])
      .filter((x) => !q || x.name.toLowerCase().includes(q))
      .filter((x) => !this.sectorId() || x.sectorId === this.sectorId());
  });
  readonly summary = computed(
    () => this.dashboard()?.summary ?? { total: 0, free: 0, unassigned: 0, assigned: 0 },
  );
  readonly tableForm = { name: '', capacity: 4, sectorId: '' };
  readonly sectorForm = { name: '' };
  constructor() {
    const timer = setInterval(() => {
      if (!this.modal() && !this.busy()) this.load();
    }, 30000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    addIcons({
      globeOutline,
      listOutline,
      layersOutline,
      createOutline,
      trashOutline,
      storefrontOutline,
      timeOutline,
      menuOutline,
      checkmarkOutline,
      notificationsOutline,
      ellipsisHorizontal,
      homeOutline,
      businessOutline,
      locationOutline,
      personOutline,
      restaurantOutline,
      qrCodeOutline,
      bagHandleOutline,
      barChartOutline,
      settingsOutline,
      searchOutline,
      addOutline,
      closeOutline,
      tabletLandscapeOutline,
      peopleOutline,
      checkmarkCircleOutline,
      banOutline,
      personAddOutline,
      downloadOutline,
      printOutline,
      refreshOutline,
    });
    this.load();
  }

  qrActive() {
    return { es: 'Activo', fr: 'actif', en: 'active', it: 'attivo', pt: 'ativo', ht: 'aktif' }[
      this.i18n.locale()
    ];
  }
  http = inject(HttpClient);
  base = '/api/owner/tables';
  l = computed(() => copy(this.i18n.locale()));
  seq = 0;
  sectorEdit = '';
  person = '';
  question = '';
  execute = () => {};
  back: Modal = null;
  profile = signal(false);
  can(a: 'read' | 'create' | 'update' | 'delete', id = this.dashboard()?.branch.id ?? '') {
    const p = this.auth.profile();
    return !!p?.roles.some(
      (r) =>
        r.role === 'owner' ||
        (r.role === 'branch_admin' &&
          r.branchId === id &&
          p.branchPermissions[id]?.includes(a) &&
          p.branchPermissions[id]?.includes('read')),
    );
  }
  load() {
    const n = ++this.seq;
    const id = this.auth.profile()?.activeBranchId;
    const b = this.branches().find((x) => x.id === id) ?? this.branches()[0];
    if (!b) {
      this.error.set(this.t().error);
      return;
    }
    this.api.ownerTables(b.id).subscribe({
      next: (d) => {
        if (n !== this.seq) return;
        this.dashboard.set(d);
        this.selected.set(
          d.tables.find((t) => t.id === this.selected()?.id) ?? d.tables[0] ?? null,
        );
        this.error.set('');
      },
      error: () => {
        if (n === this.seq) {
          this.dashboard.set(null);
          this.selected.set(null);
          this.error.set(this.t().error);
        }
      },
    });
  }
  setBranch(id: string) {
    this.seq++;
    this.dashboard.set(null);
    this.selected.set(null);
    this.sectorId.set('');
    this.search.set('');
    this.auth.switchBranch(id).subscribe({ next: () => this.load(), error: () => this.load() });
  }
  setLocale(v: string) {
    this.i18n.setLocale(v as any);
  }
  logout() {
    this.auth.logout().subscribe(() => this.router.navigateByUrl('/', { replaceUrl: true }));
  }
  statusLabel(s: TableStatus) {
    return s === 'free'
      ? ({ es: 'Libre', en: 'Free', fr: 'Libre', ht: 'Lib', pt: 'Livre', it: 'Libero' } as any)[
          this.i18n.locale()
        ]
      : s === 'occupied_assigned'
        ? (
            {
              es: 'Ocupada asignada',
              en: 'Occupied assigned',
              fr: 'Occupée assignée',
              ht: 'Okipe asiyen',
              pt: 'Ocupada atribuída',
              it: 'Occupato assegnato',
            } as any
          )[this.i18n.locale()]
        : (
            {
              es: 'Ocupada sin asignar',
              en: 'Occupied unassigned',
              fr: 'Occupée sans attribution',
              ht: 'Okipe san asiyasyon',
              pt: 'Ocupada sem atribuição',
              it: 'Occupato non assegnato',
            } as any
          )[this.i18n.locale()];
  }
  openTable(t?: DiningTable) {
    Object.assign(
      this.tableForm,
      t
        ? { name: t.name, capacity: t.capacity, sectorId: t.sectorId }
        : {
            name: '',
            capacity: 4,
            sectorId: this.sectorId() || this.dashboard()?.sectors[0]?.id || '',
          },
    );
    this.selected.set(t ?? null);
    this.modal.set('table');
  }

  sector(t: DiningTable) {
    return this.dashboard()?.sectors.find((s) => s.id === t.sectorId)?.name;
  }
  user(t: DiningTable) {
    return this.dashboard()?.staff.find((u) => u.id === t.assignedUserId)?.displayName ?? '—';
  }
  visit(t: DiningTable) {
    return this.dashboard()?.visits.find((v) => v.id === t.activeVisitId)?.startedAt;
  }
  pick(t: DiningTable) {
    this.selected.set(t);
    if (matchMedia('(max-width: 900px)').matches) this.modal.set('detail');
  }
  send(method: string, path: string, body: unknown = {}) {
    if (this.busy()) return;
    this.busy.set(true);
    this.seq++;
    this.http.request(method, this.base + path, { body }).subscribe({
      next: () => {
        this.busy.set(false);
        this.modal.set(null);
        this.sectorId.set('');
        this.load();
      },
      error: (e: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(e.status === 409 ? this.l().conflict : this.t().error);
      },
    });
  }
  saveTable() {
    const t = this.selected();
    this.send(t ? 'PATCH' : 'POST', t ? '/' + t.id : '', {
      ...this.tableForm,
      ...(t ? {} : { branchId: this.dashboard()?.branch.id }),
    });
  }
  openSector(id = '', name = '') {
    this.sectorEdit = id;
    this.sectorForm.name = name;
    this.modal.set('sector');
  }
  saveSector() {
    this.send(
      this.sectorEdit ? 'PATCH' : 'POST',
      '/sectors' + (this.sectorEdit ? '/' + this.sectorEdit : ''),
      { name: this.sectorForm.name, branchId: this.dashboard()?.branch.id },
    );
  }
  ask(label: string, method: string, path: string) {
    this.question = label;
    this.back = this.modal();
    this.execute = () => this.send(method, path);
    this.modal.set('confirm');
  }
  close() {
    this.error.set('');
    this.modal.set(this.modal() === 'confirm' ? this.back : null);
  }
  openQr(t: DiningTable) {
    this.selected.set(t);
    this.modal.set('qr');
  }
  images = new Map<string, string>();
  image(t: DiningTable) {
    const k = t.qrToken;
    const old = this.images.get(k);
    if (old) return old;
    const url = this.matrix(k).toDataURL('image/png');
    this.images.set(k, url);
    return url;
  }
  matrix(k:string){
    const code = qr(0, 'M');
    const origin = document.querySelector<HTMLMetaElement>('meta[name="riboyo-public-origin"]')?.content;
    code.addData((origin || location.origin) + '/mesa/' + encodeURIComponent(k));
    code.make();
    const n = code.getModuleCount(),
      canvas = document.createElement('canvas');
    canvas.width = canvas.height = (n + 8) * 12;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (code.isDark(y, x)) ctx.fillRect((x + 4) * 12, (y + 4) * 12, 12, 12);
    return canvas;
  }
  card = computed(()=>{
    const t=this.selected(),d=this.dashboard();
    if(!t||!d)return '';
    const icon=this.matrix(t.qrToken);
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1400;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1000, 1400);
    ctx.strokeStyle = '#244b3b';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 952, 1352);
    function line(text: string, y: number, size: number, style = 'bold', family = 'Arial') {
      ctx.fillStyle = '#14241e';
      ctx.textAlign = 'center';
      ctx.font = style + ' ' + size + 'px ' + family;
      ctx.fillText(text, 500, y, 870);
    }
    ctx.save();
    ctx.translate(282, 50);
    ctx.scale(4, 4);
    ctx.lineWidth = 2;
    ctx.stroke(
      new Path2D(
        'M9 21V18.5C6.5 17.8 5 15.6 5 13 5 9.9 7.5 7.5 10.6 7.5c.7 0 1.4.1 2 .4C13.4 6.2 15.1 5 17 5c2.6 0 4.7 2 4.9 4.5 2.9.3 5.1 2.7 5.1 5.6 0 2.5-1.7 4.7-4 5.3V23c0 1.1-.9 2-2 2H11c-1.1 0-2-.9-2-2zM9 21h14',
      ),
    );
    ctx.fillStyle = '#C85A32';
    ctx.beginPath();
    ctx.arc(24, 7.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#14241e';
    ctx.font = 'bold 86px Arial';
    ctx.fillText('Riboyo', 417, 139);
    line(d.company, 246, 80, 'bold', 'Georgia');
    line(d.branch.name + ' · ' + this.sector(t), 315, 38, 'normal');
    ctx.fillStyle = '#e6ede7';
    ctx.beginPath();
    ctx.roundRect(65, 355, 870, 106, 53);
    ctx.fill();
    line(t.name, 429, 62);
    const n = icon.width / 12,
      w = n * Math.floor(790 / n);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(icon, (1000 - w) / 2, 470, w, w);
    line(this.l().scan, 1310, 40, 'italic');
    return canvas.toDataURL('image/png');
  });
  async print(download=false){
    const t=this.selected(),src=this.card();
    if(!t||!src)return;
    if (download) {
      const a = document.createElement('a');
      a.href = src;
      a.download = t.name + ' - Riboyo.png';
      a.click();
      return;
    }
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;border:0';
    document.body.append(frame);
    const win = frame.contentWindow!,
      doc = win.document;
    doc.title = 'Riboyo - ' + t.name;
    const css = doc.createElement('style');
    css.textContent =
      '@page{margin:8mm}body{margin:0;text-align:center}img{width:100mm;max-width:100%;max-height:95vh;object-fit:contain;break-inside:avoid}';
    doc.head.append(css);
    const img = doc.createElement('img');
    img.src = src;
    doc.body.append(img);
    await img.decode();
    win.onafterprint = () => frame.remove();
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 120000);
  }
}
