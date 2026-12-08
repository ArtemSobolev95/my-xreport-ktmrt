// Согласование окончаний в подсказках при наборе: какую форму слова
// подсказать («неоднородная» / «неоднородные» / «неоднородное»), если врач
// писал его в разных формах. Без морфологического словаря — по контексту
// из текстов самого врача, по шагам:
//   1) точная пара: слово перед набираемым уже стояло рядом с одной из
//      форм («контуры неоднородн…» → «неоднородные», если врач так писал);
//   2) то же через слово («структура печени неоднородн…»);
//   3) аналогия окончаний: после слов с тем же окончанием врач писал формы
//      с таким-то окончанием («-ура» → «-ая», «-ры» → «-ые») — переносится
//      и на слова, с которыми эта пара ещё не встречалась;
//   4) встроенные правила по окончанию существительного (род и число в
//      именительном падеже) — для новых слов и пустой памяти.
// Прилагательное, которое врач писал только в других формах, может быть
// образовано (основа + нужное окончание), но только если все его
// известные формы — явно формы прилагательного.
// Решения нет — null: подсказка остаётся прежней (общая часть форм).

export interface AgreementStats {
  pair1: Map<string, number>;                  // `пред\0слово` → вес
  pair2: Map<string, number>;                  // через слово
  ending: Map<string, Map<string, number>>;    // признак окончания предыдущего → ключ окончания → вес
}

const MIN_WORD_LENGTH = 5;
const DOMINANCE = 0.7;
const MIN_ENDING_WEIGHT = 2;

// Предложения: точка перед цифрой — десятичная, не граница.
const SENTENCE = /[.!?…;\n](?!\d)/;
// Слова, которые не определяют окончание следующего: частицы, союзы,
// наречия («не увеличена», «ровные и четкие», «умеренно расширен»).
const SKIP = new Set(['не', 'ни', 'и', 'а', 'но', 'или', 'также', 'еще', 'ещё', 'более', 'менее', 'чуть', 'слегка', 'несколько']);
const isAdverb = (w: string) => w.length >= 5 && /(?:но|ко|бо)$/.test(w);
const PREPOSITIONS = new Set(['в', 'во', 'на', 'о', 'об', 'обо', 'при', 'по', 'с', 'со', 'к', 'ко', 'у', 'до', 'от', 'из', 'без', 'для',
  'над', 'под', 'за', 'через', 'между', 'около', 'вдоль', 'после', 'перед', 'возле', 'его', 'ее', 'её', 'их', 'это', 'как', 'что']);

export const contextWords = (sentence: string): string[] =>
  (sentence.toLowerCase().match(/\p{L}[\p{L}-]*/gu) || []).filter(w => !SKIP.has(w) && !isAdverb(w));

// Окончания полных прилагательных и причастий; мягкие и после г/к/х
// приводятся к твёрдым, чтобы «нижние» и «ровные» считались одним окончанием.
const ADJ_ENDING = /(ыми|ими|ого|его|ому|ему|ая|яя|ое|ее|ые|ие|ый|ий|ой|ей|ую|юю|ым|им|ых|их|ом|ем)$/;
const HARD: Record<string, string> = { яя: 'ая', ее: 'ое', ие: 'ые', ий: 'ый', ей: 'ой', юю: 'ую', им: 'ым', их: 'ых', ими: 'ыми', его: 'ого', ему: 'ому', ем: 'ом' };
const SOFT: Record<string, string> = Object.fromEntries(Object.entries(HARD).map(([s, h]) => [h, s]));
// Окончания, которых не бывает у существительных: по ним слово — точно
// прилагательное («-ие», «-ий», «-ой» — бывают: «изменение», «слой»).
const ADJ_ONLY = new Set(['ая', 'яя', 'ые', 'ый', 'ую', 'юю', 'ого', 'его', 'ыми', 'ими', 'ое']);

