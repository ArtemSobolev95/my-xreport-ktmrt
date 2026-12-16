import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, ChevronLeft, X } from 'lucide-react';
import { MODAL_INPUT_CLASS, ModalButton } from './AnimatedModal';
import CollapseRow from './CollapseRow';
import { COLLAPSE, DURATION, EASE, FADE } from '../lib/motion';
import { cleanPhrase, joinPhrases, splitPhrases } from '../lib/abbreviationVariants';

// Редактор одного сокращения — правая панель окна «Автокоррекции»
// (pages/filler.tsx). Новое и существующее сокращение — одна форма:
// сокращение, группа и фраза. «Добавить вариант» добавляет ещё одну фразу — тогда
// при вводе сокращения в протоколе появится выбор между ними. Общее
// начало вариантов при сохранении выносится само (lib/abbreviationVariants.ts).
//
// Клавиатура во фразе: Enter — новый вариант ниже, Backspace в пустом —
// удалить его. Ctrl/⌘+Enter — сохранить, Esc — отменить правки.

export interface AbbreviationDraft { key: string; full: string; category: string }

interface Props {
  // null — новое сокращение.
  abbrKey: string | null;
  full: string;
  category: string;
  categories: string[];
  // Уже существующее сокращение с таким именем (без учёта регистра).
  findDuplicate: (key: string) => string | undefined;
  onSave: (draft: AbbreviationDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

interface Row { id: number; text: string }

const LABEL_CLASS = 'block mb-1.5 text-xs text-zinc-500';

export default function AbbreviationEditor({
  abbrKey, full, category, categories, findDuplicate, onSave, onDelete, onClose, onDirtyChange,
}: Props) {
  const initialPhrases = useMemo(() => splitPhrases(full), [full]);
  const nextIdRef = useRef(initialPhrases.length);
  const [key, setKey] = useState(abbrKey || '');
  const [group, setGroup] = useState(category);
  const [rows, setRows] = useState<Row[]>(() => initialPhrases.map((text, id) => ({ id, text })));
  const keyRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<number, HTMLTextAreaElement>());
  const pendingFocusRef = useRef<number | null>(null);

  // Новое — курсор сразу в поле сокращения.
  useEffect(() => { if (abbrKey === null) keyRef.current?.focus(); }, [abbrKey]);

  // Фокус в добавленную строку — после того, как она появилась в DOM.
  useEffect(() => {
    const id = pendingFocusRef.current;
    if (id === null) return;
    pendingFocusRef.current = null;
    rowRefs.current.get(id)?.focus();
  }, [rows]);

  const composed = joinPhrases(rows.map(r => r.text));
  const trimmedKey = key.trim();
  const duplicate = trimmedKey ? findDuplicate(trimmedKey) : undefined;
  const duplicateOther = duplicate && duplicate !== abbrKey ? duplicate : undefined;
  const keyHasSpace = /\s/.test(trimmedKey);
  const keyError = keyHasSpace ? 'Сокращение — одно слово, без пробелов.' : duplicateOther ? `«${duplicateOther}» уже есть.` : '';
  // Сравнение с исходной фразой, собранной тем же способом: просто открыть
  // сокращение — не правка.
  const baseline = useMemo(() => joinPhrases(initialPhrases), [initialPhrases]);
  const dirty = trimmedKey !== (abbrKey || '') || composed !== baseline || group !== category;
  const valid = !!trimmedKey && !keyError && !!composed;

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  const save = () => {
    if (!valid || !dirty) return;
    onSave({ key: trimmedKey, full: composed, category: group });
  };

  const onFormKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
      return;
    }
    if (e.key === 'Escape' && (dirty || abbrKey === null)) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const addRow = (after?: number) => {
    const id = nextIdRef.current++;
    pendingFocusRef.current = id;
    setRows(prev => {
      const at = after === undefined ? prev.length : prev.findIndex(r => r.id === after) + 1;
      return [...prev.slice(0, at), { id, text: '' }, ...prev.slice(at)];
    });
  };
  const removeRow = (id: number, focusPrev = false) => {
    if (focusPrev) {
      const i = rows.findIndex(r => r.id === id);
      const prev = rows[i - 1] ?? rows[i + 1];
      if (prev) pendingFocusRef.current = prev.id;
    }
    setRows(prev => prev.filter(r => r.id !== id));
  };

