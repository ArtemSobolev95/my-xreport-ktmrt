// Память фраз и слов пользователя — источник подсказок при наборе
// (suggestFromMemory ниже) и примеров для автозаключения: чистая логика
// без React и PocketBase, хранение см. в hooks/usePhraseMemory.ts.
//
// Единица обучения — «фраза»: кусок текста поля между знаками-разделителями
// (. , ; ! ? … и перевод строки). Не целые предложения: в описаниях одни и
// те же обороты («контуры ровные», «структура однородная») встречаются в
// разных сочетаниях, и на уровне предложений они бы не обобщались.
//
// Числа, стоящие отдельно («12×8 мм», «1,5 см»), при обучении заменяются на
// слот SLOT: фраза запоминается как «размерами #×# мм» — в примеры для
// модели не попадают размеры конкретных пациентов. Числа, слитые с
// буквами (T2, С1-С7), — часть термина и остаются как есть.

import { agreeWord, buildAgreement, contextWords, type AgreementStats } from './agreement';

export const SLOT = '#';

export interface PhraseEntry {
  // Текст фразы со слотами вместо чисел, в регистре последнего использования
  // (первая буква всегда строчная — регистр в начале подставляется по месту).
  t: string;
  c: number;          // сколько раз фраза попала в скопированный/сохранённый протокол
  u: number;          // когда использовалась последний раз (ms)
  // Остались в записях от статистических подсказок (до ИИ): учитываются
  // в ранжировании, но больше не пополняются.
  a?: number;
  r?: number;
  // Какие фразы стояли перед этой в том же поле: ключ предыдущей фразы
  // ('' — начало поля) → сколько раз.
  p?: Record<string, number>;
}

export type FieldMemory = Record<string, PhraseEntry>;          // ключ фразы → запись
export type TemplateMemory = Record<string, FieldMemory>;       // id поля → память поля

// Сколько фраз хранить на одно поле: при переполнении выбрасываются те, что
// реже всего и давнее всего использовались.
const MAX_PHRASES_PER_FIELD = 300;
const MAX_CONTEXTS_PER_PHRASE = 20;
const MIN_PHRASE_LENGTH = 4;
const MAX_PHRASE_LENGTH = 200;
// За сколько дней вес давно не используемой фразы падает вдвое.
const HALF_LIFE_DAYS = 60;

// Число отдельно от букв: «12», «1,5», «0.8» — но не «T2» и не «С1».
const STANDALONE_NUMBER = /(?<!\p{L})\d+(?:[.,]\d+)?(?!\p{L})/gu;
// Размер через «х»/«×» — «12х8», «5х10х7» (кириллическая «х» — буква, и
// без этого правила такой размер запоминался как часть фразы).
const SIZE = /(?<![\p{L}\d])\d+(?:[.,]\d+)?(?:\s*[xхХX×*]\s*\d+(?:[.,]\d+)?)+/gu;
// Число, слитое с единицей: «15мм», «2см».
const NUMBER_WITH_UNIT = /(?<![\p{L}\d])\d+(?:[.,]\d+)?(?=(?:мм|см|мл|mm|cm|ml)(?!\p{L}))/giu;

// Все числа и размеры — в слот: в память не попадают размеры пациентов.
const slotNumbers = (text: string, slot: string): string =>
  text.replace(SIZE, slot).replace(NUMBER_WITH_UNIT, slot).replace(STANDALONE_NUMBER, slot);
// Разделители фраз. Точка/запятая перед цифрой — десятичная («1,5»), не разделитель.
const SEPARATOR = /[;!?…\n]|[.,](?!\d)/g;

export const normalizePhrase = (text: string): string =>
  slotNumbers(text, SLOT).replace(/\s+/g, ' ').replace(/^ /, '');

const toKey = (normalized: string): string => normalized.trim().toLowerCase();

// Первая буква строчная, если фраза начинается не с аббревиатуры
// («Печень…» → «печень…», но «КТ-признаки…» остаётся).
const decapitalize = (text: string): string => {
  if (text.length > 1 && text[1] === text[1].toUpperCase() && text[1] !== text[1].toLowerCase()) {
    return text;
  }
  return text.charAt(0).toLowerCase() + text.slice(1);
};

const isLearnable = (key: string): boolean =>
  key.length >= MIN_PHRASE_LENGTH &&
  key.length <= MAX_PHRASE_LENGTH &&
  /\p{L}{2}/u.test(key);

export const splitPhrases = (text: string): string[] =>
  text.split(SEPARATOR).map(s => normalizePhrase(s).trim()).filter(Boolean);

export const phraseKey = (text: string): string => toKey(normalizePhrase(text));

