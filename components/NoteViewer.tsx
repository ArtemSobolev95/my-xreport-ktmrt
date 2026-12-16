import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ExternalLink, Maximize2, Minus, Plus, X } from 'lucide-react';
import { FADE } from '../lib/motion';

// Плавающее окно для заметок шаблона (страница заполнения): изображение или
// страница по ссылке — прямо на странице, без новой вкладки и без
// затемнения, так что можно заполнять протокол, глядя на схему.
//
// - Перетаскивается за шапку, размер — уголком справа снизу; положение и
//   размер запоминаются в этом браузере. На телефоне — во всю ширину.
// - Изображение: зум колесом / щипком / кнопками, двойной клик — ×2 или
//   обратно, перетаскивание увеличенного.
// - Ссылка — во встроенной рамке (iframe). Многие сайты запрещают
//   встраивание, а узнать это заранее нельзя, поэтому «Открыть в новой
//   вкладке» в шапке всегда. Зум — масштабом всей рамки.
// - Несколько заметок — переключение стрелками в шапке.

export interface NoteItem { text: string; url: string }

// Картинка: файл PocketBase (заметки-изображения загружаются в
// notes_images) или ссылка с расширением изображения.
export const isImageUrl = (url: string) =>
  /\/api\/files\//.test(url) || /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i.test(url);

const RECT_KEY = 'note_viewer_rect';
const MOBILE_QUERY = '(max-width: 639px)';
const MIN_W = 320;
const MIN_H = 240;
const MIN_SCALE = 1;
const MAX_SCALE = 8;
// Масштабы рамки сайта (кнопками).
const FRAME_SCALES = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

type Rect = { x: number; y: number; w: number; h: number };

const clampRect = (r: Rect): Rect => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(Math.max(r.w, MIN_W), vw - 16);
  const h = Math.min(Math.max(r.h, MIN_H), vh - 16);
  return {
    w,
    h,
    x: Math.min(Math.max(r.x, 8), vw - w - 8),
    y: Math.min(Math.max(r.y, 8), vh - h - 8),
  };
};

const defaultRect = (): Rect => {
  const w = Math.min(560, window.innerWidth - 32);
  const h = Math.min(440, window.innerHeight - 160);
  return clampRect({ x: window.innerWidth - w - 24, y: 120, w, h });
};

