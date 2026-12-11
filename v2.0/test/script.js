
"use strict";

const TODO_VERSION = "2.0";
const STORAGE_KEY = "todo_events_V2.0";
const BACKUP_KEY = "todo_events_V2.0_backups";
const LEGACY_STORAGE_KEYS = [
  "todo_events_V1.1",
  "todo_events"
];
const MAX_BACKUPS = 10;
const SUPPORTED_VERSIONS = ["1.0", "1.1", "2.0"];

let todos = [];
let settings = {
  app: "todo-list",
  version: TODO_VERSION,
  theme: "system",
  tagColors: {},
  categories: ["学校", "個人", "その他"]
};

let selectedId = null;
let currentFilter = "all";
let draggedId = null;
let saveTimer = null;
let backupTimer = null;

document.addEventListener("DOMContentLoaded", init);

function $(id) {
  return document.getElementById(id);
}

function generateId() {
  return "todo-" + (
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2)
  );
}

function todayKey() {
  const d = new Date();
  return formatDateKey(d);
}

function formatDateKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function parseDateKey(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);

  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }

  return date;
}

function formatDateJP(dateKey) {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey;

  const weekdays = ["日", "月", "火", "水", "木", "金", "土"];

  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日（${weekdays[date.getDay()]}）`;
}

function isValidTime(value) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function escapeText(value) {
  return String(value ?? "");
}

function isOverdue(todo) {
  return !todo.completed && todo.date < todayKey();
}

function getSortedTodos(list = todos) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date.localeCompare(b.date);
    }

    return a.order - b.order;
  });
}

function normalizeOrders() {
  const groups = {};

  todos.forEach(todo => {
    if (!groups[todo.date]) groups[todo.date] = [];
    groups[todo.date].push(todo);
  });

  Object.values(groups).forEach(group => {
    group.sort((a, b) => a.order - b.order);
    group.forEach((todo, index) => {
      todo.order = index;
    });
  });
}

function createTodo(data = {}) {
  const now = new Date().toISOString();

  return {
    id: typeof data.id === "string" && data.id ? data.id : generateId(),
    date: data.date,
    time: isValidTime(data.time) ? data.time : "",
    text: String(data.text ?? ""),
    completed: data.completed === true,
    category: String(data.category ?? ""),
    tags: Array.isArray(data.tags)
      ? [...new Set(data.tags.filter(tag => typeof tag === "string").map(tag => tag.trim()).filter(Boolean))]
      : [],
    order: Number.isFinite(Number(data.order)) ? Number(data.order) : todos.length,
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now
  };
}

function setStatus(message) {
  $("storage-status").textContent = message;
}

function saveToLocalStorage() {
  const data = {
    savedAt: new Date().toISOString(),
    events: todos,
    settings: {
      ...settings,
      app: "todo-list",
      version: TODO_VERSION
    }
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    setStatus("保存済み");
    return true;
  } catch (error) {
    setStatus("保存エラー");
    console.error("LocalStorage save error:", error);
    alert("保存に失敗しました。ブラウザの保存容量を確認してください。");
    return false;
  }
}

function createBackup() {
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (!current) return;

    let backups = [];

    try {
      backups = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
    } catch {
      backups = [];
    }

    if (!Array.isArray(backups)) backups = [];

    const last = backups[0];

    if (last && last.data === current) return;

    backups.unshift({
      createdAt: new Date().toISOString(),
      data: current
    });

    backups = backups.slice(0, MAX_BACKUPS);

    localStorage.setItem(BACKUP_KEY, JSON.stringify(backups));
    $("backup-status").textContent = `自動バックアップ ${backups.length}/${MAX_BACKUPS}`;
  } catch (error) {
    console.error("Backup error:", error);
    $("backup-status").textContent = "バックアップエラー";
  }
}

function scheduleBackup() {
  clearTimeout(backupTimer);

  backupTimer = setTimeout(() => {
    createBackup();
  }, 3000);
}

function commitChanges() {
  clearTimeout(saveTimer);

  saveTimer = setTimeout(() => {
    if (saveToLocalStorage()) {
      createBackup();
    }
  }, 200);
}

function parseLegacyEntry(entry) {
  const text = String(entry ?? "");

  const match = text.match(/^([01]\d|2[0-3]):([0-5]\d)\s+([\s\S]*)$/);

  if (match) {
    return {
      time: `${match[1]}:${match[2]}`,
      text: match[3]
    };
  }

  return {
    time: "",
    text
  };
}

function convertLegacyData(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("不正なJSONです。");
  }

  const version = json.settings?.version;
  const app = json.settings?.app;

  if (app !== "todo-list" || !SUPPORTED_VERSIONS.includes(version)) {
    throw new Error("対応していない形式です。");
  }

  if (!json.events || typeof json.events !== "object" || Array.isArray(json.events)) {
    throw new Error("events がありません。");
  }

  const converted = [];

  Object.entries(json.events).forEach(([date, value], index) => {
    if (!parseDateKey(date)) {
      throw new Error(`不正な日付です: ${date}`);
    }

    if (typeof value !== "string") {
      throw new Error(`不正なTODOデータです: ${date}`);
    }

    const parsed = parseLegacyEntry(value);

    converted.push({
      id: generateId(),
      date,
      time: parsed.time,
      text: parsed.text,
      completed: false,
      category: "",
      tags: [],
      order: index,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  });

  return {
    todos: converted,
    settings: {
      ...settings,
      tagColors: json.settings.tagColors &&
        typeof json.settings.tagColors === "object" &&
        !Array.isArray(json.settings.tagColors)
        ? json.settings.tagColors
        : {}
    }
  };
}

function validateV2Data(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    throw new Error("不正なJSONです。");
  }

  if (
    json.settings?.app !== "todo-list" ||
    json.settings?.version !== "2.0"
  ) {
    throw new Error("対応していないv2.0形式です。");
  }

  if (!Array.isArray(json.events)) {
    throw new Error("eventsが配列ではありません。");
  }

  const ids = new Set();

  const converted = json.events.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${index + 1}件目のTODOが不正です。`);
    }

    if (!parseDateKey(item.date)) {
      throw new Error(`${index + 1}件目の日付が不正です。`);
    }

    if (typeof item.text !== "string") {
      throw new Error(`${index + 1}件目の本文が不正です。`);
    }

    let id = typeof item.id === "string" && item.id.trim()
      ? item.id
      : generateId();

    if (ids.has(id)) {
      id = generateId();
    }

    ids.add(id);

    return {
      id,
      date: item.date,
      time: isValidTime(item.time) ? item.time : "",
      text: item.text,
      completed: item.completed === true,
      category: typeof item.category === "string" ? item.category : "",
      tags: Array.isArray(item.tags)
        ? [...new Set(item.tags.filter(tag => typeof tag === "string").map(tag => tag.trim()).filter(Boolean))]
        : [],
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : index,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : new Date().toISOString()
    };
  });

  const incomingSettings = json.settings;

  return {
    todos: converted,
    settings: {
      app: "todo-list",
      version: TODO_VERSION,
      theme: ["system", "light", "dark"].includes(incomingSettings.theme)
        ? incomingSettings.theme
        : "system",
      tagColors: incomingSettings.tagColors &&
        typeof incomingSettings.tagColors === "object" &&
        !Array.isArray(incomingSettings.tagColors)
        ? incomingSettings.tagColors
        : {},
      categories: Array.isArray(incomingSettings.categories)
        ? [...new Set(incomingSettings.categories.filter(x => typeof x === "string"))]
        : ["学校", "個人", "その他"]
    }
  };
}

