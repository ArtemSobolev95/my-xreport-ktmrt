/// <reference path="../pb_data/types.d.ts" />
// Словарь врача для подсказок при наборе (hooks/usePhraseMemory.ts,
// lib/phraseMemory.ts → learnWords): одна запись на пользователя, общая
// для всех шаблонов; в words — слова, которые он писал в протоколах
// (формат — WordMemory). Если коллекция уже есть — ничего не делаем.
migrate((app) => {
  try {
    app.findCollectionByNameOrId("word_memory");
    console.log("0010_create_word_memory.js: коллекция уже есть — пропускаем");
    return;
  } catch (_) {
    // нет — создаём
  }

  const users = app.findCollectionByNameOrId("users");
  const ownRecord = "@request.auth.id != \"\" && user = @request.auth.id";

  const collection = new Collection({
    "type": "base",
    "name": "word_memory",
    "listRule": ownRecord,
    "viewRule": ownRecord,
    "createRule": "@request.auth.id != \"\" && @request.body.user = @request.auth.id",
    "updateRule": ownRecord + " && (@request.body.user:isset = false || @request.body.user = @request.auth.id)",
    "deleteRule": ownRecord,
    "fields": [
      {
        "name": "user",
        "type": "relation",
        "required": true,
        "collectionId": users.id,
        "cascadeDelete": true,
        "maxSelect": 1
      },
      {
        "name": "words",
        // 6000 слов × ~60 байт.
        "type": "json",
        "maxSize": 2097152
      },
      {
        "name": "created",
        "type": "autodate",
        "onCreate": true,
        "onUpdate": false
      },
      {
        "name": "updated",
        "type": "autodate",
        "onCreate": true,
        "onUpdate": true
      }
    ],
    "indexes": [
      "CREATE UNIQUE INDEX idx_word_memory_user ON word_memory (user)"
    ]
  });

  return app.save(collection);
}, (app) => {
  try {
    const collection = app.findCollectionByNameOrId("word_memory");
    return app.delete(collection);
  } catch (_) {
    // уже нет
  }
})
