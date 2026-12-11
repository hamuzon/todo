
"use strict";

const TODO_VERSION = "2.0";
const STORAGE_KEY = "todo_events_V2.0";
const BACKUP_KEY = "todo_events_V2.0_backups";
const LEGACY_STORAGE_KEYS = [
  {
    version: "1.1",
    key: "todo_events_V1.1"
  },
  {
    version: "1.0",
    key: "todo_events"
  }
];
const LEGACY_TAG_COLOR_KEY = "todo_events_V1.1_tags";
const MAX_BACKUPS = 10;

const $ = (selector) => document.querySelector(selector);

let todos = [];
let settings = {
  theme: "system",
  tagColors: {}
};
let currentFilter = "all";
let currentSort = "date-asc";
let currentCategory = "all";
let editingId = null;

const elements = {
  menuToggle: $("#menu-toggle"),
  menuClose: $("#menu-close"),
  controlPanel: $("#control-panel"),
  addButton: $("#add-button"),
  searchInput: $("#search-input"),
  filterButtons: $("#filter-buttons"),
  categoryFilter: $("#category-filter"),
  sortSelect: $("#sort-select"),
  themeSelect: $("#theme-select"),
  todoList: $("#todo-list"),
  emptyMessage: $("#empty-message"),
  totalCount: $("#total-count"),
  activeCount: $("#active-count"),
  completedCount: $("#completed-count"),
  overdueCount: $("#overdue-count"),
  resultCount: $("#result-count"),
  saveStatus: $("#save-status"),
  migrationStatus: $("#migration-status"),
  dialog: $("#todo-dialog"),
  form: $("#todo-form"),
  dialogTitle: $("#dialog-title"),
  dialogClose: $("#dialog-close"),
  cancelButton: $("#cancel-button"),
  deleteButton: $("#delete-button"),
  todoId: $("#todo-id"),
  todoDate: $("#todo-date"),
  todoTime: $("#todo-time"),
  todoText: $("#todo-text"),
  todoCategory: $("#todo-category"),
  todoTags: $("#todo-tags"),
  todoCompleted: $("#todo-completed"),
  categoryOptions: $("#category-options"),
  exportButton: $("#export-button"),
  importButton: $("#import-button"),
  importFile: $("#import-file"),
  backupButton: $("#backup-button")
};

function createId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function todayString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[character];
  });
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value;
}

function isValidTime(value) {
  return value === "" ||
    (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
}

function normalizeTags(value) {
  if (Array.isArray(value)) {
    return [...new Set(
      value
        .map((tag) => String(tag).trim())
        .filter(Boolean)
    )];
  }

  if (typeof value === "string") {
    return [...new Set(
      value
        .split(/[,、，]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    )];
  }

  return [];
}

function normalizeTodo(todo) {
  if (!todo || typeof todo !== "object") {
    return null;
  }

  const date = String(todo.date ?? "");
  const text = String(todo.text ?? todo.title ?? todo.content ?? "");

  if (!isValidDate(date) || !text.trim()) {
    return null;
  }

  const time = String(todo.time ?? "");

  return {
    id: String(todo.id || createId()),
    date,
    time: isValidTime(time) ? time : "",
    text,
    category: String(todo.category ?? "").trim(),
    tags: normalizeTags(todo.tags),
    completed: Boolean(todo.completed),
    createdAt: Number(todo.createdAt) || Date.now(),
    updatedAt: Number(todo.updatedAt) || Date.now()
  };
}

function normalizeV2Data(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.todos)) {
    return null;
  }

  const normalizedTodos = data.todos
    .map(normalizeTodo)
    .filter(Boolean);

  const sourceSettings = data.settings &&
    typeof data.settings === "object"
    ? data.settings
    : {};

  return {
    todos: normalizedTodos,
    settings: {
      theme: ["system", "light", "dark"].includes(sourceSettings.theme)
        ? sourceSettings.theme
        : "system",
      tagColors: normalizeTagColors(sourceSettings.tagColors)
    }
  };
}

