/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/review.pb.js
//
// ИИ-проверка протокола целиком (filler: после паузы в «Заключении», кнопка
// в доке или Alt+K). Одним запросом:
// правки текста по полям — орфография, пунктуация, окончания (в том числе
// у недописанных слов: «структура неоднородн» → «неоднородная»), опечатки,
// повторы; к тексту поля их применяет и проверяет pb_hooks/proofread.js.
// Замечаний по смыслу больше нет (issues всегда пустой — для совместимости
// с клиентом). Ничего не меняет само: врач видит исправления в правой панели.
//
// Модель — маршрут CORRECT (ANTHROPIC_MODEL_CORRECT / YANDEX_GPT_MODEL_CORRECT):
// та же быстрая модель, что раньше проверяла поле по отдельности.
routerAdd("POST", "/api/review", (e) => {
    const ai = require(`${__hooks}/ai.js`);
    const proofread = require(`${__hooks}/proofread.js`);
    const style = require(`${__hooks}/style.js`);
    if (!ai.isConfigured()) {
        return e.json(503, { message: "ИИ-проверка не настроена" });
    }
    if (ai.rateLimited("review", e.auth.id, 15)) {
        return e.json(429, { message: "Слишком много запросов" });
    }

    const body = e.requestInfo().body || {};
    const clip = (v, max) => String(v == null ? "" : v).slice(0, max);
    const templateTitle = clip(body.templateTitle, 200);
    // Поля, которые врач заполнил: { id, label, section, text }.
    const fields = (Array.isArray(body.fields) ? body.fields : [])
        .slice(0, 80)
        .map((f) => ({
            id: clip(f && f.id, 100),
            label: clip(f && f.label, 200),
            section: clip(f && f.section, 200),
            text: clip(f && f.text, 3000),
            isConclusion: !!(f && f.isConclusion),
            // Слова, похожие на недописанные (клиент: lib/agreement.ts →
            // unfinishedWords — обрывки слов из словаря врача).
            unfinished: (Array.isArray(f && f.unfinished) ? f.unfinished : []).slice(0, 20).map((w) => clip(w, 40)).filter(Boolean),
        }))
        .filter((f) => f.id && f.text.trim());
    if (!fields.length) {
        return e.json(200, { corrections: [], issues: [] });
    }

    // Только язык: орфография, пунктуация, согласование, опечатки. Замечаний
    // по смыслу (сторона, «нет в заключении», «не хватает данных») и правок
    // стиля нет — врач просил не отвлекать ими.
    const system = [
        "You proofread a diagnostic imaging report (radiography, CT, MRI) before the radiologist signs it. Fix ONLY spelling and punctuation errors. Ignore everything else: content, medical sense, consistency between fields, sides, missing findings, completeness, style, wording, level of detail, measurements.",
        "Language errors must be found completely in ONE pass: go through every field sentence by sentence, word by word, and fix ALL of them at once, not just the first few:",
        "- misspellings, accidentally duplicated or missing letters, accidentally duplicated words;",
        "- wrong word endings: an adjective, participle or pronoun that does not agree with its noun in gender, number and case; a verb / short adjective that does not agree with its subject; a noun after a numeral or preposition in the wrong form;",
        "- unfinished words: a word cut off without its ending, usually left after autocomplete (\"структура неоднородн\", \"контуры четк\", \"печень не увеличен\" for \"увеличена\") - complete it with the ending that agrees with its noun in gender, number and case. Words listed as \"possibly unfinished\" for a field are such candidates: complete each one that really is cut off; leave deliberate abbreviations (\"см.\", \"т.е.\") as they are;",
        "- punctuation inside the text: commas around participial and adverbial phrases, between homogeneous members and parts of compound sentences, around introductory words (\"вероятно,\", \"по-видимому,\"); missing or extra commas; a missing space after a punctuation mark;",
        "- letter case inside a field: a capital letter after a sentence-ending period in the middle of a field; a lowercase letter for a word in the middle of a sentence that was capitalized by mistake (proper names, eponyms and abbreviations keep their capitals).",
        "A period at the end of every field is added automatically - never add one. Capital and lowercase letters at the very start of fields are handled automatically - do not change them.",
        "Do not rephrase, add or remove content. Do not change the meaning, medical terms, word order, numbers or units. Keep abbreviations and sequence names (T2, STIR, PD, CT, MRI) exactly as they are, including their case. Do NOT replace the Russian letter \u0435 with \u0451, do NOT replace hyphens with dashes, do NOT touch spaces around hyphens.",
        style.ENGLISH_TERMS,
        style.SEGMENTS,
        "Answer ONLY with JSON, no code fences: {\"edits\": [[\"field id\", \"wrong fragment\", \"fixed fragment\"], ...]}. If there are no errors, return {\"edits\": []}.",
        "One edit per error. Copy each wrong fragment exactly as it appears in that field (the wrong word with one or two neighbouring words, no more); if it occurs more than once in the field, include a neighbouring word so it is unique. To remove a duplicate, include it in the fragment and leave it out of the fix.",
    ].join("\n");

    const parts = [];
    if (templateTitle) parts.push("Template: " + templateTitle);
    if (fields.length) {
        parts.push("Fields filled by the doctor (id, section / label, text):\n\n" + fields.map((f) =>
            "[" + f.id + "] " + (f.section ? f.section + " / " : "") + (f.label || "field") + (f.isConclusion ? " (CONCLUSION)" : "") + ":\n" + f.text +
            (f.unfinished.length ? "\n(possibly unfinished: " + f.unfinished.join(", ") + ")" : "")).join("\n\n"));
    }

    const res = ai.complete(system, parts.join("\n\n"), { route: "CORRECT", maxTokens: 3000, timeout: 45, userId: e.auth.id });
    if (!res.ok) {
        return e.json(502, { message: "ИИ-сервис недоступен" });
    }
    const parsed = proofread.parseJson(res.text, null);
    if (!parsed) console.log("[review] не разобран ответ модели:", res.text.slice(0, 300));
    const answer = parsed && typeof parsed === "object" ? parsed : {};

    // Правки — по полям; к каждому полю применяются и точные правила
    // (размеры, повторы), даже если модель его не трогала.
    const editsByField = {};
    for (const edit of Array.isArray(answer.edits) ? answer.edits : []) {
        const id = Array.isArray(edit) ? edit[0] : edit && edit.field;
        const from = Array.isArray(edit) ? edit[1] : edit && edit.from;
        const to = Array.isArray(edit) ? edit[2] : edit && edit.to;
        if (typeof id !== "string") continue;
        // Регистр сегментов (Th12, L5-S1) — точным правилом: модель не
        // должна его «исправлять», и правка, которая только портит его,
        // становится пустой.
        if (typeof from !== "string" || typeof to !== "string") continue;
        (editsByField[id] = editsByField[id] || []).push([style.fixSegmentCase(from), style.fixSegmentCase(to)]);
    }
    // Регистр и точка в конце — точными правилами, не моделью: текстовое
    // поле начинается со строчной буквы (кроме аббревиатур: «МР-признаки»,
    // «КТ»), заключение — с заглавной; точку в конце поля протокол ставит
    // сам, поэтому добавленная моделью точка убирается.
    const fixCase = (text, isConclusion) => {
        const at = text.search(/\S/);
        if (at === -1) return text;
        const firstWord = (text.slice(at).match(/^[\p{L}\d]+/u) || [""])[0];
        // Регистр не трогаем у аббревиатур («МР», «КТ») и обозначений с
        // цифрами или заглавной не в начале — позвонки и сегменты «Th12»,
        // «L5-S1», «C2», режимы «T2».
        const isAbbreviation = (firstWord.length >= 2 && firstWord === firstWord.toUpperCase() && /\p{L}/u.test(firstWord)) ||
            /\d/.test(firstWord) || /^\p{L}+\p{Lu}/u.test(firstWord) || /^([CС][oо]?|Th|L|S)\s?\d/u.test(text.slice(at));
        const ch = text[at];
        const fixed = isConclusion ? ch.toUpperCase() : (isAbbreviation ? ch : ch.toLowerCase());
        return text.slice(0, at) + fixed + text.slice(at + 1);
    };
    const corrections = [];
    for (const f of fields) {
        let corrected = proofread.finalize(style.fixSegmentCase(f.text), editsByField[f.id] || [], "review");
        if (!/[.!?…]\s*$/.test(f.text)) corrected = corrected.replace(/(?<!\.)\.(\s*)$/, "$1");
        corrected = fixCase(corrected, f.isConclusion);
        corrected = style.keepSegmentLayout(f.text, corrected);
        if (corrected !== f.text) corrections.push({ field: f.id, original: f.text, corrected: corrected });
    }

    return e.json(200, { corrections: corrections, issues: [], model: res.model });
}, $apis.requireAuth("users"))
