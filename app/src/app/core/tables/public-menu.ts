import { Component, computed, inject, signal, viewChild, ElementRef, effect } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap, timer, catchError, of } from 'rxjs';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  globeOutline,
  searchOutline,
  bagHandleOutline,
  leafOutline,
  gridOutline,
  cafeOutline,
  restaurantOutline,
  iceCreamOutline,
  locationOutline,
} from 'ionicons/icons';
import { I18nService } from '../i18n/i18n.service';
import type { LocaleCode } from '../http/api-client.service';
import { copy } from './copy';
import {
  languages,
  rates,
  texts,
  convert,
  matches,
  type Menu,
  type Product,
} from './public-menu-data';
@Component({
  selector: 'rb-public-menu',
  standalone: true,
  imports: [IonIcon, NgTemplateOutlet],
  templateUrl: './public-menu.html',
  styleUrl: './public-menu.scss',
})
export class PublicMenu {
  dialog = viewChild<ElementRef<HTMLDialogElement>>('detail');
  i = inject(I18nService);
  langs = Object.entries(languages);
  currencies = Object.keys(rates);
  l = computed(() => copy(this.i.locale()));
  t = computed(() => texts.map((x) => x[Object.keys(languages).indexOf(this.i.locale())]));
  menu = signal<Menu | null>(null);
  failed = signal(false);
  filter = signal('');
  query = signal('');
  currency = signal('');
  original = computed(() => this.menu()?.products[0]?.currency ?? 'CLP');
  current = computed(() => this.currency() || this.original());
  selected = signal<Product | null>(null);
  qty = signal(1);
  choices = signal<string[]>([]);
  order = signal<Array<{ productId: string; quantity: number; optionIds: string[] }>>([]);
  cartCount = computed(() => this.order().reduce((total, line) => total + line.quantity, 0));
  summary = computed(() => this.order().flatMap(line => {
    const product = this.menu()?.products.find(p => p.id === line.productId);
    if (!product) return [];
    const extras = product.modifiers.flatMap(g => g.options).filter(o => line.optionIds.includes(o.id));
    const subtotal = line.quantity * extras.reduce((sum, o) => sum + o.price, product.price);
    return [{product, extras, subtotal, quantity: line.quantity}];
  }));
  total = computed(() => this.summary().reduce((sum, line) => sum + line.subtotal, 0));
  groups = computed(() => {
    const m = this.menu();
    return (
      m?.categories
        .filter((c) => !this.filter() || c.id === this.filter())
        .map((c) => ({
          ...c,
          items: m.products.filter(
            (p) => p.categoryId === c.id && matches(p, this.i.locale(), this.query()),
          ),
        }))
        .filter((c) => c.items.length) ?? []
    );
  });
  constructor() {
    effect(() => {
      if (!this.selected()) this.dialog()?.nativeElement.close();
    });
    addIcons({
      globeOutline,
      searchOutline,
      bagHandleOutline,
      leafOutline,
      gridOutline,
      cafeOutline,
      restaurantOutline,
      iceCreamOutline,
      locationOutline,
    });
    const http = inject(HttpClient);
    inject(ActivatedRoute)
      .params.pipe(
        switchMap(({ qr }) => {
          this.order.set([]);
          this.menu.set(null);
          this.filter.set('');
          this.query.set('');
          this.currency.set('');
          this.selected.set(null);
          return timer(0, 60000).pipe(
            switchMap(() =>
              http
                .get<Menu>('/api/public/tables/' + encodeURIComponent(qr) + '/menu')
                .pipe(catchError(() => of(null))),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((m) => {
        this.failed.set(!m);
        this.menu.set(m);
        if (m) this.order.update(lines => lines.filter(line => m.products.some(p => p.id === line.productId)));
        if (!m?.categories.some((c) => c.id === this.filter())) this.filter.set('');
        const p = this.selected();
        if (p && JSON.stringify(p) !== JSON.stringify(m?.products.find((x) => x.id === p.id)))
          this.selected.set(null);
      });
  }
  lang(s: string) {
    this.i.setLocale(s as LocaleCode);
  }
  item(p: Product) {
    return p.translations[this.i.locale()] ?? p;
  }
  price(n: number, c: string) {
    return (
      new Intl.NumberFormat(this.i.locale() === 'es' ? 'es-CL' : this.i.locale(), {
        maximumFractionDigits: c === 'CLP' ? 0 : 2,
      }).format(n) +
      ' ' +
      c
    );
  }
  amount(p: Product, n = p.price) {
    return (p.currency === 'CLP' ? '$' : '') + this.price(n, p.currency);
  }
  approx(p: Product, n = p.price) {
    return this.price(convert(n, p.currency, this.current()), this.current());
  }
  photo(p: Product) {
    const u = p.imageUrl ?? '';
    return /^\/(?![\/\\])|^data:image\//.test(u) && !/[\\\s]/.test(u) ? u : '';
  }
  sprite(p: Product) {
    return /^\/qa-carta.png#[0-5]$/.test(this.photo(p));
  }
  offset(p: Product) {
    const n = Number(this.photo(p).slice(-1));
    return (
      'translate(-' + [530, 871, 1220][n % 3] / 15.85 + '%,-' + (n < 3 ? 254 : 594) / 9.92 + '%)'
    );
  }
  icon(name: string) {
    return /beb|drink|boiss/i.test(name)
      ? 'cafe-outline'
      : /post|dess/i.test(name)
        ? 'ice-cream-outline'
        : /entra|salad/i.test(name)
          ? 'leaf-outline'
          : 'restaurant-outline';
  }
  toggle(id: string) {
    this.choices.update((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  }
  addToOrder() {
    const product = this.selected();
    if (!product) return;
    if (product.modifiers.some(g => this.count(g) < g.min)) return;
    const optionIds = [...this.choices()].sort();
    this.order.update((lines) => {
      const existing = lines.find((line) => line.productId === product.id && JSON.stringify(line.optionIds) === JSON.stringify(optionIds));
      if (existing) return lines.map((line) => line === existing ? { ...line, quantity: Math.min(99, line.quantity + this.qty()) } : line);
      return [...lines, { productId: product.id, quantity: this.qty(), optionIds }];
    });
    this.dialog()?.nativeElement.close();
  }
  count(g: Product['modifiers'][number]) {
    return g.options.filter((o) => this.choices().includes(o.id)).length;
  }
}