function normalizeTagColors(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const result = {};

  for (const [tag, color] of Object.entries(value)) {
    if (
      typeof tag === "string" &&
      typeof color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(color)
    ) {
      result[tag] = color;
    }
  }

  return result;
}

function parseLegacyText(value) {
  let text = String(value ?? "");
  let time = "";

  const timeMatch = text.match(/^([01]\d|2[0-3]):([0-5]\d)\s+/);

  if (timeMatch) {
    time = `${timeMatch[1]}:${timeMatch[2]}`;
    text = text.slice(timeMatch[0].length);
  }

  return { text, time };
}

function convertLegacyEntry(date, value) {
  if (!isValidDate(date)) {
    return null;
  }

  if (typeof value === "string" || typeof value === "number") {
    const parsed = parseLegacyText(value);

    if (!parsed.text.trim()) {
      return null;
    }

    return {
      id: createId(),
      date,
      time: parsed.time,
      text: parsed.text,
      category: "",
      tags: [],
      completed: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }

  if (value && typeof value === "object") {
    const text = String(value.text ?? value.title ?? value.content ?? "");
    const parsed = parseLegacyText(text);

    if (!parsed.text.trim()) {
      return null;
    }

    return normalizeTodo({
      id: value.id || createId(),
      date,
      time: value.time || parsed.time,
      text: parsed.text,
      category: value.category || "",
      tags: value.tags || [],
      completed: value.completed || value.done || false,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt
    });
  }

  return null;
}

function convertLegacyData(data, additionalTagColors = {}) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("JSONデータの形式が正しくありません。");
  }

  if (data.settings?.app && data.settings.app !== "todo-list") {
    throw new Error("ToDo Listsのデータではありません。");
  }

  if (data.settings?.version === "2.0" || Array.isArray(data.todos)) {
    const converted = normalizeV2Data(data);

    if (!converted) {
      throw new Error("v2.0データを読み込めませんでした。");
    }

    return converted;
  }

  let eventData = data.events;

  if (!eventData && !data.settings) {
    eventData = data;
  }

  if (
    !eventData ||
    typeof eventData !== "object" ||
    Array.isArray(eventData)
  ) {
    throw new Error("予定データが見つかりません。");
  }

  const convertedTodos = [];

  for (const [date, value] of Object.entries(eventData)) {
    const todo = convertLegacyEntry(date, value);

    if (todo) {
      convertedTodos.push(todo);
    }
  }

  const fileTagColors = data.settings?.tagColors || {};

  return {
    todos: convertedTodos,
    settings: {
      theme: "system",
      tagColors: {
        ...normalizeTagColors(fileTagColors),
        ...normalizeTagColors(additionalTagColors)
      }
    }
  };
}

function readJSON(value) {
  if (typeof value !== "string") {
    return value;
  }

  return JSON.parse(value);
}

function loadV2Storage() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (!raw) {
    return false;
  }

  try {
    const data = readJSON(raw);
    const normalized = normalizeV2Data(data);

    if (!normalized) {
      throw new Error("v2.0データの形式が正しくありません。");
    }

    todos = normalized.todos;
    settings = normalized.settings;

    return true;
  } catch (error) {
    console.error("v2.0データの読み込みに失敗しました:", error);
    elements.saveStatus.textContent = "v2.0データの読み込みに失敗しました";
    return false;
  }
}

function readLegacyTagColors() {
  try {
    const raw = localStorage.getItem(LEGACY_TAG_COLOR_KEY);

    if (!raw) {
      return {};
    }

    return normalizeTagColors(readJSON(raw));
  } catch (error) {
    console.warn("旧タグカラーを読み込めませんでした:", error);
    return {};
  }
}

