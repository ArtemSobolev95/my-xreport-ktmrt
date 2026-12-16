import type { FocusEventHandler } from 'react';

// Редактируемое название поля — серая плашка в строке поля (страница
// заполнения и конструктор). Ширина — по тексту, но не больше колонки
// названия (её ограничивает родитель); длинное название переносится на
// следующие строки, а не обрезается.
//
// Как это устроено: textarea и невидимая копия текста лежат в одной ячейке
// inline-grid — размер ячейки задаёт копия (те же шрифт и отступы), поле
// растягивается по ней. Без измерений текста в JS.

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  uppercase?: boolean;
  // Цвета плашки (фон, текст, кольцо) — например, подсветка
  // незаполненного обязательного поля.
  toneClass?: string;
  tabIndex?: number;
  customFocus?: boolean;
  onFocus?: FocusEventHandler<HTMLTextAreaElement>;
  onBlur?: FocusEventHandler<HTMLTextAreaElement>;
}

const TEXT_CLASS = 'col-start-1 row-start-1 px-2 py-0.5 text-sm font-medium leading-5 whitespace-pre-wrap break-words';

export default function LabelChip({
  value, onChange, placeholder = 'Название поля', uppercase, toneClass = 'bg-white/10 text-white focus-within:bg-white/15', tabIndex, customFocus, onFocus, onBlur,
}: Props) {
  const caseClass = uppercase ? 'uppercase tracking-wide' : '';
  return (
    <div className={`inline-grid min-w-0 max-w-full rounded-md transition-colors ${toneClass}`}>
      {/* Копия текста задаёт размер; пробел в конце — место под курсор. */}
      <span aria-hidden="true" className={`${TEXT_CLASS} ${caseClass} invisible`}>
        {(value || placeholder) + ' '}
      </span>
      <textarea
        // cols=1: своя ширина textarea по умолчанию (20 символов) не должна
        // растягивать плашку — ширину задаёт копия текста.
        rows={1}
        cols={1}
        value={value}
        // Название — одна строка: перенос строки не вводится (Enter —
        // закончить правку), вставленные переводы строк — пробелами.
        onChange={e => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
        onFocus={onFocus}
        onBlur={onBlur}
        tabIndex={tabIndex}
        data-custom-focus={customFocus || undefined}
        placeholder={placeholder}
        spellCheck={false}
        className={`${TEXT_CLASS} ${caseClass} w-full min-w-0 resize-none overflow-hidden bg-transparent text-inherit placeholder:text-zinc-500 focus:outline-none`}
      />
    </div>
  );
}
