'use client';
import { useEffect } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { X } from 'lucide-react';
import { DURATION, EASE } from '../lib/motion';

// Единый каркас всех модалок приложения (framer-motion).
//
// Свой, а не daisyUI .modal/.modal-box: у .modal-box собственный padding
// (из-за него разделители под заголовком не доходили до краёв окна, а
// сверху был двойной отступ) и собственные CSS-переходы, которые
// приходилось отключать отдельным правилом.
//
// Анимация: затемнение фона и окно анимируются раздельно. Раньше
// прозрачность меняли и у всего диалога, и у окна внутри него — две
// прозрачности перемножались, и на середине открытия/закрытия окно было
// почти прозрачным, сквозь него читалась страница.
//
// Пока окно доигрывает закрытие, слой не принимает клики (useIsPresent) —
// иначе клик по кнопке на странице в эти ~200 мс попадал в уходящий фон.

type ModalSize = 'sm' | 'md' | 'lg' | 'xl';
const SIZE_CLASS: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-4xl',
};


// Страница под открытой модалкой не прокручивается (раньше это делал
// daisyUI через .modal-open). Счётчик — модалки бывают вложенными
// (подтверждение поверх "Автокоррекций").
let scrollLockCount = 0;
function useScrollLock() {
  useEffect(() => {
    scrollLockCount += 1;
    if (scrollLockCount === 1) document.documentElement.style.overflow = 'hidden';
    return () => {
      scrollLockCount -= 1;
      if (scrollLockCount === 0) document.documentElement.style.overflow = '';
    };
  }, []);
}

export default function AnimatedModal({
  open,
  onClose,
  onKeyDown,
  size = 'md',
  className = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  size?: ModalSize;
  className?: string;
  children: ReactNode;
}) {
  return (
    <AnimatePresence>
      {open && (
        <ModalLayer onClose={onClose} onKeyDown={onKeyDown} size={size} className={className}>
          {children}
        </ModalLayer>
      )}
    </AnimatePresence>
  );
}

function ModalLayer({
  onClose,
  onKeyDown,
  size,
  className,
  children,
}: {
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  size: ModalSize;
  className: string;
  children: ReactNode;
}) {
  const isPresent = useIsPresent();
  useScrollLock();
  return (
    <div
      role="dialog"
      aria-modal="true"
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[999] grid place-items-center p-2 sm:p-4"
      style={{ pointerEvents: isPresent ? 'auto' : 'none' }}
    >
      <motion.div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 bg-black/60"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: DURATION.base, ease: EASE }}
      />
      <motion.div
        className={`relative w-full ${SIZE_CLASS[size]} max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden bg-zinc-900 border border-white/10 shadow-2xl rounded-2xl sm:rounded-3xl text-white ${className}`}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 4 }}
        transition={{ duration: DURATION.base, ease: EASE }}
      >
        {children}
      </motion.div>
    </div>
  );
}

