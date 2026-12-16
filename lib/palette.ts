// Цветовые гаммы сайта. Сама подмена цвета — в styles/globals.css
// (html[data-palette="…"] переопределяет --color-amber-*); здесь — список
// для переключателя в шапке и сохранение выбора в localStorage.
// Тот же ключ читает скрипт в pages/_document.tsx, чтобы выставить гамму
// до первой отрисовки (без мелькания янтарного).
//
// Иконка сайта тоже в цвет гаммы: варианты в public/icons/<гамма>/
// (scripts/recolor-icons.py), янтарная — исходные файлы в public/.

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

// Путь к иконке (icon-192.png, favicon-32.png, apple-touch-icon.png) в
// цвете гаммы.
export function paletteIcon(id: PaletteId, file: string): string {
  return id === DEFAULT_PALETTE ? `/${file}` : `/icons/${id}/${file}`;
}

// Иконка вкладки и «Добавить в Dock» (apple-touch-icon) — меняется на лету.
// Иконку уже установленного приложения (manifest) так не поменять: она
// берётся один раз при установке.
function applyHeadIcons(id: PaletteId) {
  document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach((l) => {
    l.href = id === DEFAULT_PALETTE ? l.dataset.defaultHref || l.href : paletteIcon(id, 'favicon-32.png');
  });
  document.querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"]').forEach((l) => {
    l.href = paletteIcon(id, 'apple-touch-icon.png');
  });
}

const PALETTE_EVENT = 'palettechange';

// Для useSyncExternalStore: текущая гамма и подписка на её смену.
export function subscribePalette(onChange: () => void) {
  window.addEventListener(PALETTE_EVENT, onChange);
  return () => window.removeEventListener(PALETTE_EVENT, onChange);
}
export const getServerPalette = (): PaletteId => DEFAULT_PALETTE;

export function setPalette(id: PaletteId) {
  const root = document.documentElement;
  if (id === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = id;
  applyHeadIcons(id);
  window.dispatchEvent(new Event(PALETTE_EVENT));
  try {
    if (id === DEFAULT_PALETTE) localStorage.removeItem(PALETTE_STORAGE_KEY);
    else localStorage.setItem(PALETTE_STORAGE_KEY, id);
  } catch {
    // Приватный режим Safari и т.п. — гамма просто не запомнится.
  }
}

// Встраивается в <head> (pages/_document.tsx) после ссылок на иконки и
// выполняется до отрисовки: ставит гамму и иконку вкладки в её цвет.
// data-default-href — чтобы при возврате к янтарной вернуть исходные файлы.
export const PALETTE_INIT_SCRIPT = `try{var p=localStorage.getItem(${JSON.stringify(
  PALETTE_STORAGE_KEY,
)});document.querySelectorAll('link[rel="icon"]').forEach(function(l){l.dataset.defaultHref=l.getAttribute('href')});if(p&&${JSON.stringify(PALETTES.map((x) => x.id))}.indexOf(p)>0){document.documentElement.dataset.palette=p;document.querySelectorAll('link[rel="icon"]').forEach(function(l){l.href='/icons/'+p+'/favicon-32.png'});document.querySelectorAll('link[rel="apple-touch-icon"]').forEach(function(l){l.href='/icons/'+p+'/apple-touch-icon.png'})}}catch(e){}`;
