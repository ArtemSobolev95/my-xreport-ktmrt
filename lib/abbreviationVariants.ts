// Формат фразы сокращения с вариантами: «текст{вариант 1|вариант 2|…}» —
// одна группа вариантов в конце фразы. При вводе сокращения в протоколе
// появляется выбор варианта (pages/filler.tsx), вставляется
// текст + выбранный вариант. Редактор (components/AbbreviationEditor.tsx)
// собирает и разбирает этот формат, чтобы скобки не набирать руками.

export interface ParsedVariants { prefix: string; variants: string[] }

export const parseVariants = (text: string): ParsedVariants | null => {
  const match = text.match(/^([\s\S]*)\{([^}]+)\}$/);
  if (!match) return null;
  const variants = match[2].split('|').map(v => v.trim()).filter(Boolean);
  return variants.length > 1 ? { prefix: match[1], variants } : null;
};

// Служебные символы формата в тексте и вариантах недопустимы — иначе
// фраза разобралась бы иначе, чем задумано.
export const cleanPhraseText = (text: string) => text.replace(/[{}]/g, '');
export const cleanVariant = (text: string) => text.replace(/[{}|]/g, '').trim();

// Текст + варианты → фраза. Один вариант — просто дописывается к тексту.
export const composeVariants = (prefix: string, rawVariants: string[]): string => {
  const text = cleanPhraseText(prefix);
  const variants = rawVariants.map(cleanVariant).filter(Boolean);
  if (variants.length === 0) return text.trim();
  if (variants.length === 1) return (text + variants[0]).trim();
  return `${text.replace(/^\s+/, '')}{${variants.join('|')}}`;
};
