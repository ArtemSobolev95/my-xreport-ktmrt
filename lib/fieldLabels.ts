// Общее для строк «Название: [содержимое]» на странице заполнения и в
// конструкторе шаблонов: измерение ширины текста и настройка «названия
// ЗАГЛАВНЫМИ». Плашка названия сама подстраивается под текст —
// components/LabelChip.tsx.

// Ключ localStorage переключателя «ЗАГЛАВНЫЕ» (страница заполнения; в
// конструкторе — только для показа, чтобы строки выглядели так же).
export const LABELS_UPPERCASE_KEY = 'filler_labels_uppercase';

// Точная ширина текста в px шрифтом страницы (14px) — для полей, которые
// должны быть ровно по тексту: комментарий формулы, «Список», формула. Ширина
// в ch не годится: кириллица в среднем уже «0», поля выходили шире текста.
let textMeasureCtx: CanvasRenderingContext2D | null = null;
export const measureTextPx = (text: string, fontWeight: number): number => {
  if (typeof document === 'undefined') return text.length * 8;
  textMeasureCtx ??= document.createElement('canvas').getContext('2d');
  if (!textMeasureCtx) return text.length * 8;
  textMeasureCtx.font = `${fontWeight} 14px ${getComputedStyle(document.body).fontFamily}`;
  return Math.ceil(textMeasureCtx.measureText(text).width);
};