const recencyWeight = (lastUsed: number, now: number): number =>
  Math.pow(0.5, Math.max(0, now - lastUsed) / (HALF_LIFE_DAYS * 24 * 3600 * 1000));

const baseScore = (e: PhraseEntry, now: number): number =>
  Math.max(0.1, e.c + 2 * (e.a || 0) - (e.r || 0)) * recencyWeight(e.u, now);

const prune = (mem: FieldMemory, now: number): FieldMemory => {
  const keys = Object.keys(mem);
  if (keys.length <= MAX_PHRASES_PER_FIELD) return mem;
  const kept = keys
    .sort((a, b) => baseScore(mem[b], now) - baseScore(mem[a], now))
    .slice(0, MAX_PHRASES_PER_FIELD);
  return Object.fromEntries(kept.map(k => [k, mem[k]]));
};

const pruneContexts = (p: Record<string, number>): Record<string, number> => {
  const entries = Object.entries(p);
  if (entries.length <= MAX_CONTEXTS_PER_PHRASE) return p;
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_CONTEXTS_PER_PHRASE));
};

// Обучение на финальном тексте поля. skip — ключи фраз, уже выученные из
// этого же протокола (повторное копирование того же протокола не должно
// удваивать счётчики); возвращает обновлённую память и ключи, выученные сейчас.
export function learnField(
  mem: FieldMemory,
  text: string,
  skip: Set<string>,
  now = Date.now(),
): { mem: FieldMemory; learned: string[] } {
  const phrases = splitPhrases(text);
  const next: FieldMemory = { ...mem };
  const learned: string[] = [];
  let prevKey = '';

  for (const phrase of phrases) {
    const key = toKey(phrase);
    if (!isLearnable(key)) continue;
    if (!skip.has(key) && !learned.includes(key)) {
      const prev = next[key];
      const p = { ...(prev?.p || {}) };
      p[prevKey] = (p[prevKey] || 0) + 1;
      next[key] = {
        ...prev,
        t: decapitalize(phrase),
        c: (prev?.c || 0) + 1,
        u: now,
        p: pruneContexts(p),
      };
      learned.push(key);
    }
    prevKey = key;
  }

  return { mem: learned.length ? prune(next, now) : mem, learned };
}

// Записи, выученные до того, как размеры «12х8» стали заменяться на слот:
// переводим их ключи в текущий вид (с объединением дублей) при загрузке.
export function renormalizeMemory(tm: TemplateMemory): TemplateMemory {
  let changed = false;
  const out: TemplateMemory = {};
  for (const [fieldId, mem] of Object.entries(tm)) {
    const next: FieldMemory = {};
    for (const [key, e] of Object.entries(mem)) {
      const t = normalizePhrase(e.t).trim();
      const k = toKey(t);
      if (k !== key || t !== e.t) changed = true;
      if (!isLearnable(k)) continue;
      const prev = next[k];
      if (!prev) { next[k] = { ...e, t }; continue; }
      const p = { ...(prev.p || {}) };
      for (const [ctx, n] of Object.entries(e.p || {})) p[ctx] = (p[ctx] || 0) + n;
      next[k] = { ...prev, c: prev.c + e.c, u: Math.max(prev.u, e.u), p: pruneContexts(p) };
    }
    out[fieldId] = next;
  }
  return changed ? out : tm;
}

// Первое слово подсказки (для Ctrl/Alt+→) — вместе с пробелом перед ним.
export const firstWord = (ghost: string): string => {
  const m = ghost.match(/^\s*\S+/);
  return m ? m[0] : ghost;
};

export function forget(mem: FieldMemory, key: string): FieldMemory {
  if (!mem[key]) return mem;
  const next = { ...mem };
  delete next[key];
  return next;
}

// Для окна «Выученные фразы»: сначала самые «сильные».
export function rankedPhrases(mem: FieldMemory | undefined, now = Date.now()) {
  if (!mem) return [];
  return Object.entries(mem)
    .map(([key, e]) => ({ key, entry: e, score: baseScore(e, now) }))
    .sort((a, b) => b.score - a.score);
}

// === Примеры для ИИ-подсказки ===

const SLOT_FOR_MODEL = 'N';
const toModelText = (t: string) => t.split(SLOT).join(SLOT_FOR_MODEL);
// Значимые слова фразы — для поиска похожих (короткие предлоги не в счёт).
const contentWords = (key: string) => key.split(/[^\p{L}\p{N}-]+/u).filter(w => w.length >= 4);

