import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'rb-accent-title',
  standalone: true,
  template: '<span>{{ parts()[0] }}</span><span class="accent">{{ parts()[1] }}</span>',
  styles: ['.accent { color: var(--rb-color-orange); }'],
})
export class AccentTitle {
  text = input.required<string>();
  parts = computed(() => {
    const words = this.text().trim().split(/\s+/);
    const last = words.slice(-2).join(' ');
    const count = /^(super admin|super administrador|super administrateur)$/i.test(last) ? 2 : 1;
    const start = words.slice(0, -count).join(' ');
    return [start ? start + ' ' : '', words.slice(-count).join(' ')];
  });
}