function migrateLocalStorage() {
  if (localStorage.getItem(STORAGE_KEY) !== null) {
    const loaded = loadV2Storage();

    if (loaded) {
      elements.migrationStatus.textContent = "v2.0データを読み込みました";
    }

    return loaded;
  }

  for (const legacy of LEGACY_STORAGE_KEYS) {
    const raw = localStorage.getItem(legacy.key);

    if (!raw) {
      continue;
    }

    try {
      const oldData = readJSON(raw);
      const tagColors = legacy.version === "1.1"
        ? readLegacyTagColors()
        : {};

      const converted = convertLegacyData(oldData, tagColors);

      todos = converted.todos;
      settings = converted.settings;

      saveData();

      elements.migrationStatus.textContent =
        `v${legacy.version}のデータをv2.0へ移行しました`;

      return true;
    } catch (error) {
      console.error(
        `v${legacy.version}データの移行に失敗しました:`,
        error
      );
    }
  }

  elements.migrationStatus.textContent = "新しいデータとして開始します";
  return false;
}

function getBackupList() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    const parsed = raw ? JSON.parse(raw) : [];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function createBackup() {
  const current = localStorage.getItem(STORAGE_KEY);

  if (!current) {
    return;
  }

  const backups = getBackupList();

  if (backups[0]?.data === current) {
    return;
  }

  backups.unshift({
    savedAt: new Date().toISOString(),
    data: current
  });

  localStorage.setItem(
    BACKUP_KEY,
    JSON.stringify(backups.slice(0, MAX_BACKUPS))
  );
}

function buildData() {
  return {
    savedAt: new Date().toISOString(),
    todos,
    settings: {
      app: "todo-list",
      version: TODO_VERSION,
      theme: settings.theme,
      tagColors: settings.tagColors
    }
  };
}

function saveData() {
  const nextData = JSON.stringify(buildData());
  const previousData = localStorage.getItem(STORAGE_KEY);

  if (previousData && previousData !== nextData) {
    createBackup();
  }

  localStorage.setItem(STORAGE_KEY, nextData);
  elements.saveStatus.textContent =
    `保存済み ${new Date().toLocaleTimeString("ja-JP")}`;

  render();
}

function setTheme(theme) {
  settings.theme = ["system", "light", "dark"].includes(theme)
    ? theme
    : "system";

  document.documentElement.dataset.theme = settings.theme;
  elements.themeSelect.value = settings.theme;

  saveData();
}

function formatDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`);

  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short"
  }).format(date);
}

function isOverdue(todo) {
  return !todo.completed && todo.date < todayString();
}

function getCategories() {
  return [...new Set(
    todos
      .map((todo) => todo.category)
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, "ja"));
}

function updateCategoryOptions() {
  const categories = getCategories();
  const currentValue = elements.categoryFilter.value || currentCategory;

  elements.categoryFilter.innerHTML =
    '<option value="all">すべてのカテゴリ</option>' +
    categories.map((category) =>
      `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`
    ).join("");

  elements.categoryOptions.innerHTML = categories
    .map((category) =>
      `<option value="${escapeHTML(category)}"></option>`
    )
    .join("");

  elements.categoryFilter.value =
    categories.includes(currentValue) ? currentValue : "all";

  currentCategory = elements.categoryFilter.value;
}

function getVisibleTodos() {
  const search = elements.searchInput.value.trim().toLocaleLowerCase("ja");

  let result = todos.filter((todo) => {
    if (currentFilter === "today" && todo.date !== todayString()) {
      return false;
    }

    if (currentFilter === "active" && todo.completed) {
      return false;
    }

    if (currentFilter === "completed" && !todo.completed) {
      return false;
    }

    if (currentFilter === "overdue" && !isOverdue(todo)) {
      return false;
    }

    if (
      currentCategory !== "all" &&
      todo.category !== currentCategory
    ) {
      return false;
    }

    if (search) {
      const searchable = [
        todo.text,
        todo.category,
        ...todo.tags
      ].join(" ").toLocaleLowerCase("ja");

      if (!searchable.includes(search)) {
        return false;
      }
    }

    return true;
  });

  result.sort((a, b) => {
    switch (currentSort) {
      case "date-desc":
        return b.date.localeCompare(a.date) ||
          a.time.localeCompare(b.time);

      case "created-asc":
        return a.createdAt - b.createdAt;

      case "created-desc":
        return b.createdAt - a.createdAt;

      case "text-asc":
        return a.text.localeCompare(b.text, "ja");

      case "date-asc":
      default:
        return a.date.localeCompare(b.date) ||
          a.time.localeCompare(b.time);
    }
  });

  return result;
}

function renderStats() {
  const total = todos.length;
  const completed = todos.filter((todo) => todo.completed).length;
  const active = total - completed;
  const overdue = todos.filter(isOverdue).length;

  elements.totalCount.textContent = total;
  elements.activeCount.textContent = active;
  elements.completedCount.textContent = completed;
  elements.overdueCount.textContent = overdue;
}

function renderTodo(todo, index, groupTodos) {
  const overdue = isOverdue(todo);
  const category = todo.category
    ? `<span class="todo-category">${escapeHTML(todo.category)}</span>`
    : "";

  const tags = todo.tags.length
    ? `<div class="todo-tags">${
        todo.tags.map((tag) => {
          const color = settings.tagColors[tag] || "";
          const style = color
            ? ` style="--tag-color:${color}"`
            : "";

          return `<span class="todo-tag"${style}>${escapeHTML(tag)}</span>`;
        }).join("")
      }</div>`
    : "";

  const time = todo.time
    ? `<span class="todo-time">${escapeHTML(todo.time)}</span>`
    : "";

  const overdueLabel = overdue
    ? '<span class="overdue-label">期限切れ</span>'
    : "";

  const previousDisabled = index === 0 ? "disabled" : "";
  const nextDisabled = index === groupTodos.length - 1 ? "disabled" : "";

  return `
    <article class="todo-item ${todo.completed ? "completed" : ""} ${overdue ? "overdue" : ""}"
      data-id="${escapeHTML(todo.id)}">
      <input
        class="todo-check"
        type="checkbox"
        data-action="complete"
        data-id="${escapeHTML(todo.id)}"
        aria-label="完了状態を切り替える"
        ${todo.completed ? "checked" : ""}
      >

      <div class="todo-content">
        <div class="todo-meta">
          ${time}
          ${category}
          ${overdueLabel}
        </div>
        <p class="todo-text">${escapeHTML(todo.text)}</p>
        ${tags}
      </div>

      <div class="todo-actions">
        <button class="small-button" type="button"
          data-action="up" data-id="${escapeHTML(todo.id)}"
          aria-label="上へ移動" ${previousDisabled}>↑</button>
        <button class="small-button" type="button"
          data-action="down" data-id="${escapeHTML(todo.id)}"
          aria-label="下へ移動" ${nextDisabled}>↓</button>
        <button class="small-button" type="button"
          data-action="edit" data-id="${escapeHTML(todo.id)}">編集</button>
      </div>
    </article>
  `;
}

function render() {
  updateCategoryOptions();
  renderStats();

  const visibleTodos = getVisibleTodos();
  const grouped = new Map();

  for (const todo of visibleTodos) {
    if (!grouped.has(todo.date)) {
      grouped.set(todo.date, []);
    }

    grouped.get(todo.date).push(todo);
  }

  const dateGroups = [...grouped.entries()];

  if (currentSort === "date-desc") {
    dateGroups.reverse();
  } else if (currentSort !== "date-asc") {
    dateGroups.sort((a, b) => a[0].localeCompare(b[0]));
  }

  elements.todoList.innerHTML = dateGroups.map(([date, groupTodos]) => {
    return `
      <section class="date-group">
        <div class="date-heading">
          <h3>${escapeHTML(formatDate(date))}</h3>
          <small>${groupTodos.length}件</small>
        </div>
        ${groupTodos.map((todo, index) =>
          renderTodo(todo, index, groupTodos)
        ).join("")}
      </section>
    `;
  }).join("");

  elements.emptyMessage.hidden = visibleTodos.length !== 0;
  elements.resultCount.textContent = `${visibleTodos.length}件`;
}

function openAddDialog() {
  editingId = null;
  elements.form.reset();

  elements.dialogTitle.textContent = "TODOを追加";
  elements.todoId.value = "";
  elements.todoDate.value = todayString();
  elements.todoTime.value = "";
  elements.todoCategory.value = "";
  elements.todoTags.value = "";
  elements.todoCompleted.checked = false;
  elements.deleteButton.hidden = true;

  elements.dialog.showModal();
  elements.todoText.focus();
}

function openEditDialog(id) {
  const todo = todos.find((item) => item.id === id);

  if (!todo) {
    return;
  }

  editingId = id;
  elements.dialogTitle.textContent = "TODOを編集";
  elements.todoId.value = todo.id;
  elements.todoDate.value = todo.date;
  elements.todoTime.value = todo.time;
  elements.todoText.value = todo.text;
  elements.todoCategory.value = todo.category;
  elements.todoTags.value = todo.tags.join(", ");
  elements.todoCompleted.checked = todo.completed;
  elements.deleteButton.hidden = false;

  elements.dialog.showModal();
}

function closeDialog() {
  elements.dialog.close();
}

function saveTodo(event) {
  event.preventDefault();

  const date = elements.todoDate.value;
  const time = elements.todoTime.value;
  const text = elements.todoText.value.trim();

  if (!isValidDate(date) || !text) {
    return;
  }

  if (!isValidTime(time)) {
    return;
  }

  const now = Date.now();

  const todoData = {
    date,
    time,
    text,
    category: elements.todoCategory.value.trim(),
    tags: normalizeTags(elements.todoTags.value),
    completed: elements.todoCompleted.checked,
    updatedAt: now
  };

  if (editingId) {
    const index = todos.findIndex((todo) => todo.id === editingId);

    if (index !== -1) {
      todos[index] = {
        ...todos[index],
        ...todoData
      };
    }
  } else {
    todos.push({
      id: createId(),
      ...todoData,
      createdAt: now
    });
  }

  closeDialog();
  saveData();
}

function deleteTodo() {
  if (!editingId) {
    return;
  }

  const todo = todos.find((item) => item.id === editingId);

  if (!todo) {
    return;
  }

  if (!confirm("このTODOを削除しますか？")) {
    return;
  }

  todos = todos.filter((item) => item.id !== editingId);

  closeDialog();
  saveData();
}

function toggleCompleted(id, completed) {
  const todo = todos.find((item) => item.id === id);

  if (!todo) {
    return;
  }

  todo.completed = completed;
  todo.updatedAt = Date.now();

  saveData();
}

function moveTodo(id, direction) {
  const index = todos.findIndex((todo) => todo.id === id);

  if (index === -1) {
    return;
  }

  const current = todos[index];

  const sameDateIndexes = todos
    .map((todo, itemIndex) => ({ todo, itemIndex }))
    .filter((item) => item.todo.date === current.date)
    .map((item) => item.itemIndex);

  const position = sameDateIndexes.indexOf(index);
  const targetPosition = position + direction;

  if (
    targetPosition < 0 ||
    targetPosition >= sameDateIndexes.length
  ) {
    return;
  }

  const targetIndex = sameDateIndexes[targetPosition];

  [todos[index], todos[targetIndex]] =
    [todos[targetIndex], todos[index]];

  saveData();
}

function setFilter(filter) {
  currentFilter = filter;

  elements.filterButtons.querySelectorAll("[data-filter]").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.filter === currentFilter
    );
  });

  render();
}

function toggleMenu(force) {
  const shouldOpen = typeof force === "boolean"
    ? force
    : elements.controlPanel.hidden;

  elements.controlPanel.hidden = !shouldOpen;
  elements.menuToggle.setAttribute("aria-expanded", String(shouldOpen));
}

function downloadJSON(data, filename) {
  const blob = new Blob(
    [JSON.stringify(data, null, 2)],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  URL.revokeObjectURL(url);
}

function exportData() {
  const data = buildData();
  downloadJSON(data, `todo-list-${todayString()}.json`);
}

function exportBackup() {
  const backups = getBackupList();

  if (backups.length === 0) {
    alert("保存済みのバックアップはありません。");
    return;
  }

  downloadJSON({
    app: "todo-list",
    version: TODO_VERSION,
    exportedAt: new Date().toISOString(),
    backups
  }, `todo-list-backups-${todayString()}.json`);
}

function importDataFile(file) {
  if (!file) {
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      let converted;

      if (
        parsed.version === TODO_VERSION &&
        Array.isArray(parsed.todos)
      ) {
        converted = normalizeV2Data({
          todos: parsed.todos,
          settings: parsed.settings
        });
      } else {
        converted = convertLegacyData(parsed);
      }

      if (!converted) {
        throw new Error("データを変換できませんでした。");
      }

      const confirmed = confirm(
        `TODO ${converted.todos.length}件を読み込みます。\n` +
        "現在のv2.0データはバックアップに保存されます。"
      );

      if (!confirmed) {
        return;
      }

      createBackup();

      todos = converted.todos;
      settings = converted.settings;

      saveData();
      document.documentElement.dataset.theme = settings.theme;
      elements.themeSelect.value = settings.theme;

      elements.migrationStatus.textContent =
        "JSONデータを読み込みました";

      alert("データを読み込みました。");
    } catch (error) {
      console.error(error);
      alert(`読み込みに失敗しました。\n${error.message}`);
    } finally {
      elements.importFile.value = "";
    }
  };

  reader.onerror = () => {
    alert("ファイルを読み込めませんでした。");
    elements.importFile.value = "";
  };

  reader.readAsText(file);
}

function initializeEvents() {
  elements.menuToggle.addEventListener("click", () => {
    toggleMenu();
  });

  elements.menuClose.addEventListener("click", () => {
    toggleMenu(false);
  });

  elements.addButton.addEventListener("click", openAddDialog);

  elements.searchInput.addEventListener("input", render);

  elements.filterButtons.addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");

    if (button) {
      setFilter(button.dataset.filter);
    }
  });

  elements.categoryFilter.addEventListener("change", () => {
    currentCategory = elements.categoryFilter.value;
    render();
  });

  elements.sortSelect.addEventListener("change", () => {
    currentSort = elements.sortSelect.value;
    render();
  });

  elements.themeSelect.addEventListener("change", () => {
    setTheme(elements.themeSelect.value);
  });

  elements.form.addEventListener("submit", saveTodo);

  elements.dialogClose.addEventListener("click", closeDialog);
  elements.cancelButton.addEventListener("click", closeDialog);
  elements.deleteButton.addEventListener("click", deleteTodo);

  elements.todoList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");

    if (!button) {
      return;
    }

    const id = button.dataset.id;
    const action = button.dataset.action;

    if (action === "edit") {
      openEditDialog(id);
    } else if (action === "up") {
      moveTodo(id, -1);
    } else if (action === "down") {
      moveTodo(id, 1);
    }
  });

  elements.todoList.addEventListener("change", (event) => {
    const checkbox = event.target.closest('[data-action="complete"]');

    if (checkbox) {
      toggleCompleted(checkbox.dataset.id, checkbox.checked);
    }
  });

  elements.exportButton.addEventListener("click", exportData);

  elements.importButton.addEventListener("click", () => {
    elements.importFile.click();
  });

  elements.importFile.addEventListener("change", () => {
    importDataFile(elements.importFile.files[0]);
  });

  elements.backupButton.addEventListener("click", exportBackup);

  elements.dialog.addEventListener("click", (event) => {
    if (event.target === elements.dialog) {
      closeDialog();
    }
  });
}

function initialize() {
  const loaded = migrateLocalStorage();

  if (!loaded) {
    todos = [];
    settings = {
      theme: "system",
      tagColors: {}
    };
    saveData();
  }

  document.documentElement.dataset.theme = settings.theme;
  elements.themeSelect.value = settings.theme;

  initializeEvents();
  render();
}

initialize();