const splitAdj = (w: string): { stem: string; raw: string; end: string } | null => {
  const m = w.match(ADJ_ENDING);
  if (!m || w.length - m[1].length < 3) return null;
  return { stem: w.slice(0, -m[1].length), raw: m[1], end: HARD[m[1]] || m[1] };
};

// Ключ окончания: у прилагательного — его (твёрдое) окончание, у остальных
// слов — последние две буквы («увеличена» → «~на»).
const endingKey = (w: string): string => splitAdj(w)?.end ?? '~' + w.slice(-2);

// Признаки предыдущего слова для аналогии: короткое (предлог) — целиком,
// длинное — последние три и две буквы.
const features = (w: string): string[] =>
  w.length <= 3 ? ['=' + w] : ['3' + w.slice(-3), '2' + w.slice(-2)];

const bump = (m: Map<string, number>, k: string, w: number) => m.set(k, (m.get(k) || 0) + w);

export function buildAgreement(texts: { text: string; weight: number }[]): AgreementStats {
  const s: AgreementStats = { pair1: new Map(), pair2: new Map(), ending: new Map() };
  for (const { text, weight } of texts) {
    for (const sentence of text.split(SENTENCE)) {
      const t = contextWords(sentence);
      for (let i = 1; i < t.length; i++) {
        const w = t[i];
        if (w.length < MIN_WORD_LENGTH) continue;
        bump(s.pair1, t[i - 1] + '\0' + w, weight);
        if (i >= 2) bump(s.pair2, t[i - 2] + '\0' + w, weight);
        const ek = endingKey(w);
        for (const f of features(t[i - 1])) {
          let m = s.ending.get(f);
          if (!m) s.ending.set(f, m = new Map());
          bump(m, ek, weight);
        }
      }
    }
  }
  return s;
}

// Встроенные правила: окончание прилагательного после существительного
// (или однородного прилагательного) в именительном падеже. Косвенные
// падежи и неоднозначные окончания («-ь»: «печень», «уровень») — null.
const SOFT_ADJ_IE = /(?:задн|нижн|верхн|передн|средн|крайн|поздн|ранн|внутренн|внешн|последн|синн?)ие$/;
const nominativeEnding = (w: string): string | null => {
  if (w.length < 3 || PREPOSITIONS.has(w) || /\d/.test(w)) return null;
  if (/ость$/.test(w)) return 'ая';
  if (/(?:ами|ями|ах|ях|ов|ев|ей|ам|ям|ом|ем|ой|ую|юю|ым|им|ых|их|ого|его|ому|ему|ю|у|ь)$/.test(w)) return null;
  if (SOFT_ADJ_IE.test(w)) return 'ые';
  if (/ие$/.test(w)) return 'ое';            // «изменение», «образование»
  if (/(?:ая|яя|а|я)$/.test(w)) return 'ая';
  if (/(?:ые|ы|и)$/.test(w)) return 'ые';
  if (/(?:ое|ее|о|е|ё)$/.test(w)) return 'ое';
  if (/(?:ый|ий|й)$/.test(w) || /[бвгджзклмнпрстфхцчшщ]$/.test(w)) return 'ый';
  return null;
};
// «структура печени неоднородн…», «контуры почки ровн…»: слово перед
// набираемым может быть зависимым в родительном падеже — тогда
// согласуется с предыдущим.
const priorEnding = (prev1: string | undefined, prev2: string | undefined): string | null => {
  if (!prev1) return null;
  if (prev2 && /[аяиы]$/.test(prev1) && !/и$/.test(prev2)) {
    const head = nominativeEnding(prev2);
    if (head) return head;
  }
  return nominativeEnding(prev1);
};

// Образовать форму прилагательного: основа + окончание с учётом мягкой
// основы («нижн-яя») и г/к/х/ж/ш/щ/ч («широк-ие»). После шипящих
// «о»-окончания зависят от ударения — не образуем.
const inflect = (stem: string, end: string, soft: boolean): string | null => {
  if (soft) return stem + (SOFT[end] || end);
  if (/[жшщчц]$/.test(stem) && /^о/.test(end) && end !== 'ой') return null;
  return stem + (/[гкхжшщч]$/.test(stem) ? end.replace(/^ы/, 'и') : end);
};

