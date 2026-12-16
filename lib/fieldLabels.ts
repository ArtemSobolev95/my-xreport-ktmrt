// Общее для строк «Название: [содержимое]» на странице заполнения и в
// конструкторе шаблонов: точная ширина плашки названия (колонка названий
// общая в разделе) и настройка «названия ЗАГЛАВНЫМИ».

// Ключ localStorage переключателя «ЗАГЛАВНЫЕ» (страница заполнения; в
// конструкторе — только для показа, чтобы строки выглядели так же).
export const LABELS_UPPERCASE_KEY = 'filler_labels_uppercase';

// Точная ширина текста в px шрифтом страницы (14px) — для полей, которые
// должны быть ровно по тексту: плашка названия, комментарий формулы. Ширина
// в ch не годится: кириллица в среднем уже «0», поля выходили шире текста.
let textMeasureCtx: CanvasRenderingContext2D | null = null;
export const measureTextPx = (text: string, fontWeight: number): number => {
  if (typeof document === 'undefined') return text.length * 8;
  textMeasureCtx ??= document.createElement('canvas').getContext('2d');
  if (!textMeasureCtx) return text.length * 8;
  textMeasureCtx.font = `${fontWeight} 14px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(textMeasureCtx.measureText(text).width);
};

// Название поля (font-medium); tracking-wide у заглавных — +0.025em на символ.
export const measureLabelPx = (text: string, uppercase: boolean): number => {
  const shown = uppercase ? text.toUpperCase() : text;
  return measureTextPx(shown, 500) + (uppercase ? Math.ceil(shown.length * 0.35) : 0);
};

// Плашка названия: текст + px-2 с обеих сторон + запас на курсор.
export const LABEL_CHIP_PADDING_PX = 20;