function parseImportData(json) {
  if (!json || typeof json !== "object") {
    throw new Error("不正なJSONです。");
  }

  const version = json.settings?.version;

  if (version === "2.0") {
    return validateV2Data(json);
  }

  if (version === "1.0" || version === "1.1") {
    return convertLegacyData(json);
  }

  throw new Error("対応していないバージョンです。");
}

function migrateLocalStorage() {
  const current = localStorage.getItem(STORAGE_KEY);

  if (current) {
    try {
      const data = JSON.parse(current);
      const result = validateV2Data(data);

      todos = result.todos;
      settings = result.settings;
      normalizeOrders();
      return;
    } catch (error) {
      console.error("V2 data error:", error);
      alert("v2.0の保存データを読み込めませんでした。旧データを確認します。");
    }
  }

  for (const key of LEGACY_STORAGE_KEYS) {
    const stored = localStorage.getItem(key);

    if (!stored) continue;

    try {
      const json = JSON.parse(stored);

      if (!json || typeof json !== "object" || !json.settings) {
        throw new Error("旧データの形式が不正です。");
      }

      const version = json.settings.version;

      if (!SUPPORTED_VERSIONS.includes(version) || version === "2.0") {
        continue;
      }

      const result = convertLegacyData(json);

      todos = result.todos;
      settings = result.settings;

      normalizeOrders();

      if (saveToLocalStorage()) {
        createBackup();
        alert(`${version}のデータをv2.0に移行しました。`);
      }

      return;
    } catch (error) {
      console.error("Migration error:", key, error);
    }
  }
}