// Фразы из памяти поля, подходящие к тому, что набрано сейчас: сначала —
// начинающиеся так же, как текущая (недописанная) фраза; затем — обычно
// идущие после предыдущей фразы; затем — с общими словами; остальное —
// по частоте и свежести. Уже стоящие в поле фразы не повторяем.
export function selectExamples(mem: FieldMemory | undefined, textBefore: string, limit: number, now = Date.now()): string[] {
  if (!mem) return [];
  const parts = textBefore.split(SEPARATOR);
  const currentKey = toKey(normalizePhrase(parts[parts.length - 1] || ''));
  const completed = parts.slice(0, -1).map(p => toKey(normalizePhrase(p))).filter(Boolean);
  const present = new Set(completed);
  const prevKey = completed.length ? completed[completed.length - 1] : '';
  const currentWords = new Set(contentWords(currentKey));

  return Object.entries(mem)
    .filter(([key]) => !present.has(key))
    .map(([key, e]) => {
      let score = baseScore(e, now);
      if (currentKey.length >= 2 && key.startsWith(currentKey)) score *= 10;
      score *= 1 + 2 * (e.p?.[prevKey] || 0);
      const shared = contentWords(key).filter(w => currentWords.has(w)).length;
      score *= 1 + shared;
      return { t: e.t, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => toModelText(x.t));
}

// === Последние целые тексты поля ===
// Фразы теряют структуру описания (порядок, связки, типичную длину), поэтому
// модели показываем и несколько последних текстов поля целиком.

export type RecentTexts = Record<string, string[]>;   // id поля → тексты, новые первыми
const MAX_RECENT_PER_FIELD = 12;
const MAX_RECENT_LENGTH = 1500;

export const normalizeRecentText = (text: string): string =>
  slotNumbers(text, SLOT_FOR_MODEL).replace(/[ \t]+/g, ' ').trim().slice(0, MAX_RECENT_LENGTH);

// replaceFirst — текст из того же протокола уже сохранён первым (протокол
// скопировали повторно после правки): заменяем его, а не добавляем дубль.
export function rememberText(list: string[] | undefined, text: string, replaceFirst: boolean): string[] {
  const normalized = normalizeRecentText(text);
  if (!normalized) return list || [];
  const rest = (list || []).slice(replaceFirst ? 1 : 0).filter(t => t !== normalized);
  return [normalized, ...rest].slice(0, MAX_RECENT_PER_FIELD);
}

// === Отклонённые ИИ-подсказки ===
// По полю — последние продолжения, которые пользователь отклонил (Esc) или
// проигнорировал (напечатал другое): уходят в запрос как «так не пиши».

export type RejectedTexts = Record<string, string[]>;   // id поля → фразы, новые первыми
const MAX_REJECTED_PER_FIELD = 20;

// Фраза, которую предлагала подсказка: начало текущей фразы (до курсора) +
// само продолжение. Числа — N, как в остальных примерах для модели.
export function suggestedPhrase(textBefore: string, ghost: string): string {
  const parts = textBefore.split(SEPARATOR);
  // Точка/запятая, которой подсказка закрывает вставленную фразу (см.
  // midTextFits), — не часть фразы.
  return normalizeRecentText((parts[parts.length - 1] || '') + ghost.replace(/[.,\s]+$/, ''));
}

// Подсказка, когда курсор не в конце текста (textAfter — текст справа).
// Возвращает «подгонки» подсказки к тексту справа — по порядку
// предпочтения; null — курсор внутри слова, подсказок нет. Подгонка
// получает подсказку (как для конца текста) и возвращает её в нужном виде
// или null, если она сюда не подходит; движок (suggestFromMemory)
// перебирает с ней кандидатов, пока какой-нибудь не подойдёт.
//   - Дальше пусто или фраза кончается (знак препинания, перенос строки):
//     подсказка как есть.
//   - Дальше — следующее предложение («Первое. Стр|Второе.»): фраза
//     закрывается точкой, иначе предложения слипнутся.
//   - Дальше — слова той же фразы («Структура | однородная»): фраза из
//     памяти, которая кончается ровно этими словами, — без них
//     («паренхимы»); если справа целая известная фраза («…, стр| контуры
//     ровные»), годится и новая фраза перед ней, закрытая запятой; иначе —
//     только дописать текущее слово по выученной фразе.
//   - Дописать слово по словарю — всегда (вплотную к слову справа — с
//     пробелом).
export type GhostFit = (ghost: string, source: MemorySuggestion['source']) => string | null;
const KEEP_AS_IS: GhostFit = g => g;

export function midTextFits(
  textBefore: string,
  textAfter: string,
  lexicon: Map<string, unknown>,
  mem: FieldMemory | undefined,
): GhostFit[] | null {
  if (/^[ \t]*(?:$|[;!?…\n]|[.,](?!\d))/.test(textAfter)) return [KEEP_AS_IS];
  // Вплотную к букве справа: внутри слова («жел|чный») или новое слово,
  // набранное перед существующим («стр|контуры»)? Слово ли вместе — по
  // словарю врача.
  // Слева пробел («Структура |однородная») — граница слов, не внутри.
  const glued = /^[\p{L}\p{N}-]/u.test(textAfter);
  if (glued) {
    const left = (textBefore.match(/[\p{L}\p{N}-]+$/u) || [''])[0];
    const right = (textAfter.match(/^[\p{L}\p{N}-]+/u) || [''])[0];
    if (left && (/\d/.test(left + right) || lexicon.has((left + right).toLowerCase()))) return null;
  }
  // Между подсказкой и словом справа — пробел.
  const gap = glued ? ' ' : '';
  const memoryOnly = (f: (g: string) => string | null): GhostFit =>
    (g, source) => (source === 'memory' ? f(g.replace(/\s+$/, '')) : g + gap);

  const seps = textBefore.match(SEPARATOR);
  const lastSep = seps ? seps[seps.length - 1] : '';
  const sentenceStart = !lastSep || /[.!?…\n]/.test(lastSep);
  // Заглавная + строчная — начало предложения, а не аббревиатура («КТ»).
  if (sentenceStart && /^[ \t]*\p{Lu}\p{Ll}/u.test(textAfter)) {
    return [memoryOnly(g => g + '.' + gap)];
  }

  const afterRaw = textAfter.split(SEPARATOR)[0];
  const after = afterRaw.replace(/\s+/g, ' ').trim().toLowerCase();
  const fits: GhostFit[] = [memoryOnly(g => {
    const flat = g.replace(/\s+/g, ' ');
    const low = flat.toLowerCase();
    if (!after || !low.endsWith(' ' + after)) return null;
    const head = flat.slice(0, flat.length - after.length).replace(/\s+$/, '');
    return head.trim() ? head + gap : null;
  })];
  if (/^\s*\p{Ll}/u.test(afterRaw) && mem?.[phraseKey(afterRaw)]) {
    fits.push(memoryOnly(g => g + ',' + gap));
  }
  // Иначе — хотя бы дописать текущее слово так, как в выученной фразе
  // («печень не увелич» → «а»), а не просто по словарю.
  fits.push(memoryOnly(g => {
    const word = /^\s/.test(g) ? '' : (g.match(/^[\p{L}\p{N}-]+/u) || [''])[0];
    return word ? word + gap : null;
  }));
  return fits;
}

export function rememberRejected(list: string[] | undefined, phrase: string): string[] {
  const key = phrase.toLowerCase();
  if (phrase.length < 3) return list || [];
  return [phrase, ...(list || []).filter(p => p.toLowerCase() !== key)].slice(0, MAX_REJECTED_PER_FIELD);
}

// Убирает из отклонённых то, что пользователь в итоге написал сам: значит,
// фраза ему всё-таки подходит.
export function forgiveRejected(list: string[] | undefined, finalText: string): string[] | undefined {
  if (!list?.length) return list;
  const text = normalizeRecentText(finalText).toLowerCase();
  const next = list.filter(p => !text.includes(p.toLowerCase()));
  return next.length === list.length ? list : next;
}

// === Правки автозаключения ===
// Черновик ИИ, который врач вставил в «Заключение», и итоговый текст поля
// при копировании протокола: из таких пар модель учится, что врач удаляет,
// добавляет и как переформулирует (pb_hooks/conclude.pb.js), а раз в
// RULES_EVERY правок они сводятся в короткие правила
// (pb_hooks/conclusion_rules.pb.js).

export interface ConclusionEdit { draft: string; final: string; t: number }
export type ConclusionEdits = Record<string, ConclusionEdit[]>;   // id поля → пары, новые первыми
const MAX_CONCLUSION_EDITS = 15;

export interface ConclusionRules {
  auto: string[];      // выведенные ИИ из правок
  manual: string[];    // написанные врачом — ИИ их не меняет
  removed: string[];   // удалённые врачом из auto — ИИ не выводит их снова
  pending: number;     // правок с изменениями после последней сводки
  updated: number;     // когда правила сводились последний раз (ms)
}
export type ConclusionRulesMap = Record<string, ConclusionRules>;
export const emptyRules = (): ConclusionRules => ({ auto: [], manual: [], removed: [], pending: 0, updated: 0 });
// Правила сводятся заново после стольких правок с изменениями.
export const RULES_EVERY = 3;
const MAX_REMOVED_RULES = 30;

// Без разницы в точке на конце и пробелах — это не правка.
const sameConclusion = (a: string, b: string) =>
  a.replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim() === b.replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();

export const isEdited = (e: ConclusionEdit) => !sameConclusion(e.draft, e.final);

// replaceFirst — пара из этого же протокола уже записана первой (протокол
// скопировали повторно после правки): заменяем её, а не добавляем дубль.
export function rememberConclusionEdit(list: ConclusionEdit[] | undefined, draft: string, final: string, replaceFirst: boolean, now = Date.now()): ConclusionEdit[] {
  const d = normalizeRecentText(draft);
  const f = normalizeRecentText(final);
  if (!d || !f) return list || [];
  return [{ draft: d, final: f, t: now }, ...(list || []).slice(replaceFirst ? 1 : 0)].slice(0, MAX_CONCLUSION_EDITS);
}

export const normalizeRule = (rule: string) => rule.replace(/\s+/g, ' ').trim().slice(0, 300);

export function removeRule(rules: ConclusionRules, kind: 'auto' | 'manual', index: number): ConclusionRules {
  const list = rules[kind];
  if (!list[index]) return rules;
  const next = { ...rules, [kind]: list.filter((_, i) => i !== index) };
  if (kind === 'auto') next.removed = [list[index], ...rules.removed.filter(r => r !== list[index])].slice(0, MAX_REMOVED_RULES);
  return next;
}

// === Словарь врача ===
// Слова (в первую очередь термины), которые врач сам писал в протоколах:
// по ним дописывается недонабранное слово, когда подходящей фразы нет.
// Общий на все шаблоны пользователя (коллекция word_memory, миграция 0010)
// и дополняется на лету словами из памяти фраз текущего шаблона.

export interface WordEntry { t: string; c: number; u: number }
export type WordMemory = Record<string, WordEntry>;   // слово в нижнем регистре → запись

const MAX_WORDS = 6000;
// Короткие слова быстрее напечатать, чем принять подсказку.
const MIN_WORD_LENGTH = 5;
const WORD = /\p{L}[\p{L}\p{N}]*(?:-[\p{L}\p{N}]+)*/gu;

export const extractWords = (text: string): string[] =>
  (text.match(WORD) || []).filter(w => w.length >= MIN_WORD_LENGTH);

// Регистр слова для подсказки: как писал врач, но обычное слово в начале
// предложения (с заглавной) в словарь идёт строчным.
const wordForm = (w: string): string =>
  w.length > 1 && w.slice(1) === w.slice(1).toLowerCase() ? w.charAt(0).toLowerCase() + w.slice(1) : w;

// skip — слова, уже учтённые из этого же протокола.
export function learnWords(mem: WordMemory, text: string, skip: Set<string>, now = Date.now()): { mem: WordMemory; learned: string[] } {
  const next: WordMemory = { ...mem };
  const learned: string[] = [];
  for (const w of extractWords(text)) {
    const key = w.toLowerCase();
    if (skip.has(key) || learned.includes(key)) continue;
    const prev = next[key];
    next[key] = { t: wordForm(w), c: (prev?.c || 0) + 1, u: now };
    learned.push(key);
  }
  if (!learned.length) return { mem, learned };
  const keys = Object.keys(next);
  if (keys.length <= MAX_WORDS) return { mem: next, learned };
  const score = (e: WordEntry) => e.c * recencyWeight(e.u, now);
  const kept = keys.sort((a, b) => score(next[b]) - score(next[a])).slice(0, MAX_WORDS);
  return { mem: Object.fromEntries(kept.map(k => [k, next[k]])), learned };
}

// Словарь для подсказок в поле: общий словарь + слова из памяти фраз и
// последних текстов шаблона; слова этого же поля весят больше.
export function buildLexicon(global: WordMemory, template: TemplateMemory, recent: RecentTexts, fieldId: string): Map<string, { t: string; w: number }> {
  const lex = new Map<string, { t: string; w: number }>();
  const add = (word: string, weight: number) => {
    const key = word.toLowerCase();
    const cur = lex.get(key);
    if (cur) cur.w += weight;
    else lex.set(key, { t: wordForm(word), w: weight });
  };
  for (const [key, e] of Object.entries(global)) {
    const cur = lex.get(key);
    if (cur) cur.w += e.c; else lex.set(key, { t: e.t, w: e.c });
  }
  for (const [id, mem] of Object.entries(template)) {
    const k = id === fieldId ? 3 : 1;
    for (const e of Object.values(mem)) for (const w of extractWords(e.t)) add(w, k * e.c);
  }
  for (const [id, texts] of Object.entries(recent)) {
    const k = id === fieldId ? 3 : 1;
    for (const t of texts) for (const w of extractWords(t)) add(w, k);
  }
  return lex;
}

// Статистика согласования (lib/agreement.ts) — из тех же текстов, что и
// словарь: фразы шаблона (этого поля — с большим весом) и последние тексты.
export function buildAgreementStats(template: TemplateMemory, recent: RecentTexts, fieldId: string): AgreementStats {
  const texts: { text: string; weight: number }[] = [];
  for (const [id, mem] of Object.entries(template)) {
    const k = id === fieldId ? 3 : 1;
    for (const e of Object.values(mem)) texts.push({ text: e.t, weight: k * e.c });
  }
  for (const [id, list] of Object.entries(recent)) {
    const k = id === fieldId ? 3 : 1;
    for (const t of list) texts.push({ text: t, weight: k });
  }
  return buildAgreement(texts);
}

// === Подсказка из памяти ===
// Подсказывается только то, что врач уже писал сам:
//   1) продолжение выученной фразы поля — целиком или с середины (набранный
//      хвост текста совпадает с началом фразы или с её частью от начала
//      слова);
//   2) в начале новой фразы — фраза, которая обычно идёт после предыдущей;
//   3) иначе — дописывание недонабранного слова из словаря врача. Если
//      врач писал его в разных формах, форма выбирается по согласованию
//      с предыдущими словами (lib/agreement.ts: «контуры неоднородн…» →
//      «неоднородные»); не удалось — только общая часть форм.
// Нет подходящего — null: лучше ничего, чем случайная подсказка.

// Набранный хвост должен быть достаточно содержательным, чтобы совпадение
// с серединой фразы что-то значило.
const MIN_TAIL_LETTERS = 4;
const MIN_WORD_PREFIX = 3;
// Сколько вариантов подсказки перебирается стрелками ↑/↓.
const MAX_OPTIONS = 8;
// Следующая фраза без набранного начала — только если она устойчиво идёт
// после предыдущей.
const NEXT_MIN_COUNT = 2;
const NEXT_DOMINANCE = 0.6;
const WORD_DOMINANCE = 0.7;

export interface MemorySuggestion { text: string; source: 'memory' | 'words' | 'earlier' }

// «(ранее» / «(ранее до» — сравнение с прошлым исследованием: подсказываем
// размер, указанный в тексте прямо перед скобкой («очаг до 15 мм (ранее до
// » → «15 мм»), чтобы врачу осталось поправить цифры.
const EARLIER = /\(\s*ранее(\s+(?:до|от|около))?\s*$/iu;
const SIZE_WITH_LEAD = /(?:(?<![\p{L}])(до|от|около)\s+)?(?<![\p{L}\d])\d+(?:[.,]\d+)?(?:\s*[xхХX×*]\s*\d+(?:[.,]\d+)?)*(?:\s*(?:мм|см|мл|mm|cm|ml|%)(?!\p{L}))?/giu;

export function earlierSize(textBefore: string): string | null {
  const m = textBefore.match(EARLIER);
  if (!m || m.index === undefined) return null;
  const before = textBefore.slice(0, m.index);
  const sizes = [...before.matchAll(SIZE_WITH_LEAD)];
  const last = sizes[sizes.length - 1];
  if (!last) return null;
  let size = last[0].replace(/\s+/g, ' ').trim();
  // Предлог уже набран («(ранее до») — повторять его не нужно.
  if (m[1] && last[1]) size = size.slice(last[1].length).trim();
  if (!/\d/.test(size)) return null;
  return /\s$/.test(textBefore) ? size : ' ' + size;
}

const letters = (s: string) => (s.match(/\p{L}/gu) || []).length;

// Форма недонабранного слова по согласованию с предыдущими словами
// предложения (lib/agreement.ts) или null, если решить не удалось.
function agreedForm(lexicon: Map<string, { t: string; w: number }>, textBefore: string, partial: string, agreement: AgreementStats | null): string | null {
  const p = partial.toLowerCase();
  if (p.length < MIN_WORD_PREFIX) return null;
  const sentence = textBefore.slice(0, textBefore.length - partial.length).split(/[.!?…;\n](?!\d)/).pop() || '';
  const forms = [...lexicon.entries()]
    .filter(([k]) => k.length > p.length && k.startsWith(p))
    .map(([key, v]) => ({ key, t: v.t, w: v.w }));
  if (!forms.length) return null;
  // Только если это формы одного слова: различаются лишь окончанием
  // (до 3 букв после общей части), а не разные слова на одно начало.
  let common = forms[0].key;
  for (const f of forms) { let i = 0; while (i < common.length && common[i] === f.key[i]) i++; common = common.slice(0, i); }
  if (!forms.every(f => f.key.length - common.length <= 3)) return null;
  const own = lexicon.get(p);
  if (own) forms.push({ key: p, t: own.t, w: own.w });
  return agreeWord(p, forms, contextWords(sentence).reverse(), agreement);
}

export function suggestFromMemory(
  mem: FieldMemory | undefined,
  lexicon: Map<string, { t: string; w: number }>,
  textBefore: string,
  avoid: string[] = [],
  agreement: AgreementStats | null = null,
  // Подгонки к тексту справа от курсора (midTextFits); в конце текста —
  // подсказка как есть.
  fits: GhostFit[] = [KEEP_AS_IS],
  now = Date.now(),
): MemorySuggestion | null {
  return suggestOptionsFromMemory(mem, lexicon, textBefore, avoid, agreement, fits, 1, now)[0] ?? null;
}

// Варианты подсказки для переключения стрелками ↑/↓. Первый — та же
// подсказка, что дал бы suggestFromMemory; дальше — другие подходящие
// выученные фразы, затем другие формы недонабранного слова (окончания).
// Пусто — подсказки нет вовсе (других вариантов без основного не бывает).
export function suggestOptionsFromMemory(
  mem: FieldMemory | undefined,
  lexicon: Map<string, { t: string; w: number }>,
  textBefore: string,
  avoid: string[] = [],
  agreement: AgreementStats | null = null,
  fits: GhostFit[] = [KEEP_AS_IS],
  limit = MAX_OPTIONS,
  now = Date.now(),
): MemorySuggestion[] {
  const out: MemorySuggestion[] = [];
  const seen = new Set<string>();
  // true — набрано сколько нужно, дальше не ищем.
  const emit = (text: string | null, source: MemorySuggestion['source']): boolean => {
    const key = (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (key && !seen.has(key)) { seen.add(key); out.push({ text: text!, source }); }
    return out.length >= limit;
  };

  const parts = textBefore.split(SEPARATOR);
  const currentRaw = parts[parts.length - 1] || '';
  const current = toKey(normalizePhrase(currentRaw));
  const completed = parts.slice(0, -1).map(p => toKey(normalizePhrase(p))).filter(Boolean);
  const present = new Set(completed);
  const prevKey = completed.length ? completed[completed.length - 1] : '';
  const avoidSet = new Set(avoid.map(a => a.toLowerCase()));
  const isAvoided = (ghost: string) => avoidSet.has(suggestedPhrase(textBefore, ghost).toLowerCase());
  // Дальше числа (слота) подсказка не идёт — размеры врач вводит сам.
  // Цифры отдельно от букв — тоже: в старых записях памяти размеры вида
  // «12х8» остались не заменёнными на слот.
  const untilSlot = (s: string) => { const i = s.search(/#|(?<!\p{L})\d/u); return i === -1 ? s : s.slice(0, i); };

  const earlier = earlierSize(textBefore);
  if (earlier) {
    emit(fits[0](earlier, 'earlier'), 'earlier');
    return out;
  }

  // Недонабранное слово и его форма по согласованию: продолжение фразы,
  // в котором это слово в другой форме («структура неоднородн» +
  // «…контуры неоднородные»), не подсказывается.
  const partial = (textBefore.match(/\p{L}[\p{L}\p{N}-]*$/u) || [''])[0];
  const charBefore = textBefore[textBefore.length - partial.length - 1] || '';
  const agreed = /[\p{N}]/u.test(charBefore) ? null : agreedForm(lexicon, textBefore, partial, agreement);
  const disagrees = (cont: string) => {
    if (agreed === null) return false;
    const word = (partial + cont).match(/^\p{L}[\p{L}\p{N}-]*/u)?.[0] || '';
    return word.toLowerCase() !== agreed.toLowerCase();
  };

  // 1) Продолжение фразы. Хвосты набранного — от всей текущей фразы до
  // последнего слова; чем длиннее совпавший хвост, тем надёжнее.
  if (mem && current) {
    const wordStarts = [0];
    for (let i = 1; i < current.length; i++) if (current[i - 1] === ' ' && current[i] !== ' ') wordStarts.push(i);
    for (const start of wordStarts) {
      const tail = current.slice(start);
      if (tail.includes(SLOT)) continue;
      const fromPhraseStart = start === 0;
      if (letters(tail) < (fromPhraseStart ? MIN_WORD_PREFIX : MIN_TAIL_LETTERS)) break;
      const candidates: { cont: string; score: number }[] = [];
      for (const [key, e] of Object.entries(mem)) {
        if (present.has(key)) continue;
        // С начала фразы или с середины — но только от начала слова.
        const mid = key.indexOf(' ' + tail);
        const at = key.startsWith(tail) ? 0 : mid === -1 ? -1 : mid + 1;
        if (at === -1) continue;
        // Совпадение с середины фразы засчитывается, только если набрано
        // больше одного слова или одно — но длинное.
        if (at > 0 && !tail.includes(' ') && letters(tail) < 6) continue;
        const cont = untilSlot(e.t.slice(at + tail.length));
        if (!cont.trim()) continue;
        if (disagrees(cont)) continue;
        let score = baseScore(e, now) * (1 + 2 * (e.p?.[prevKey] || 0));
        if (at === 0 && fromPhraseStart) score *= 3;
        candidates.push({ cont, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      for (const fit of fits) {
        for (const c of candidates) {
          const ghost = toGhostFromMemory(textBefore, c.cont);
          if (!ghost || isAvoided(ghost)) continue;
          if (emit(fit(ghost, 'memory'), 'memory')) return out;
        }
      }
      if (candidates.length) break;
    }
  }

  // 2) Начало новой фразы: обычно следующая за предыдущей. Подсказывается,
  // только если одна заметно чаще остальных; остальные — варианты после неё.
  if (mem && !current && completed.length > 0) {
    let total = 0;
    const next: { e: PhraseEntry; n: number }[] = [];
    for (const [key, e] of Object.entries(mem)) {
      const n = e.p?.[prevKey] || 0;
      if (!n || present.has(key)) continue;
      total += n;
      next.push({ e, n });
    }
    next.sort((a, b) => b.n - a.n);
    const best = next[0];
    if (best && best.n >= NEXT_MIN_COUNT && best.n >= NEXT_DOMINANCE * total) {
      // После точки — с заглавной, после запятой — строчной.
      const afterPeriod = /[.!?…\n]\s*$/.test(textBefore);
      for (const { e } of next) {
        const text = untilSlot(afterPeriod ? e.t.charAt(0).toUpperCase() + e.t.slice(1) : e.t);
        const ghost = toGhostFromMemory(textBefore, text);
        if (!ghost || isAvoided(ghost)) continue;
        for (const fit of fits) {
          const fitted = fit(ghost, 'memory');
          if (fitted) { if (emit(fitted, 'memory')) return out; break; }
        }
      }
    }
  }

  // 3) Дописать слово из словаря врача: сначала форма, которую подсказали
  // бы сами по себе (по согласованию или самая частая), затем остальные
  // формы этого слова — как варианты.
  if (partial.length >= MIN_WORD_PREFIX && !/[\p{N}]/u.test(charBefore)) {
    const p = partial.toLowerCase();
    // Набранное уже и есть нужная форма — дописывать нечего.
    if (agreed !== null && agreed.toLowerCase() === p) return out;
    const word = (completion: string) => (completion && !isAvoided(completion) ? fits[0](completion, 'words') || completion : null);
    const matches = [...lexicon.entries()].filter(([k]) => k.length >= p.length + 2 && k.startsWith(p));
    matches.sort((a, b) => b[1].w - a[1].w);
    // Самая частая форма — если набранное само не слово из словаря или
    // более длинная форма встречается заметно чаще.
    const dominant = (): string | null => {
      const exact = lexicon.get(p)?.w || 0;
      if (!matches.length || matches[0][1].w <= 2 * exact) return null;
      const total = matches.reduce((s, [, v]) => s + v.w, 0);
      if (matches[0][1].w >= WORD_DOMINANCE * total) return matches[0][1].t.slice(p.length);
      // Формы расходятся — общая часть всех вариантов (не короче
      // 2 букв сверх набранного), иначе — ничего.
      let common = matches[0][0];
      for (const [k] of matches) { let i = 0; while (i < common.length && common[i] === k[i]) i++; common = common.slice(0, i); }
      return common.length >= p.length + 2 ? matches[0][1].t.slice(p.length, common.length) : null;
    };
    // Форма по согласованию; отклонённая — тогда самая частая.
    const primary = (agreed !== null ? word(agreed.slice(p.length)) : null) ?? word(dominant() || '');
    if (primary && emit(primary, 'words')) return out;
    // Остальные формы — только как варианты к уже предложенному.
    if (out.length) {
      for (const [, v] of matches) {
        if (emit(word(v.t.slice(p.length)), 'words')) return out;
      }
    }
  }
  return out;
}

// Стык подсказки из памяти с набранным текстом: cont — продолжение с
// того места, где кончился набранный хвост (пробел в начале — новое слово).
function toGhostFromMemory(textBefore: string, cont: string): string {
  let text = cont.replace(/\s+/g, ' ');
  const last = textBefore.slice(-1);
  if (!textBefore || /\s/.test(last)) text = text.replace(/^\s+/, '');
  else if (/[,;]/.test(last) && /^\S/.test(text)) text = ' ' + text;
  else if (/[.!?…]/.test(last) && /^\S/.test(text)) text = ' ' + text;
  text = text.replace(/\s+$/, '');
  return /\p{L}/u.test(text) ? text : '';
}
