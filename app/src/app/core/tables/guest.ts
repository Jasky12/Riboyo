import { Component, inject, signal, computed, DestroyRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { I18nService } from '../i18n/i18n.service';
import { copy } from './copy';
import { PublicMenu } from './public-menu';
@Component({
  standalone: true,
  imports: [PublicMenu],
  template: `<div class="menu-scroll">
    <rb-public-menu />
    <main>
      @if (data(); as d) {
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
    </main>
  </div>`,
  styles: [
    ':host{display:block;height:100dvh;overflow:hidden;background:var(--rb-color-muted)}.menu-scroll{height:100%;overflow-y:auto}main{text-align:center;padding:12px 16px calc(100px + env(safe-area-inset-bottom,0px));font-size:14px}button{background:var(--rb-color-blue);color:white;padding:12px;border-radius:10px}',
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
    const sub = this.route.params.subscribe(() => {
      this.data.set(null);
      this.load();
    });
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
