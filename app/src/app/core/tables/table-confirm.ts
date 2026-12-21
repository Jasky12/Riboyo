import { Component, input, output } from '@angular/core';
@Component({
  selector: 'rb-table-confirm',
  standalone: true,
  template: `<h2>{{ title() }}</h2>
    <footer>
      <button (click)="dismiss.emit()">{{ cancel() }}</button
      ><button (click)="accept.emit()">{{ confirm() }}</button>
    </footer>`,
  styles: [
    'h2{font-size:18px;margin:0 26px 20px 0;overflow-wrap:anywhere}footer{display:flex;gap:10px;justify-content:flex-end}button{color:inherit;border:1px solid #244b3b;min-height:40px;border-radius:10px;padding:0 14px;background:transparent}button:last-child{background:#244b3b;color:white}',
  ],
})
export class TableConfirm {
  title = input.required<string>();
  cancel = input.required<string>();
  confirm = input.required<string>();
  accept = output<void>();
  dismiss = output<void>();
}
