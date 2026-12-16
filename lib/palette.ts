// Цветовые гаммы сайта. Сама подмена цвета — в styles/globals.css
// (html[data-palette="…"] переопределяет --color-amber-*); здесь — список
// для переключателя в шапке и сохранение выбора в localStorage.
// Тот же ключ читает скрипт в pages/_document.tsx, чтобы выставить гамму
// до первой отрисовки (без мелькания янтарного).

export const PALETTE_STORAGE_KEY = 'palette';

export const PALETTES = [
  { id: 'amber', label: 'Янтарная', swatch: 'oklch(82.8% 0.189 84.429)' },
  { id: 'emerald', label: 'Изумрудная', swatch: 'oklch(76.5% 0.177 163.223)' },
  { id: 'sky', label: 'Голубая', swatch: 'oklch(74.6% 0.16 232.661)' },
  { id: 'violet', label: 'Фиолетовая', swatch: 'oklch(70.2% 0.183 293.541)' },
  { id: 'rose', label: 'Розовая', swatch: 'oklch(71.2% 0.194 13.428)' },
] as const;

export type PaletteId = (typeof PALETTES)[number]['id'];

const DEFAULT_PALETTE: PaletteId = 'amber';

function isPaletteId(value: unknown): value is PaletteId {
  return PALETTES.some((p) => p.id === value);
}

export function getPalette(): PaletteId {
  if (typeof document === 'undefined') return DEFAULT_PALETTE;
  const attr = document.documentElement.dataset.palette;
  return isPaletteId(attr) ? attr : DEFAULT_PALETTE;
}

export function setPalette(id: PaletteId) {
  const root = document.documentElement;
  if (id === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = id;
  try {
    if (id === DEFAULT_PALETTE) localStorage.removeItem(PALETTE_STORAGE_KEY);
    else localStorage.setItem(PALETTE_STORAGE_KEY, id);
  } catch {
    // Приватный режим Safari и т.п. — гамма просто не запомнится.
  }
}

// Встраивается в <head> (pages/_document.tsx) и выполняется до отрисовки.
export const PALETTE_INIT_SCRIPT = `try{var p=localStorage.getItem(${JSON.stringify(
  PALETTE_STORAGE_KEY,
)});if(p&&${JSON.stringify(PALETTES.map((x) => x.id))}.indexOf(p)>0)document.documentElement.dataset.palette=p}catch(e){}`;