const pick = (scores: Map<string, number>, minTotal = 0): string | null => {
  let total = 0;
  let best: [string, number] | null = null;
  for (const [k, v] of scores) {
    total += v;
    if (v > 0 && (!best || v > best[1])) best = [k, v];
  }
  return best && total >= minTotal && best[1] >= DOMINANCE * total ? best[0] : null;
};

export interface WordForm { key: string; t: string; w: number }

// p — набранное начало слова (строчными), forms — известные формы слова,
// начинающиеся с p (включая само p, если это слово), prev — слова перед
// набираемым в этом предложении (без частиц и наречий), ближайшее первым.
// Возвращает полное слово (как писал врач, если форма известна) или null.
export function agreeWord(p: string, forms: WordForm[], prev: string[], stats: AgreementStats | null): string | null {
  const [prev1, prev2] = prev;
  if (!prev1 || !forms.length) return null;

  if (stats) {
    for (const [table, word] of [[stats.pair1, prev1], [stats.pair2, prev2]] as const) {
      if (!word) continue;
      const scores = new Map(forms.map(f => [f.key, table.get(word + '\0' + f.key) || 0]));
      const best = pick(scores);
      if (best) return forms.find(f => f.key === best)!.t;
    }
  }

  // Можно ли образовать недостающую форму: все известные формы — формы
  // одного прилагательного, и хотя бы одна — точно прилагательное.
  const adj = forms.map(f => splitAdj(f.key));
  const stem = adj[0]?.stem;
  const generatable = adj.every(a => a && a.stem === stem) && adj.some(a => ADJ_ONLY.has(a!.raw));
  const soft = generatable && !/[гкхжшщчц]$/.test(stem!) && adj.some(a => /^[яеюи]/.test(a!.raw));

  const byEnding = (end: string): string | null => {
    const known = forms.filter(f => endingKey(f.key) === end).sort((a, b) => b.w - a.w)[0];
    if (known) return known.t;
    if (!generatable) return null;
    const made = inflect(stem!, end, soft);
    return made && made.startsWith(p) && made.length > p.length ? made : null;
  };

  // 3) Аналогия окончаний.
  if (stats) {
    const candidates = new Set(forms.map(f => endingKey(f.key)));
    for (const f of features(prev1)) {
      const seen = stats.ending.get(f);
      if (!seen) continue;
      const scores = new Map<string, number>();
      for (const [end, w] of seen) if (candidates.has(end) || (generatable && !end.startsWith('~'))) scores.set(end, w);
      const best = pick(scores, MIN_ENDING_WEIGHT);
      if (best) {
        const form = byEnding(best);
        if (form) return form;
      }
      if (scores.size) break;
    }
  }

  // 4) Встроенные правила — только для прилагательных.
  if (!forms.some(f => splitAdj(f.key))) return null;
  const end = priorEnding(prev1, prev2);
  return end ? byEnding(end) : null;
}

// Слова, похожие на недописанные: обрывок, которого нет в словаре врача,
// но с которого начинаются его слова («структура неоднородн»). Для
// ИИ-проверки протокола — подсказка, где искать.
export function unfinishedWords(text: string, lexicon: Map<string, unknown>): string[] {
  const out: string[] = [];
  const keys = [...lexicon.keys()];
  for (const w of text.match(/\p{L}[\p{L}-]*/gu) || []) {
    const k = w.toLowerCase();
    if (k.length < 4 || lexicon.has(k) || out.includes(w) || !/[бвгджзклмнпрстфхцчшщ]$/.test(k)) continue;
    if (keys.some(key => key.length > k.length && key.startsWith(k))) out.push(w);
  }
  return out.slice(0, 20);
}