  return (
    <div className="h-full flex flex-col" onKeyDown={onFormKeyDown}>
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {/* На телефоне панель — вместо списка: назад к нему. */}
        <button type="button" onClick={onClose} className="sm:hidden -ml-1 -mt-1 mb-3 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-white cursor-pointer">
          <ChevronLeft className="w-4 h-4" />
          Назад
        </button>

        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <label className={LABEL_CLASS} htmlFor="abbr-key">Сокращение</label>
            <input
              id="abbr-key"
              ref={keyRef}
              type="text"
              value={key}
              onChange={e => setKey(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!keyError}
              className={`${MODAL_INPUT_CLASS} h-9 font-medium ${keyError ? 'border-red-400/60! focus:border-red-400/80!' : ''}`}
            />
          </div>
          <div className="w-40 max-w-[45%] shrink-0">
            <span className={LABEL_CLASS}>Группа</span>
            <GroupSelect value={group} options={categories} onChange={setGroup} />
          </div>
        </div>
        <AnimatePresence initial={false}>
          {keyError && (
            <motion.p key="err" role="alert" {...COLLAPSE} className="text-xs text-red-400">
              <span className="block pt-1.5">{keyError}</span>
            </motion.p>
          )}
        </AnimatePresence>

        <div className="mt-4">
          <span className={LABEL_CLASS}>{rows.length > 1 ? 'Варианты' : 'Фраза'}</span>
          <AnimatePresence initial={false}>
            {rows.map(row => (
              <CollapseRow key={row.id}>
                <div className="pb-2">
                  <PhraseInput
                    value={row.text}
                    inputRef={el => { if (el) rowRefs.current.set(row.id, el); else rowRefs.current.delete(row.id); }}
                    onChange={text => setRows(prev => prev.map(r => (r.id === row.id ? { ...r, text: cleanPhrase(text) } : r)))}
                    onEnter={() => addRow(row.id)}
                    onBackspaceEmpty={rows.length > 1 ? () => removeRow(row.id, true) : undefined}
                    onRemove={rows.length > 1 ? () => removeRow(row.id) : undefined}
                  />
                </div>
              </CollapseRow>
            ))}
          </AnimatePresence>
          <button
            type="button"
            onClick={() => addRow()}
            className="inline-flex items-center gap-1 h-7 px-1 -ml-1 rounded-md text-xs text-zinc-500 hover:text-white transition-colors cursor-pointer"
          >
            Добавить вариант
          </button>
        </div>
      </div>

      <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-t border-white/10">
        {onDelete && <ModalButton onClick={onDelete}>Удалить</ModalButton>}
        <span className="flex-1" />
        <AnimatePresence initial={false}>
          {(dirty || abbrKey === null) && (
            <motion.div key="cancel" {...FADE}>
              <ModalButton onClick={onClose}>Отмена</ModalButton>
            </motion.div>
          )}
        </AnimatePresence>
        <ModalButton variant="primary" onClick={save} disabled={!valid || !dirty}>
          {abbrKey === null ? 'Добавить' : 'Сохранить'}
        </ModalButton>
      </div>
    </div>
  );
}

// Фраза — поле, растущее по тексту; × — удалить вариант (когда их больше
// одного).
function PhraseInput({ value, inputRef, onChange, onEnter, onBackspaceEmpty, onRemove }: {
  value: string;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (text: string) => void;
  onEnter: () => void;
  onBackspaceEmpty?: () => void;
  onRemove?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <div className="group/phrase relative">
      <textarea
        ref={el => { ref.current = el; inputRef(el); }}
        rows={1}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); onEnter(); }
          if (e.key === 'Backspace' && !value && onBackspaceEmpty) { e.preventDefault(); onBackspaceEmpty(); }
        }}
        className={`${MODAL_INPUT_CLASS} h-auto py-2 leading-relaxed resize-none overflow-hidden ${onRemove ? 'pr-9' : ''}`}
      />
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Удалить вариант"
          className="absolute right-1.5 top-1.5 w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 opacity-0 group-hover/phrase:opacity-100 group-focus-within/phrase:opacity-100 pointer-coarse:opacity-100 hover:text-red-400 hover:bg-white/10 transition-[opacity,color,background-color] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// Выбор группы — в стиле полей окна, со своим выпадающим списком (не
// системным). Список по ширине поля, длинные названия — с многоточием.
function GroupSelect({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const items = options.includes(value) ? options : [value, ...options];
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const openList = () => { setHighlight(Math.max(0, items.indexOf(value))); setOpen(true); };
  const choose = (i: number) => { if (items[i] !== undefined) onChange(items[i]); setOpen(false); };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight(h => Math.min(items.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight(h => Math.max(0, h - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(highlight); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={value}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        className={`w-full h-9 pl-3 pr-8 relative rounded-xl border text-left text-sm truncate transition-colors cursor-pointer focus:outline-none ${
          open ? 'border-white/20 bg-white/10 text-white' : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 focus:border-white/20'
        }`}
      >
        {value}
        <ChevronDown className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DURATION.fast, ease: EASE }}
            onMouseDown={e => e.preventDefault()}
            className="absolute right-0 top-full mt-1 z-40 w-full max-h-56 overflow-y-auto rounded-xl bg-zinc-900 border border-white/10 shadow-2xl p-1"
          >
            {items.map((opt, i) => (
              <li
                key={opt}
                role="option"
                aria-selected={opt === value}
                title={opt}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => choose(i)}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm cursor-pointer ${i === highlight ? 'bg-white/10' : ''} ${opt === value ? 'text-amber-400' : 'text-zinc-200'}`}
              >
                <span className="flex-1 min-w-0 truncate">{opt}</span>
                {opt === value && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
