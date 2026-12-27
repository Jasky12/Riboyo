import { languages } from './tables/public-menu-data';
import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  inject,
  input,
  output,
  signal,
  computed,
  effect,
  ElementRef,
  viewChild,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { I18nService } from './i18n/i18n.service';
import { labels } from './bill-copy';

type Person = {
  id: string;
  name: string;
  paid: number;
  due: number;
  total: number;
  orders: {
    id: string;
    total: number;
    lines: { name: string; quantity: number; subtotal: number }[];
  }[];
};
export type Bill = {
  version: string;
  table: string;
  tableId: string;
  currency: string;
  people: Person[];
  total: number;
  paid: number;
  due: number;
  active: boolean;
  shares?: number[];
  request: null | { id: string; by: string; mode: string; method: string; shares: number[] };
};
@Component({
  selector: 'rb-billing',
  standalone: true,
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './billing.html',
  styleUrl: './billing.scss',
})
export class Billing {
  qr = input('');
  place = input('');
  history = input(false);
  branch = input('');
  bills = input<Bill[]>([]);
  blocked = input(false);
  changed = output<void>();
  shared = output<boolean>();
  identity = output<string>();
  i = inject(I18nService);
  http = inject(HttpClient);
  words = computed(() => labels[this.i.locale()].split('|'));
  dialog = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  page = signal('');
  bill = signal<Bill | null>(null);
  busy = signal(false);
  error = signal(0);
  id = signal('');
  nickname = '';
  all = false;
  mode = 'mine';
  method = 'cash';
  count = 2;
  amount = 0;
  target = '';
  seen = new Set<string>();
  langs = Object.entries(languages);
  splitText(values: number[]) {
    return [...new Set(values)]
      .map((v) => values.filter((n) => n === v).length + ' × ' + this.money(v))
      .join(' + ');
  }
  methods = ['cash', 'card', 'transfer'];
  modes = ['mine', 'equal', 'all'];
  modeLabels = [5, 6, 4];
  requests = computed(() => this.bills().filter((b) => b.request));
  person(id: string) {
    return this.bill()?.people.find((p) => p.id === id);
  }
  money(n: number) {
    return n.toLocaleString(this.i.locale()) + ' ' + this.bill()?.currency;
  }
  base() {
    return '/api/public/tables/' + encodeURIComponent(this.qr());
  }
  constructor() {
    effect(() => {
      const d = this.dialog().nativeElement;
      if (this.page()) {
        if (!d.open) d.showModal();
      } else d.close();
    });
    effect(() => {
      if (!this.history()) {
        this.all = false;
        this.shared.emit(false);
      }
    });
    effect(() => {
      const q = this.qr();
      if (!q) return;
      this.id.set('');
      this.bill.set(null);
      this.open('');
      const sub = this.http
        .get<any>(this.base() + '/visit')
        .subscribe({ next: (r) => this.identify(r), error: () => this.open('join') });
      const timer = setInterval(() => {
        if (this.id() && !this.page()) this.refresh();
      }, 4000);
      return () => {
        sub.unsubscribe();
        clearInterval(timer);
      };
    });
    effect(() => {
      if (this.qr() || this.blocked() || this.page()) return;
      const next = this.requests().find((b) => !this.seen.has(b.request!.id));
      if (next) this.select(next);
    });
  }
  ifClose() {
    if (!this.busy() && this.page() !== 'join') {
      this.open('');
      if (this.qr()) this.refresh();
    }
  }
  open(p: string) {
    this.error.set(0);
    this.page.set(p);
  }
  identify(r: { dinerId?: string; name?: string }) {
    this.busy.set(false);
    this.id.set(r.dinerId || '');
    this.nickname = r.name || '';
    if (!r.dinerId) {
      this.bill.set(null);
      this.identity.emit('');
      this.open('join');
      return;
    }
    this.identity.emit(r.dinerId);
    this.open('');
    this.refresh();
  }
  join() {
    if (!this.nickname.trim() || this.busy()) return;
    this.busy.set(true);
    this.http.post<any>(this.base() + '/visit', { name: this.nickname }).subscribe({
      next: (r) => this.identify(r),
      error: () => {
        this.busy.set(false);
        this.error.set(33);
      },
    });
  }
  refresh() {
    const q = this.qr();
    this.http.get<Bill>(this.base() + '/bill').subscribe({
      next: (b) => {
        if (q === this.qr() && !this.page()) this.bill.set(b);
      },
      error: (e) => {
        if ([403, 401, 404, 409].includes(e.status)) this.identify({});
      },
    });
  }
  select(b: Bill) {
    if (b.request) this.seen.add(b.request.id);
    this.bill.set(b);
    this.target = b.request?.mode === 'mine' ? b.request.by : '';
    this.count = b.request?.shares.length || 2;
    this.open('staff');
  }
  start(b: Bill) {
    this.mode = this.person(this.id())?.due ? 'mine' : 'equal';
    this.count = Math.max(2, b.people.filter((p) => p.name).length);
    this.open('mode');
  }
  send(action: string) {
    const b = this.bill();
    if (this.busy() || !b) return;
    const url = this.qr() ? this.base() : '/api/waiter/' + this.branch() + '/tables/' + b.tableId;
    this.busy.set(true);
    this.http
      .post<Bill>(url + '/bill', {
        action,
        version: b.version,
        mode: this.mode,
        method: this.method,
        count: this.count,
        amount: this.amount,
        target: this.target,
        confirm: action === 'close',
      })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (action !== 'close') this.bill.set(r);
          // Keep the staff bill open after registering a payment.  Previously the
          // dialog closed immediately, hiding the now-enabled close action and
          // leaving the table occupied unless the operator reopened the request
          // list manually.
          this.open(
            action === 'quote'
              ? 'method'
              : action === 'request'
                ? 'sent'
                : action === 'pay'
                  ? 'staff'
                  : '',
          );
          this.changed.emit();
        },
        error: () => {
          this.busy.set(false);
          this.error.set(27);
          this.changed.emit();
        },
      });
  }
}
