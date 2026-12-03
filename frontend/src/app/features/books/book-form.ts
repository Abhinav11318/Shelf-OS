import { ChangeDetectionStrategy, Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiError, ApiService } from '../../core/api.service';
import type { Book, BookInput } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';

/** Create/edit side panel for librarians (FR-08). Server re-validates everything. */
@Component({
  selector: 'app-book-form',
  imports: [ReactiveFormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="sheet" aria-labelledby="book-form-title" (close)="onClose()">
      <form [formGroup]="form" (ngSubmit)="save()" novalidate>
        <header class="sheet__head">
          <h2 id="book-form-title">{{ editing() ? 'Edit book' : 'Add book' }}</h2>
          <button type="button" class="btn btn--ghost btn--icon" aria-label="Close" (click)="dlg.close()"><app-icon name="x" /></button>
        </header>
        <div class="sheet__body">
          @if (serverError()) { <div class="alert alert--error" role="alert"><app-icon name="alert" [size]="16" />{{ serverError() }}</div> }
          <div class="field">
            <label for="bf-title">Title *</label>
            <input id="bf-title" class="input" formControlName="title" maxlength="300" [attr.aria-invalid]="invalid('title')" aria-describedby="bf-title-err" />
            @if (invalid('title')) { <span id="bf-title-err" class="field-error">Title is required.</span> }
          </div>
          <div class="field">
            <label for="bf-author">Author *</label>
            <input id="bf-author" class="input" formControlName="author" maxlength="200" [attr.aria-invalid]="invalid('author')" aria-describedby="bf-author-err" />
            @if (invalid('author')) { <span id="bf-author-err" class="field-error">Author is required.</span> }
          </div>
          <div class="two">
            <div class="field">
              <label for="bf-copies">Total copies *</label>
              <input id="bf-copies" class="input" type="number" min="0" step="1" inputmode="numeric" formControlName="totalCopies"
                     [attr.aria-invalid]="invalid('totalCopies')" aria-describedby="bf-copies-hint" />
              <span id="bf-copies-hint" class="muted small">
                @if (invalid('totalCopies')) { <span class="field-error">Enter a whole number of 0 or more.</span> }
                @else if (editing(); as b) { {{ b.activeLoans }} currently on loan; cannot go below that. }
              </span>
            </div>
            <div class="field">
              <label for="bf-year">Year</label>
              <input id="bf-year" class="input" type="number" min="1000" max="2100" step="1" formControlName="publishedYear" [attr.aria-invalid]="invalid('publishedYear')" />
            </div>
          </div>
          <div class="two">
            <div class="field"><label for="bf-cat">Category</label><input id="bf-cat" class="input" formControlName="category" maxlength="100" /></div>
            <div class="field"><label for="bf-shelf">Shelf location</label><input id="bf-shelf" class="input" formControlName="shelfLocation" maxlength="50" /></div>
          </div>
          <div class="two">
            <div class="field"><label for="bf-isbn">ISBN</label><input id="bf-isbn" class="input" formControlName="isbn" maxlength="17" [attr.aria-invalid]="invalid('isbn')" />
              @if (invalid('isbn')) { <span class="field-error">10–17 digits, X or hyphens.</span> }</div>
            <div class="field"><label for="bf-pub">Publisher</label><input id="bf-pub" class="input" formControlName="publisher" maxlength="200" /></div>
          </div>
          <div class="field">
            <label for="bf-cover">Cover image URL</label>
            <input id="bf-cover" class="input" formControlName="coverUrl" maxlength="1000" placeholder="/covers/example.webp" aria-describedby="bf-cover-hint" />
            <span id="bf-cover-hint" class="muted small">Optional. Use an approved image location; a neutral cover is shown otherwise.</span>
          </div>
          <div class="field"><label for="bf-desc">Description</label><textarea id="bf-desc" class="input" formControlName="description" maxlength="5000"></textarea></div>
        </div>
        <footer class="sheet__foot">
          <button type="button" class="btn btn--secondary" (click)="dlg.close()">Cancel</button>
          <button type="submit" class="btn" [disabled]="saving()">{{ saving() ? 'Saving…' : editing() ? 'Save changes' : 'Add book' }}</button>
        </footer>
      </form>
    </dialog>
  `,
  styles: `
    .sheet { margin: 0 0 0 auto; height: 100vh; max-height: 100vh; width: min(480px, 100vw); padding: 0; border: 0; border-left: 1px solid var(--c-border); color: var(--c-ink); }
    .sheet::backdrop { background: rgba(24,39,51,0.35); }
    form { display: flex; flex-direction: column; height: 100%; }
    .sheet__head, .sheet__foot { display: flex; align-items: center; justify-content: space-between; gap: var(--s2); padding: var(--s3); border-bottom: 1px solid var(--c-border); }
    .sheet__foot { border-bottom: 0; border-top: 1px solid var(--c-border); justify-content: flex-end; }
    .sheet__body { flex: 1; overflow: auto; padding: var(--s3); display: grid; gap: var(--s3); align-content: start; }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); }
    @media (max-width: 420px) { .two { grid-template-columns: 1fr; } }
  `
})
export class BookForm {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  readonly saved = output<Book>();

  protected readonly editing = signal<Book | null>(null);
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  private submitted = false;

  protected readonly form = this.fb.group({
    title: ['', [Validators.required, Validators.maxLength(300), Validators.pattern(/\S/)]],
    author: ['', [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)]],
    totalCopies: [1 as number | null, [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)]],
    publishedYear: [null as number | null, [Validators.min(1000), Validators.max(2100)]],
    category: [''],
    shelfLocation: [''],
    isbn: ['', [Validators.pattern(/^[0-9Xx-]{10,17}$/)]],
    publisher: [''],
    coverUrl: [''],
    description: ['']
  });

  open(book: Book | null = null): void {
    this.editing.set(book);
    this.serverError.set(null);
    this.submitted = false;
    this.form.reset({
      title: book?.title ?? '', author: book?.author ?? '', totalCopies: book?.totalCopies ?? 1,
      publishedYear: book?.publishedYear ?? null, category: book?.category ?? '', shelfLocation: book?.shelfLocation ?? '',
      isbn: book?.isbn ?? '', publisher: book?.publisher ?? '', coverUrl: book?.coverUrl ?? '', description: book?.description ?? ''
    });
    this.dlg().nativeElement.showModal();
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted);
  }

  protected async save(): Promise<void> {
    this.submitted = true;
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;
    const v = this.form.getRawValue();
    const nul = (s: string) => (s.trim() === '' ? null : s.trim());
    const input: BookInput = {
      title: v.title.trim(), author: v.author.trim(), totalCopies: Number(v.totalCopies),
      publishedYear: v.publishedYear === null || (v.publishedYear as unknown) === '' ? null : Number(v.publishedYear),
      category: nul(v.category), shelfLocation: nul(v.shelfLocation), isbn: nul(v.isbn), publisher: nul(v.publisher),
      coverUrl: nul(v.coverUrl), description: nul(v.description)
    };
    this.saving.set(true);
    this.serverError.set(null);
    try {
      const current = this.editing();
      const { data } = current ? await this.api.updateBook(current.id, input) : await this.api.createBook(input);
      this.notify.success(current ? 'Book updated.' : 'Book added.');
      this.saved.emit(data);
      this.dlg().nativeElement.close();
    } catch (err) {
      const e = err as ApiError;
      const fields = e.fieldErrors.map((f) => `${f.path}: ${f.message}`).join('; ');
      this.serverError.set(fields ? `${e.message} ${fields}` : e.message);
    } finally {
      this.saving.set(false);
    }
  }

  protected onClose(): void {
    this.editing.set(null);
  }
}
