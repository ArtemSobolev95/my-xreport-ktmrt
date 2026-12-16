// Формат фразы сокращения с вариантами: «текст{вариант 1|вариант 2|…}» —
// одна группа вариантов в конце фразы. При вводе сокращения в протоколе
// появляется выбор варианта (pages/filler.tsx), вставляется
// текст + выбранный вариант.
//
// В редакторе (components/AbbreviationEditor.tsx) варианты — целые фразы
// («Эхогенность обычная», «Эхогенность повышена»): splitPhrases разбирает
// сохранённое в такой список, joinPhrases собирает обратно, вынося общее
// начало до границы слова («Эхогенность {обычная|повышена}») — в окне
// выбора при вводе остаются короткие варианты.

export interface ParsedVariants { prefix: string; variants: string[] }

export const parseVariants = (text: string): ParsedVariants | null => {
  const match = text.match(/^([\s\S]*)\{([^}]+)\}$/);
  if (!match) return null;
  const variants = match[2].split('|').map(v => v.trim()).filter(Boolean);
  return variants.length > 1 ? { prefix: match[1], variants } : null;
};

// Служебные символы формата во фразах недопустимы — иначе фраза
// разобралась бы иначе, чем задумано. Переводы строк — пробелами.
export const cleanPhrase = (text: string) => text.replace(/[{}|]/g, '').replace(/\s*\n\s*/g, ' ');

export const splitPhrases = (full: string): string[] => {
  const parsed = parseVariants(full);
  return parsed ? parsed.variants.map(v => parsed.prefix + v) : [full.trim()];
};

export const joinPhrases = (raw: string[]): string => {
  const phrases = raw.map(p => cleanPhrase(p).trim()).filter(Boolean);
  if (phrases.length <= 1) return phrases[0] || '';
  let common = phrases[0];
  for (const p of phrases) {
    let i = 0;
    while (i < common.length && i < p.length && common[i] === p[i]) i++;
    common = common.slice(0, i);
  }
  // Общее начало — только целыми словами (до последнего пробела).
  const prefix = common.slice(0, common.lastIndexOf(' ') + 1);
  const rest = phrases.map(p => p.slice(prefix.length).trim());
  return rest.every(Boolean) ? `${prefix}{${rest.join('|')}}` : `{${phrases.join('|')}}`;
};