function init() {
  migrateLocalStorage();

  if (!localStorage.getItem(STORAGE_KEY)) {
    const oldData = localStorage.getItem("todo_events");

    if (oldData) {
      console.warn("旧LocalStorageデータを検出しましたが、JSON形式ではないため移行できませんでした。");
    }
  }

  if (todos.length === 0 && !localStorage.getItem(STORAGE_KEY)) {
    saveToLocalStorage();
  }

  applyTheme();
  bindEvents();
  renderTodoList();
  updateBackupStatus();
}

function updateBackupStatus() {
  try {
    const backups = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
    $("backup-status").textContent =
      `自動バックアップ ${Array.isArray(backups) ? backups.length : 0}/${MAX_BACKUPS}`;
  } catch {
    $("backup-status").textContent = "自動バックアップ有効";
  }
}

function bindEvents() {
  $("add-todo-btn").addEventListener("click", () => openModal());
  $("save-btn").addEventListener("click", saveTodo);
  $("delete-btn").addEventListener("click", deleteTodo);
  $("close-btn").addEventListener("click", closeModal);

  $("save-json-btn").addEventListener("click", exportJSON);
  $("load-json-btn").addEventListener("click", () => $("load-json-input").click());

  $("load-json-input").addEventListener("change", importJSON);

  $("search-input").addEventListener("input", renderTodoList);
  $("category-filter").addEventListener("change", renderTodoList);
  $("sort-select").addEventListener("change", renderTodoList);

  $("filters").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    currentFilter = button.dataset.filter;

    document.querySelectorAll(".filter-btn").forEach(item => {
      item.classList.toggle("active", item === button);
    });

    renderTodoList();
  });

  $("theme-btn").addEventListener("click", cycleTheme);

  $("modal-bg").addEventListener("click", event => {
    if (event.target === $("modal-bg")) closeModal();
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("modal-bg").hidden) {
      closeModal();
    }
  });
}

function openModal(id = null) {
  selectedId = id;

  const todo = id ? todos.find(item => item.id === id) : null;

  $("modal-title").textContent = todo ? "TODOを編集" : "TODOを追加";
  $("todo-date").value = todo?.date || todayKey();
  $("todo-time").value = todo?.time || "";
  $("todo-text").value = todo?.text || "";
  $("todo-category").value = todo?.category || "";
  $("todo-tags").value = todo?.tags.join(", ") || "";
  $("todo-completed").checked = todo?.completed || false;

  $("delete-btn").hidden = !todo;

  updateCategoryOptions();

  $("modal-bg").hidden = false;
  $("todo-text").focus();
}

function closeModal() {
  $("modal-bg").hidden = true;
  selectedId = null;
}

function saveTodo() {
  const date = $("todo-date").value;
  const time = $("todo-time").value;
  const text = $("todo-text").value.trim();
  const category = $("todo-category").value.trim();
  const tags = [...new Set(
    $("todo-tags").value.split(",").map(tag => tag.trim()).filter(Boolean)
  )];

  if (!parseDateKey(date)) {
    alert("日付を正しく選択してください。");
    $("todo-date").focus();
    return;
  }

  if (!text) {
    alert("TODO内容を入力してください。");
    $("todo-text").focus();
    return;
  }

  if (time && !isValidTime(time)) {
    alert("時刻を正しく入力してください。");
    return;
  }

  const now = new Date().toISOString();

  if (selectedId) {
    const todo = todos.find(item => item.id === selectedId);

    if (!todo) return;

    const oldDate = todo.date;

    todo.date = date;
    todo.time = time;
    todo.text = text;
    todo.category = category;
    todo.tags = tags;
    todo.completed = $("todo-completed").checked;
    todo.updatedAt = now;

    if (oldDate !== date) {
      todo.order = Math.max(
        -1,
        ...todos.filter(item => item.date === date && item.id !== todo.id).map(item => item.order)
      ) + 1;
    }
  } else {
    const order = Math.max(
      -1,
      ...todos.filter(item => item.date === date).map(item => item.order)
    ) + 1;

    todos.push(createTodo({
      date,
      time,
      text,
      category,
      tags,
      completed: $("todo-completed").checked,
      order
    }));
  }

  if (category && !settings.categories.includes(category)) {
    settings.categories.push(category);
  }

  normalizeOrders();
  saveToLocalStorage();
  createBackup();
  closeModal();
  renderTodoList();
}

function deleteTodo() {
  if (!selectedId) return;

  const todo = todos.find(item => item.id === selectedId);
  if (!todo) return;

  if (!confirm(`「${todo.text}」を削除しますか？`)) return;

  todos = todos.filter(item => item.id !== selectedId);

  normalizeOrders();
  saveToLocalStorage();
  createBackup();
  closeModal();
  renderTodoList();
}