// Шапка: заголовок, необязательные действия справа и кнопка закрытия.
// Разделитель — на всю ширину окна.
export function ModalHeader({
  title,
  subtitle,
  actions,
  onClose,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 px-4 sm:px-5 py-4 border-b border-white/10 shrink-0">
      <div className="flex-1 min-w-0">
        <h2 className="text-base font-semibold text-white truncate">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть"
          className="w-8 h-8 -mr-2 shrink-0 flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export function ModalBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`px-4 sm:px-5 py-4 overflow-y-auto ${className}`}>{children}</div>;
}

// Нижний ряд кнопок — справа, главная кнопка последней.
export function ModalFooter({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3 border-t border-white/10 shrink-0 ${className}`}>
      {children}
    </div>
  );
}

type ModalButtonVariant = 'primary' | 'secondary' | 'danger';
const BUTTON_VARIANT_CLASS: Record<ModalButtonVariant, string> = {
  primary: 'bg-amber-400 text-zinc-950 hover:bg-amber-300',
  secondary: 'bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white',
  danger: 'bg-red-500 text-white hover:bg-red-400',
};

// Кнопки модалок — главные кнопки приложения (h-9, rounded-xl): главная залита акцентом, опасная — красным сразу, а не
// только при наведении.
export function ModalButton({
  variant = 'secondary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ModalButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={`h-9 px-4 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl text-sm font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${BUTTON_VARIANT_CLASS[variant]} ${className}`}
    />
  );
}

// ====================== Общий стиль окон и попапов ======================
// Эталон — окно «Автокоррекции» (pages/filler.tsx, AbbreviationEditor) и
// выпадающий список вариантов при вводе сокращения. Строка — 32px,
// скругление rounded-xl, без рамок; подписи полей — только где без них
// непонятно; «добавить» — текстовой строкой в конце списка, без «+».
//
// Правила для всего приложения:
// - размеры: 32px (h-8) — поля, строки, кнопки панелей; 36px (h-9) — главные
//   кнопки окон и форм. Скругление по размеру: 32–36px — rounded-xl,
//   24–28px (кнопки-иконки, плашки названий) — rounded-lg, мельче — rounded-md;
//   окна и карточки — rounded-2xl/3xl;
// - цвет: янтарный — выбранное значение (включённая функция, выбранный
//   вариант) и главная кнопка; серый bg-white/10 — то, что открыто или под
//   курсором/фокусом. Исключение — заголовки разделов протокола;
// - удаление: × при наведении — строки списков; корзина — поля и разделы
//   протокола, карточки групп; текстовая «Удалить» — в нижней панели окна;
// - шрифт: 14px (text-sm) и 12px (text-xs), без заглавных с разрядкой
//   (кроме переключателя «ЗАГЛАВНЫЕ» для названий полей);
// - наведение: кнопки — bg-white/10, строки на подложке — bg-white/5;
// - иконки lucide — толщина линии по умолчанию (2);
// - отступы окна — px-4 sm:px-5.

// Поле ввода: без рамки, мягкий фон, в фокусе — как выделенная строка.
export const MODAL_INPUT_CLASS =
  'w-full h-8 px-3 rounded-xl border-0 bg-white/[0.06] hover:bg-white/[0.08] focus:bg-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none transition-colors';

// Подложка списка и его строки (выбранная — bg-white/10, полужирная).
export const LIST_PANEL_CLASS = 'rounded-xl bg-white/[0.04] p-1';
export const listRowClass = (active = false) =>
  `w-full min-h-8 px-3 py-1.5 flex items-center gap-2 rounded-xl text-left text-sm leading-5 transition-colors ${
    active ? 'bg-white/10 text-white font-medium' : 'text-zinc-300 hover:bg-white/5 hover:text-white'
  }`;
// «Добавить …» — последней строкой списка.
export const ADD_ROW_CLASS =
  'w-full h-8 px-3 rounded-xl text-left text-sm text-zinc-500 hover:bg-white/10 hover:text-white transition-colors cursor-pointer';
// Кнопка действия строки (× удалить), видна при наведении на строку
// с классом group/row.
export const ROW_ACTION_CLASS =
  'w-6 h-6 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100 hover:text-red-400 hover:bg-white/10 transition-[opacity,color,background-color] cursor-pointer';

// Переключатели-«чипы» (модальность, сторона).
export const chipClass = (active: boolean) =>
  `h-8 px-3 inline-flex items-center rounded-xl text-sm transition-colors cursor-pointer ${
    active ? 'bg-amber-400/10 text-amber-400 font-medium' : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.08] hover:text-white'
  }`;

// Всплывающие списки и меню — как выбор варианта сокращения.
export const POPOVER_CLASS = 'rounded-xl bg-zinc-900/90 backdrop-blur-md shadow-xl p-1';
export const popoverRowClass = (highlight = false) =>
  `w-full flex items-center gap-2 rounded-xl px-3 py-[6px] text-left text-sm cursor-pointer transition-colors ${
    highlight ? 'bg-white/10' : 'hover:bg-white/10'
  }`;
