import { Component, inject, signal, computed, DestroyRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { I18nService } from '../i18n/i18n.service';
import { copy } from './copy';
@Component({
  standalone: true,
  template: `<main>
    <strong>Riboyo</strong>
    @if (data(); as d) {
      <h1>{{ d.company }}</h1>
      <p>{{ d.branch }} · {{ d.table }}</p>
      @if (d.until) {
        <b>{{ l().session }} · {{ time(d.until) }}</b>
      } @else {
        <button (click)="load(true)">{{ l().join }}</button>
      }
    }
    @if (error()) {
      <p role="alert">{{ l().expired }}</p>
    }
    <p>{{ l().notice }}</p>
  </main>`,
  styles: [
    'main{margin:10vh auto;padding:24px;text-align:center;background:#fbfaf7;color:#15251f;border-radius:18px;max-width:400px}button{background:#244b3b;color:white;padding:12px;border-radius:10px}',
  ],
})
export class Guest {
  api = inject(HttpClient);
  route = inject(ActivatedRoute);
  i = inject(I18nService);
  l = computed(() => copy(this.i.locale()));
  data = signal<{ company: string; branch: string; table: string; until: number | null } | null>(
    null,
  );
  error = signal(false);
  constructor() {
    const timer = setInterval(() => this.load(), 10000);
    const sub = this.route.params.subscribe(() => this.load());
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      sub.unsubscribe();
    });
  }
  time(n: number) {
    return new Date(n).toLocaleTimeString();
  }
  load(join = false) {
    const qr = this.route.snapshot.params['qr'];
    this.api
      .request<
        NonNullable<ReturnType<typeof this.data>>
      >(join ? 'POST' : 'GET', '/api/public/tables/' + encodeURIComponent(qr) + '/visit')
      .subscribe({
        next: (d) => {
          if (this.route.snapshot.params['qr'] !== qr) return;
          this.error.set(!d.until && !!this.data()?.until);
          this.data.set(d);
        },
        error: () => {
          this.data.set(null);
          this.error.set(true);
        },
      });
  }
}