function toggleCompleted(id, completed) {
  const todo = todos.find(item => item.id === id);
  if (!todo) return;

  todo.completed = completed;
  todo.updatedAt = new Date().toISOString();

  saveToLocalStorage();
  createBackup();
  renderTodoList();
}

function getFilteredTodos() {
  const search = $("search-input").value.trim().toLowerCase();
  const category = $("category-filter").value;

  let result = getSortedTodos();

  if (currentFilter === "today") {
    result = result.filter(todo => todo.date === todayKey());
  } else if (currentFilter === "pending") {
    result = result.filter(todo => !todo.completed);
  } else if (currentFilter === "completed") {
    result = result.filter(todo => todo.completed);
  } else if (currentFilter === "overdue") {
    result = result.filter(isOverdue);
  }

  if (category) {
    result = result.filter(todo => todo.category === category);
  }

  if (search) {
    result = result.filter(todo => {
      const searchable = [
        todo.text,
        todo.category,
        ...todo.tags
      ].join(" ").toLowerCase();

      return searchable.includes(search);
    });
  }

  const sort = $("sort-select").value;

  if (sort === "date-desc") {
    result.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.order - b.order;
    });
  } else if (sort === "manual") {
    result.sort((a, b) => a.order - b.order);
  }

  return result;
}

function renderTodoList() {
  const container = $("todo-list-container");
  container.replaceChildren();

  const filtered = getFilteredTodos();
  const groups = new Map();

  filtered.forEach(todo => {
    if (!groups.has(todo.date)) groups.set(todo.date, []);
    groups.get(todo.date).push(todo);
  });

  groups.forEach((items, date) => {
    const block = document.createElement("section");
    block.className = "todo-date-block";

    const heading = document.createElement("h3");
    heading.className = "todo-date-heading";
    heading.textContent = `📅 ${formatDateJP(date)}　(${items.length}件)`;

    const itemContainer = document.createElement("div");
    itemContainer.className = "todo-items";
    itemContainer.dataset.date = date;

    items.forEach(todo => {
      itemContainer.appendChild(createTodoElement(todo));
    });

    block.append(heading, itemContainer);
    container.appendChild(block);
  });

  $("empty-message").hidden = filtered.length > 0;

  updateStatistics();
  updateCategoryFilter();
}

function createTodoElement(todo) {
  const card = document.createElement("article");
  card.className = "todo-card";
  card.dataset.id = todo.id;
  card.draggable = true;

  if (todo.completed) card.classList.add("completed");

  const handle = document.createElement("span");
  handle.className = "drag-handle";
  handle.textContent = "⠿";
  handle.title = "ドラッグして並び替え";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "todo-checkbox";
  checkbox.checked = todo.completed;
  checkbox.setAttribute("aria-label", "完了状態を変更");
  checkbox.addEventListener("change", () => {
    toggleCompleted(todo.id, checkbox.checked);
  });

  const content = document.createElement("div");
  content.className = "todo-content";

  const text = document.createElement("div");
  text.className = "todo-text";
  text.textContent = todo.text;

  const meta = document.createElement("div");
  meta.className = "todo-meta";

  if (todo.time) {
    const time = document.createElement("span");
    time.className = "todo-time";
    time.textContent = "🕒 " + todo.time;
    meta.appendChild(time);
  }

  if (todo.category) {
    const category = document.createElement("span");
    category.className = "todo-category";
    category.textContent = todo.category;
    meta.appendChild(category);
  }

  todo.tags.forEach(tag => {
    const tagElement = document.createElement("span");
    tagElement.className = "todo-tag";
    tagElement.textContent = "#" + tag;
    meta.appendChild(tagElement);
  });

  if (isOverdue(todo)) {
    const overdue = document.createElement("span");
    overdue.className = "todo-overdue";
    overdue.textContent = "期限切れ";
    meta.appendChild(overdue);
  }

  content.append(text, meta);

  const actions = document.createElement("div");
  actions.className = "todo-actions";

  const edit = document.createElement("button");
  edit.className = "edit-btn";
  edit.textContent = "✏";
  edit.title = "編集";
  edit.setAttribute("aria-label", "TODOを編集");
  edit.addEventListener("click", () => openModal(todo.id));

  actions.appendChild(edit);

  card.append(handle, checkbox, content, actions);

  card.addEventListener("dragstart", event => {
    draggedId = todo.id;
    card.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", todo.id);
  });

  card.addEventListener("dragend", () => {
    draggedId = null;
    document.querySelectorAll(".todo-card").forEach(item => {
      item.classList.remove("dragging", "dr