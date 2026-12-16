import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { AnimatePresence } from 'framer-motion';
import { ChevronLeft, GripVertical, Minus, Plus, Trash2 } from 'lucide-react';
import { MODAL_INPUT_CLASS, ModalButton } from './AnimatedModal';
import SelectPill from './SelectPill';
import CollapseRow from './CollapseRow';
import { cleanPhraseText, cleanVariant, composeVariants, parseVariants } from '../lib/abbreviationVariants';
import { randomId } from '../lib/randomId';

// Редактор одного сокращения — правая панель окна «Автокоррекции»
// (pages/filler.tsx). Новое и существующее сокращение редактируются одной и
// той же формой; сохраняется кнопкой «Сохранить» или Ctrl/⌘+Enter.
//
// Варианты — списком полей (добавить, удалить, перетащить), формат
// «текст{а|б}» собирается сам (lib/abbreviationVariants.ts). В поле
// варианта Enter — следующий вариант, Backspace в пустом — удалить его.

export interface AbbreviationDraft { key: string; full: string; category: string }

interface Props {
  // null — новое сокращение.
  abbrKey: string | null;
  full: string;
  category: string;
  usage: number;
  categories: string[];
  // Уже существующее сокращение с таким именем (без учёта регистра).
  findDuplicate: (key: string) => string | undefined;
  onSave: (draft: AbbreviationDraft) => void;
  onDelete?: () => void;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

type Variant = { id: string; text: string };

const LABEL_CLASS = 'block mb-1.5 text-xs text-zinc-500';

export default function AbbreviationEditor({
  abbrKey, full, category, usage, categories, findDuplicate, onSave, onDelete, onClose, onDirtyChange,
}: Props) {
  const initial = useMemo(() => {
    const parsed = parseVariants(full);
    return {
      text: parsed ? parsed.prefix : full,
      variants: (parsed?.variants || []).map(text => ({ id: randomId(), text })),
    };
  }, [full]);

  const [key, setKey] = useState(abbrKey || '');
  const [group, setGroup] = useState(category);
  const [text, setText] = useState(initial.text);
  const [variants, setVariants] = useState<Variant[]>(initial.variants);
  const variantRefs = useRef(new Map<string, HTMLInputElement>());
  // Вариант, в который поставить курсор после ближайшего изменения списка.
  const pendingFocusRef = useRef<string | null>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  // Новое — курсор сразу в поле сокращения.
  useEffect(() => { if (abbrKey === null) keyRef.current?.focus(); }, [abbrKey]);

  // Курсор — в добавленный вариант (или в предыдущий после удаления).
  useEffect(() => {
    if (!pendingFocusRef.current) return;
    variantRefs.current.get(pendingFocusRef.current)?.focus();
    pendingFocusRef.current = null;
  }, [variants]);

  // Высота текста — по содержимому.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);

  const trimmedKey = key.trim();
  const composed = composeVariants(text, variants.map(v => v.text));
  const duplicate = trimmedKey ? findDuplicate(trimmedKey) : undefined;
  const duplicateOther = duplicate && duplicate !== abbrKey ? duplicate : undefined;
  const keyHasSpace = /\s/.test(trimmedKey);
  const dirty = trimmedKey !== (abbrKey || '') || composed !== full || group !== category;
  const valid = !!trimmedKey && !keyHasSpace && !duplicateOther && !!composed;

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  const save = () => {
    if (!valid || !dirty) return;
    onSave({ key: trimmedKey, full: composed, category: group });
  };

  // Ctrl/⌘+Enter — сохранить; Esc — отменить правки (или закрыть новое).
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

  const addVariant = (after?: string) => {
    const v = { id: randomId(), text: '' };
    // Первый вариант к тексту без пробела в конце — пробел, иначе
    // «Печень» + «увеличена» слиплось бы.
    if (variants.length === 0 && text.trim() && !/\s$/.test(text)) setText(`${text} `);
    setVariants(prev => {
      if (!after) return [...prev, v];
      const i = prev.findIndex(x => x.id === after);
      return [...prev.slice(0, i + 1), v, ...prev.slice(i + 1)];
    });
    pendingFocusRef.current = v.id;
  };
  const removeVariant = (id: string, focusPrev = false) => {
    const i = variants.findIndex(x => x.id === id);
    if (focusPrev && i > 0) pendingFocusRef.current = variants[i - 1].id;
    setVariants(prev => prev.filter(x => x.id !== id));
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setVariants(prev => arrayMove(prev, prev.findIndex(v => v.id === active.id), prev.findIndex(v => v.id === over.id)));
  };

  const filledVariants = variants.map(v => cleanVariant(v.text)).filter(Boolean);
  const previewText = cleanPhraseText(text);

  return (
    <div className="h-full flex flex-col" onKeyDown={onFormKeyDown}>
      <div className="shrink-0 flex items-center gap-2 px-4 pt-4 pb-2">
        {/* На телефоне панель — поверх списка: назад к нему. */}
        <button type="button" onClick={onClose} aria-label="К списку" className="sm:hidden -ml-1.5 w-7 h-7 flex items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer">
          <ChevronLeft className="w-4 h-4" />
        </button>
        <h3 className="flex-1 min-w-0 truncate text-sm font-semibold text-white">
          {abbrKey === null ? 'Новое сокращение' : abbrKey}
        </h3>
        {abbrKey !== null && (
          <span className="shrink-0 text-xs text-zinc-500 tabular-nums">
            использовано: {usage}
          </span>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
          <div>
            <label className={LABEL_CLASS} htmlFor="abbr-key">Сокращение</label>
            <input
              id="abbr-key"
              ref={keyRef}
              type="text"
              value={key}
              onChange={e => setKey(e.target.value)}
              placeholder="например, пч"
              autoComplete="off"
              aria-invalid={!!duplicateOther || keyHasSpace}
              className={`${MODAL_INPUT_CLASS} font-medium ${duplicateOther || keyHasSpace ? 'border-red-400/60! focus:border-red-400/80!' : ''}`}
            />
          </div>
          <div>
            <span className={LABEL_CLASS}>Группа</span>
            <div className="h-10 flex items-center">
              <SelectPill value={group} options={categories} onChange={v => { if (v) setGroup(v); }} placeholder="без группы" />
            </div>
          </div>
        </div>
        {(duplicateOther || keyHasSpace) && (
          <p role="alert" className="-mt-2 text-xs text-red-400">
            {keyHasSpace ? 'Сокращение — одно слово, без пробелов.' : `«${duplicateOther}» уже есть — выберите другое имя.`}
          </p>
        )}

        <div>
          <label className={LABEL_CLASS} htmlFor="abbr-text">
            {variants.length ? 'Текст перед вариантом' : 'Фраза'}
          </label>
          <textarea
            id="abbr-text"
            ref={textRef}
            value={text}
            onChange={e => setText(cleanPhraseText(e.target.value))}
            rows={2}
            placeholder={variants.length ? 'например, Печень' : 'например, Печень не увеличена, контуры ровные'}
            className={`${MODAL_INPUT_CLASS} h-auto py-2.5 leading-relaxed resize-none`}
          />
        </div>

        <div>
          <span className={LABEL_CLASS}>Варианты — выбор при вводе</span>
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={onDragEnd}>
            <SortableContext items={variants.map(v => v.id)} strategy={verticalListSortingStrategy}>
              <AnimatePresence initial={false}>
                {variants.map((v, i) => (
                  <CollapseRow key={v.id}>
                    <div className="pb-1.5">
                      <VariantRow
                        id={v.id}
                        index={i}
                        value={v.text}
                        inputRef={el => { if (el) variantRefs.current.set(v.id, el); else variantRefs.current.delete(v.id); }}
                        onChange={t => setVariants(prev => prev.map(x => (x.id === v.id ? { ...x, text: t.replace(/[{}|]/g, '') } : x)))}
                        onEnter={() => addVariant(v.id)}
                        onRemove={(focusPrev) => removeVariant(v.id, focusPrev)}
                      />
                    </div>
                  </CollapseRow>
                ))}
              </AnimatePresence>
            </SortableContext>
          </DndContext>
          <button type="button" onClick={() => addVariant()} className="inline-flex items-center gap-1.5 h-8 px-2.5 -ml-2.5 rounded-lg text-sm text-zinc-400 hover:text-amber-400 hover:bg-white/5 transition-colors cursor-pointer">
            <Plus className="w-4 h-4" />
            Вариант
          </button>
        </div>

        {/* Что окажется в протоколе */}
        {(previewText.trim() || filledVariants.length > 0) && trimmedKey && (
          <div className="rounded-xl bg-white/[0.03] border border-white/10 px-3.5 py-2.5 text-sm">
            <div className="mb-1 text-xs text-zinc-500">При вводе «{trimmedKey}» и пробела</div>
            <div className="text-zinc-200 whitespace-pre-wrap break-words">
              {filledVariants.length > 1 ? (
                <>
                  {previewText.replace(/^\s+/, '')}
                  {filledVariants.map((v, i) => (
                    <span key={i} className={`inline-block mr-1 my-0.5 px-1.5 rounded-md ${i === 0 ? 'bg-amber-400/15 text-amber-400' : 'bg-white/10 text-zinc-300'}`}>{v}</span>
                  ))}
                </>
              ) : composed}
            </div>
            {filledVariants.length > 1 && <div className="mt-1 text-xs text-zinc-500">появится выбор из {filledVariants.length} вариантов</div>}
          </div>
        )}
      </div>

      <div className="shrink-0 flex items-center gap-2 px-4 py-3 border-t border-white/10">
        {onDelete && (
          <button type="button" onClick={onDelete} aria-label="Удалить сокращение" title="Удалить сокращение" className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-500 hover:text-red-400 hover:bg-white/10 transition-colors cursor-pointer">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
        <span className="flex-1" />
        {(dirty || abbrKey === null) && <ModalButton onClick={onClose}>Отмена</ModalButton>}
        <ModalButton variant="primary" onClick={save} disabled={!valid || !dirty}>
          {abbrKey === null ? 'Добавить' : 'Сохранить'}
        </ModalButton>
      </div>
    </div>
  );
}

function VariantRow({ id, index, value, inputRef, onChange, onEnter, onRemove }: {
  id: string;
  index: number;
  value: string;
  inputRef: (el: HTMLInputElement | null) => void;
  onChange: (text: string) => void;
  onEnter: () => void;
  onRemove: (focusPrev: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className="group/variant flex items-center gap-1.5"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label="Перетащить вариант"
        className="w-6 h-9 shrink-0 flex items-center justify-center rounded-md text-zinc-600 hover:text-zinc-300 cursor-grab active:cursor-grabbing touch-none"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); onEnter(); }
          if (e.key === 'Backspace' && !value) { e.preventDefault(); onRemove(true); }
        }}
        placeholder={`Вариант ${index + 1}`}
        className={`${MODAL_INPUT_CLASS} h-9`}
      />
      <button
        type="button"
        onClick={() => onRemove(false)}
        aria-label="Удалить вариант"
        className="w-8 h-9 shrink-0 flex items-center justify-center rounded-md text-zinc-500 hover:text-red-400 hover:bg-white/10 opacity-0 group-hover/variant:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100 transition-[color,opacity] cursor-pointer"
      >
        <Minus className="w-4 h-4" />
      </button>
    </div>
  );
}