export default function NoteViewer({
  items,
  index,
  onIndexChange,
  onClose,
}: {
  items: NoteItem[];
  index: number;
  onIndexChange: (i: number) => void;
  onClose: () => void;
}) {
  const item = items[index];
  // Окно открывается только по клику (в браузере) — размеры окна браузера
  // и сохранённое положение доступны сразу.
  const [rect, setRect] = useState<Rect>(() => {
    let saved: Rect | null = null;
    try { saved = JSON.parse(localStorage.getItem(RECT_KEY) || 'null'); } catch {}
    return saved ? clampRect(saved) : defaultRect();
  });
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const onResize = () => { setIsMobile(window.matchMedia(MOBILE_QUERY).matches); setRect(r => clampRect(r)); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const saveRect = (r: Rect) => { try { localStorage.setItem(RECT_KEY, JSON.stringify(r)); } catch {} };

  // Перетаскивание за шапку / уголок размера.
  const gesture = useRef<{ kind: 'move' | 'resize'; px: number; py: number; start: Rect } | null>(null);
  const startGesture = (kind: 'move' | 'resize') => (e: ReactPointerEvent) => {
    if (isMobile || e.button !== 0) return;
    if (kind === 'move' && (e.target as HTMLElement).closest('button, a')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture.current = { kind, px: e.clientX, py: e.clientY, start: rect };
  };
  const moveGesture = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.px;
    const dy = e.clientY - g.py;
    setRect(clampRect(g.kind === 'move'
      ? { ...g.start, x: g.start.x + dx, y: g.start.y + dy }
      : { ...g.start, w: g.start.w + dx, h: g.start.h + dy }));
  };
  const endGesture = () => {
    if (!gesture.current) return;
    gesture.current = null;
    setRect(r => { saveRect(r); return r; });
  };

  // Esc — закрыть, если фокус внутри окна (иначе Esc принадлежит полям).
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && rootRef.current?.contains(document.activeElement)) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!item) return null;
  const image = isImageUrl(item.url);
  const many = items.length > 1;

  const style = isMobile
    ? { left: 8, right: 8, top: 64, height: 'min(60dvh, 480px)' }
    : { left: rect.x, top: rect.y, width: rect.w, height: rect.h };

  return (
    <motion.div
      ref={rootRef}
      {...FADE}
      role="dialog"
      aria-label={item.text}
      tabIndex={-1}
      style={style}
      className="fixed z-[90] flex flex-col rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl overflow-hidden outline-none"
    >
      {/* Шапка — ручка перетаскивания */}
      <div
        onPointerDown={startGesture('move')}
        onPointerMove={moveGesture}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        className={`shrink-0 flex items-center gap-1 pl-3 pr-1.5 py-1.5 border-b border-white/10 select-none ${isMobile ? '' : 'cursor-grab active:cursor-grabbing'}`}
      >
        {many && (
          <button type="button" onClick={() => onIndexChange((index - 1 + items.length) % items.length)} aria-label="Предыдущая заметка" className={HEADER_BUTTON}>
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        <span className="flex-1 min-w-0 truncate text-sm font-medium text-white" title={item.text}>
          {item.text}
          {many && <span className="ml-1.5 text-xs font-normal tabular-nums text-zinc-500">{index + 1}/{items.length}</span>}
        </span>
        {many && (
          <button type="button" onClick={() => onIndexChange((index + 1) % items.length)} aria-label="Следующая заметка" className={HEADER_BUTTON}>
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Открыть в новой вкладке" title="Открыть в новой вкладке" className={HEADER_BUTTON}>
          <ExternalLink className="w-4 h-4" />
        </a>
        <button type="button" onClick={onClose} aria-label="Закрыть" className={HEADER_BUTTON}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="relative flex-1 min-h-0">
        {image ? <ZoomImage key={item.url} src={item.url} alt={item.text} /> : <ScaledFrame key={item.url} src={item.url} title={item.text} />}
      </div>

      {/* Уголок изменения размера */}
      {!isMobile && (
        <div
          onPointerDown={startGesture('resize')}
          onPointerMove={moveGesture}
          onPointerUp={endGesture}
          onPointerCancel={endGesture}
          aria-hidden="true"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize touch-none"
        >
          <svg viewBox="0 0 16 16" className="w-4 h-4 text-zinc-600">
            <path d="M14 6 6 14M14 10l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </motion.div>
  );
}

const HEADER_BUTTON = 'shrink-0 w-7 h-7 flex items-center justify-center rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer';
const TOOL_BUTTON = 'w-7 h-7 flex items-center justify-center rounded-md text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-default';

function ZoomBar({ label, onOut, onIn, onFit, canOut, canIn }: {
  label: string; onOut: () => void; onIn: () => void; onFit: () => void; canOut: boolean; canIn: boolean;
}) {
  return (
    <div className="absolute right-2 bottom-2 flex items-center gap-0.5 rounded-lg bg-zinc-950/80 border border-white/10 p-0.5 backdrop-blur">
      <button type="button" onClick={onOut} disabled={!canOut} aria-label="Уменьшить" className={TOOL_BUTTON}><Minus className="w-4 h-4" /></button>
      <button type="button" onClick={onFit} aria-label="Вписать" title="Вписать" className="h-7 min-w-12 px-1.5 rounded-md text-xs tabular-nums text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer inline-flex items-center justify-center gap-1">
        {label}
        <Maximize2 className="w-3 h-3" />
      </button>
      <button type="button" onClick={onIn} disabled={!canIn} aria-label="Увеличить" className={TOOL_BUTTON}><Plus className="w-4 h-4" /></button>
    </div>
  );
}

// Изображение с зумом и перемещением. Масштаб 1 — вписано в окно;
// transform-origin 0 0: точка под курсором при зуме остаётся на месте.
function ZoomImage({ src, alt }: { src: string; alt: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number } | null>(null);

  // Зум к масштабу (to) или в factor раз вокруг точки (px, py) окна.
  const zoomTo = (to: number, px: number, py: number) => setView(v => applyZoom(v, to, px, py, boxRef.current));
  const zoomBy = (factor: number, px: number, py: number) => setView(v => applyZoom(v, v.s * factor, px, py, boxRef.current));
  const zoomCenter = (factor: number) => {
    const el = boxRef.current;
    if (el) zoomBy(factor, el.clientWidth / 2, el.clientHeight / 2);
  };

  // Колесо — не пассивный слушатель, чтобы не прокручивать страницу.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      // Трекпад даёт мелкие шаги (и ctrlKey при щипке) — плавный множитель.
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), e.clientX - b.left, e.clientY - b.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const local = (e: ReactPointerEvent) => {
    const b = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, local(e));
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s };
    }
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomTo(pinch.current.s * (d / pinch.current.d), (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (view.s > 1) {
      setView(v => clampPan({ ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y }, boxRef.current));
    }
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    const b = boxRef.current!.getBoundingClientRect();
    if (view.s > 1) setView({ s: 1, x: 0, y: 0 });
    else zoomTo(2, e.clientX - b.left, e.clientY - b.top);
  };

  if (failed) {
    return (
      <div className="h-full grid place-items-center p-6 text-center text-sm text-zinc-500">
        Изображение не загрузилось — откройте его в новой вкладке (кнопка в шапке).
      </div>
    );
  }

  return (
    <div
      ref={boxRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={onDoubleClick}
      className={`absolute inset-0 overflow-hidden touch-none bg-zinc-950 ${view.s > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        onError={() => setFailed(true)}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transformOrigin: '0 0' }}
        className="w-full h-full object-contain select-none"
      />
      <ZoomBar
        label={`${Math.round(view.s * 100)}%`}
        onOut={() => zoomCenter(1 / 1.5)}
        onIn={() => zoomCenter(1.5)}
        onFit={() => setView({ s: 1, x: 0, y: 0 })}
        canOut={view.s > 1}
        canIn={view.s < MAX_SCALE}
      />
    </div>
  );
}

// Новый масштаб s вокруг точки (px, py): она остаётся под курсором; при
// масштабе 1 — картинка на место.
function applyZoom(v: { s: number; x: number; y: number }, s: number, px: number, py: number, box: HTMLDivElement | null) {
  const ns = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
  if (ns === MIN_SCALE) return { s: 1, x: 0, y: 0 };
  const cx = (px - v.x) / v.s;
  const cy = (py - v.y) / v.s;
  return clampPan({ s: ns, x: px - cx * ns, y: py - cy * ns }, box);
}

// Увеличенная картинка не уезжает за край окна: края контента не заходят
// внутрь окна (при масштабе > 1 контент больше окна).
function clampPan(v: { s: number; x: number; y: number }, box: HTMLDivElement | null) {
  if (!box) return v;
  const w = box.clientWidth;
  const h = box.clientHeight;
  return {
    s: v.s,
    x: Math.min(0, Math.max(w - w * v.s, v.x)),
    y: Math.min(0, Math.max(h - h * v.s, v.y)),
  };
}

// Страница по ссылке во встроенной рамке; зум — масштабом рамки (свой зум
// чужого сайта страница менять не может).
function ScaledFrame({ src, title }: { src: string; title: string }) {
  const [i, setI] = useState(FRAME_SCALES.indexOf(1));
  const s = FRAME_SCALES[i];
  return (
    <div className="absolute inset-0 overflow-hidden bg-white">
      <iframe
        src={src}
        title={title}
        // Без доступа к странице приложения: скрипты сайта работают, но в
        // своём источнике, без всплывающих окон и перехода всей вкладки.
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        style={{ width: `${100 / s}%`, height: `${100 / s}%`, transform: `scale(${s})`, transformOrigin: '0 0' }}
        className="border-0"
      />
      <ZoomBar
        label={`${Math.round(s * 100)}%`}
        onOut={() => setI(x => Math.max(0, x - 1))}
        onIn={() => setI(x => Math.min(FRAME_SCALES.length - 1, x + 1))}
        onFit={() => setI(FRAME_SCALES.indexOf(1))}
        canOut={i > 0}
        canIn={i < FRAME_SCALES.length - 1}
      />
    </div>
  );
}
