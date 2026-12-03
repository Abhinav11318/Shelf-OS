import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

// Icon geometry adapted from Lucide (https://lucide.dev, ISC License).
// Rendered as structured data (no innerHTML) so nothing bypasses Angular's sanitizer.
type Shape = { t: 'path'; d: string } | { t: 'circle'; cx: number; cy: number; r: number } |
  { t: 'rect'; x: number; y: number; w: number; h: number; rx: number } |
  { t: 'line'; x1: number; y1: number; x2: number; y2: number } | { t: 'polyline'; points: string };

const p = (d: string): Shape => ({ t: 'path', d });
const ICONS: Record<string, Shape[]> = {
  search: [{ t: 'circle', cx: 11, cy: 11, r: 8 }, p('m21 21-4.3-4.3')],
  x: [p('M18 6 6 18'), p('m6 6 12 12')],
  menu: [p('M4 6h16'), p('M4 12h16'), p('M4 18h16')],
  plus: [p('M5 12h14'), p('M12 5v14')],
  'chevron-left': [p('m15 18-6-6 6-6')],
  'chevron-right': [p('m9 18 6-6-6-6')],
  'arrow-left': [p('m12 19-7-7 7-7'), p('M19 12H5')],
  'log-out': [p('M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'), { t: 'polyline', points: '16 17 21 12 16 7' }, p('M21 12H9')],
  'book-open': [p('M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z'), p('M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z')],
  dashboard: [
    { t: 'rect', x: 3, y: 3, w: 7, h: 9, rx: 1 }, { t: 'rect', x: 14, y: 3, w: 7, h: 5, rx: 1 },
    { t: 'rect', x: 14, y: 12, w: 7, h: 9, rx: 1 }, { t: 'rect', x: 3, y: 16, w: 7, h: 5, rx: 1 }
  ],
  library: [p('m16 6 4 14'), p('M12 6v14'), p('M8 8v12'), p('M4 4v16')],
  list: [p('M8 6h13'), p('M8 12h13'), p('M8 18h13'), p('M3 6h.01'), p('M3 12h.01'), p('M3 18h.01')],
  history: [p('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8'), p('M3 3v5h5'), p('M12 7v5l4 2')],
  pencil: [p('M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z'), p('m15 5 4 4')],
  archive: [{ t: 'rect', x: 2, y: 3, w: 20, h: 5, rx: 1 }, p('M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8'), p('M10 12h4')],
  undo: [p('M9 14 4 9l5-5'), p('M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11')],
  clock: [{ t: 'circle', cx: 12, cy: 12, r: 10 }, { t: 'polyline', points: '12 6 12 12 16 14' }],
  alert: [p('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3'), p('M12 9v4'), p('M12 17h.01')],
  check: [p('M22 11.08V12a10 10 0 1 1-5.93-9.14'), p('m9 11 3 3L22 4')],
  mail: [{ t: 'rect', x: 2, y: 4, w: 20, h: 16, rx: 2 }, p('m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7')],
  users: [p('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2'), { t: 'circle', cx: 9, cy: 7, r: 4 }, p('M22 21v-2a4 4 0 0 0-3-3.87'), p('M16 3.13a4 4 0 0 1 0 7.75')],
  info: [{ t: 'circle', cx: 12, cy: 12, r: 10 }, p('M12 16v-4'), p('M12 8h.01')],
  refresh: [p('M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8'), p('M21 3v5h-5'), p('M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16'), p('M8 16H3v5')]
};

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'icon', 'aria-hidden': 'true' },
  template: `
    <svg xmlns="http://www.w3.org/2000/svg" [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24"
         fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">
      @for (s of shapes(); track $index) {
        @switch (s.t) {
          @case ('path') { <svg:path [attr.d]="$any(s).d" /> }
          @case ('circle') { <svg:circle [attr.cx]="$any(s).cx" [attr.cy]="$any(s).cy" [attr.r]="$any(s).r" /> }
          @case ('rect') { <svg:rect [attr.x]="$any(s).x" [attr.y]="$any(s).y" [attr.width]="$any(s).w" [attr.height]="$any(s).h" [attr.rx]="$any(s).rx" /> }
          @case ('line') { <svg:line [attr.x1]="$any(s).x1" [attr.y1]="$any(s).y1" [attr.x2]="$any(s).x2" [attr.y2]="$any(s).y2" /> }
          @case ('polyline') { <svg:polyline [attr.points]="$any(s).points" /> }
        }
      }
    </svg>
  `,
  styles: `:host { display: inline-flex; line-height: 0; flex-shrink: 0; }`
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input(18);
  protected readonly shapes = computed(() => ICONS[this.name()] ?? []);
}
