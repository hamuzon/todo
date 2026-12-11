"use strict";

const TODO_VERSION = "2.0";
const STORAGE_KEY = "todo_events_V2.0";
const BACKUP_KEY = "todo_events_V2.0_backups";

const LEGACY_STORAGE_KEYS = [
  { version: "1.1", key: "todo_events_V1.1" },
  { version: "1.0", key: "todo_events" }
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
let initialized = false;

const el = {};

function bindElements() {
  const selectors = {
    menuToggle: "#menu-toggle",
    menuClose: "#menu-close",
    controlPanel: "#control-panel",
    addButton: "#add-button",
    searchInput: "#search-input",
    filterButtons: "#filter-buttons",
    categoryFilter: "#category-filter",
    sortSelect: "#sort-select",
    themeSelect: "#theme-select",
    todoList: "#todo-list",
    emptyMessage: "#empty-message",
    totalCount: "#total-count",
    activeCount: "#active-count",
    completedCount: "#completed-count",
    overdueCount: "#overdue-count",
    resultCount: "#result-count",
    saveStatus: "#save-status",
    migrationStatus: "#migration-status",
    dialog: "#todo-dialog",
    form: "#todo-form",
    dialogTitle: "#dialog-title",
    dialogClose: "#dialog-close",
    cancelButton: "#cancel-button",
    deleteButton: "#delete-button",
    todoId: "#todo-id",
    todoDate: "#todo-date",
    todoTime: "#todo-time",
    todoText: "#todo-text",
    todoCategory: "#todo-category",
    todoTags: "#todo-tags",
    todoCompleted: "#todo-completed",
    categoryOptions: "#category-options",
    exportButton: "#export-button",
    importButton: "#import-button",
    importFile: "#import-file",
    backupButton: "#backup-button"
  };

  for (const [key, selector] of Object.entries(selectors)) {
    el[key] = $(selector);

    if (!el[key]) {
      throw new Error(`HTML要素が見つかりません: ${selector}`);
    }
  }
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function todayString() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function isValidDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day;
}

function isValidTime(value) {
  return value === "" ||
    (
      typeof value === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    );
}

function normalizeTags(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,、，]/)
      : [];

  return [
    ...new Set(
      source
        .map((tag) => String(tag).trim())
        .filter(Boolean)
    )
  ];
}

function normalizeTagColors(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return {};
  }

  const result = {};

  for (const [tag, color] of Object.entries(value)) {
    if (
      typeof color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(color)
    ) {
      result[tag] = color;
    }
  }

  return result;
}

function normalizeTodo(todo) {
  if (!todo || typeof todo !== "object") {
    return null;
  }

  const date = String(todo.date ?? "");
  const text = String(
    todo.text ?? todo.title ?? todo.content ?? ""
  );
  const time = String(todo.time ?? "");

  if (
    !isValidDate(date) ||
    !text.trim() ||
    !isValidTime(time)
  ) {
    return null;
  }

  return {
    id: String(todo.id || createId()),
    date,
    time,
    text,
    category: String(todo.category ?? "").trim(),
    tags: normalizeTags(todo.tags),
    completed: Boolean(todo.completed ?? todo.done),
    createdAt: Number(todo.createdAt) || Date.now(),
    updatedAt: Number(todo.updatedAt) || Date.now(),
    order: Number.isFinite(Number(todo.order))
      ? Number(todo.order)
      : 0
  };
}

function normalizeV2Data(data) {
  if (
    !data ||
    typeof data !== "object" ||
    !Array.isArray(data.todos)
  ) {
    return null;
  }

  const sourceSettings =
    data.settings && typeof data.settings === "object"
      ? data.settings
      : {};

  return {
    todos: data.todos.map(normalizeTodo).filter(Boolean),
    settings: {
      theme: ["system", "light", "dark"].includes(
        sourceSettings.theme
      )
        ? sourceSettings.theme
        : "system",
      tagColors: normalizeTagColors(sourceSettings.tagColors)
    }
  };
}

function parseLegacyText(value) {
  let text = String(value ?? "");
  let time = "";

  const match = text.match(/^([01]\d|2[0-3]):([0-5]\d)\s+/);

  if (match) {
    time = `${match[1]}:${match[2]}`;
    text = text.slice(match[0].length);
  }

  return { text, time };
}

function convertLegacyEntry(date, value) {
  if (!isValidDate(date)) {
    return null;
  }

  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    const parsed = parseLegacyText(value);

    if (!parsed.text.trim()) {
      return null;
    }

    return normalizeTodo({
      date,
      time: parsed.time,
      text: parsed.text
    });
  }

  if (value && typeof value === "object") {
    const parsed = parseLegacyText(
      value.text ?? value.title ?? value.content ?? ""
    );

    return normalizeTodo({
      ...value,
      date,
      text: parsed.text,
      time: value.time || parsed.time
    });
  }

  return null;
}

function convertLegacyData(data, extraTagColors = {}) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw new Error("JSONデータの形式が正しくありません。");
  }

  if (
    data.settings?.app &&
    data.settings.app !== "todo-list"
  ) {
    throw new Error("ToDo Listsのデータではありません。");
  }

  if (Array.isArray(data.todos)) {
    const normalized = normalizeV2Data(data);

    if (!normalized) {
      throw new Error("v2.0データを読み込めません。");
    }

    return normalized;
  }

  const events = data.events ??
    (data.settings ? null : data);

  if (
    !events ||
    typeof events !== "object" ||
    Array.isArray(events)
  ) {
    throw new Error("TODOデータが見つかりません。");
  }

  const converted = [];

  for (const [date, value] of Object.entries(events)) {
    const todo = convertLegacyEntry(date, value);

    if (todo) {
      converted.push(todo);
    }
  }

  return {
    todos: converted,
    settings: {
      theme: "system",
      tagColors: {
        ...normalizeTagColors(data.settings?.tagColors),
        ...normalizeTagColors(extraTagColors)
      }
    }
  };
}

function readJSON(raw) {
  return typeof raw === "string"
    ? JSON.parse(raw)
    : raw;
}

function loadV2Storage() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (!raw) {
    return false;
  }

  const data = normalizeV2Data(readJSON(raw));

  if (!data) {
    throw new Error("v2.0データの形式が正しくありません。");
  }

  todos = data.todos;
  settings = data.settings;

  return true;
}

function readLegacyTagColors() {
  try {
    const raw = localStorage.getItem(LEGACY_TAG_COLOR_KEY);

    return raw
      ? normalizeTagColors(readJSON(raw))
      : {};
  } catch (error) {
    console.warn(
      "旧タグカラーを読み込めませんでした。",
      error
    );

    return {};
  }
}

function migrateLocalStorage() {
  if (localStorage.getItem(STORAGE_KEY) !== null) {
    try {
      if (loadV2Storage()) {
        el.migrationStatus.textContent =
          "v2.0データを読み込みました";

        return true;
      }
    } catch (error) {
      console.error(
        "v2.0データの読み込みに失敗しました。",
        error
      );

      el.migrationStatus.textContent =
        "v2.0データの読み込みに失敗しました";
    }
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

      const converted = convertLegacyData(
        oldData,
        tagColors
      );

      todos = converted.todos;
      settings = converted.settings;

      saveData(false);

      el.migrationStatus.textContent =
        `v${legacy.version}からv2.0へ移行しました`;

      return true;
    } catch (error) {
      console.error(
        `v${legacy.version}の移行に失敗しました。`,
        error
      );
    }
  }

  el.migrationStatus.textContent =
    "新しいデータとして開始します";

  return false;
}

function getBackupList() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    const list = raw ? JSON.parse(raw) : [];

    return Array.isArray(list) ? list : [];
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

function saveData(makeBackup = true) {
  const previous = localStorage.getItem(STORAGE_KEY);

  if (makeBackup && previous) {
    createBackup();
  }

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(buildData())
  );

  el.saveStatus.textContent =
    `保存済み ${new Date().toLocaleTimeString("ja-JP")}`;

  render();
}

function setTheme(theme) {
  settings.theme = ["system", "light", "dark"].includes(theme)
    ? theme
    : "system";

  document.documentElement.dataset.theme =
    settings.theme;

  el.themeSelect.value = settings.theme;

  saveData();
}

function formatDate(value) {
  const [year, month, day] = value.split("-").map(Number);

  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short"
  }).format(
    new Date(year, month - 1, day)
  );
}

function isOverdue(todo) {
  return !todo.completed &&
    todo.date < todayString();
}

function getCategories() {
  return [
    ...new Set(
      todos
        .map((todo) => todo.category)
        .filter(Boolean)
    )
  ].sort((a, b) => a.localeCompare(b, "ja"));
}

function updateCategoryOptions() {
  const categories = getCategories();
  const selected = currentCategory;

  el.categoryFilter.innerHTML =
    '<option value="all">すべてのカテゴリ</option>' +
    categories.map((category) =>
      `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`
    ).join("");

  el.categoryOptions.innerHTML =
    categories.map((category) =>
      `<option value="${escapeHTML(category)}"></option>`
    ).join("");

  currentCategory = categories.includes(selected)
    ? selected
    : "all";

  el.categoryFilter.value = currentCategory;
}

function getVisibleTodos() {
  const search = el.searchInput.value
    .trim()
    .toLocaleLowerCase("ja");

  let result = todos.filter((todo) => {
    if (
      currentFilter === "today" &&
      todo.date !== todayString()
    ) {
      return false;
    }

    if (
      currentFilter === "active" &&
      todo.completed
    ) {
      return false;
    }

    if (
      currentFilter === "completed" &&
      !todo.completed
    ) {
      return false;
    }

    if (
      currentFilter === "overdue" &&
      !isOverdue(todo)
    ) {
      return false;
    }

    if (
      currentCategory !== "all" &&
      todo.category !== currentCategory
    ) {
      return false;
    }

    if (search) {
      const content = [
        todo.text,
        todo.category,
        ...todo.tags
      ].join(" ").toLocaleLowerCase("ja");

      if (!content.includes(search)) {
        return false;
      }
    }

    return true;
  });

  result.sort((a, b) => {
    if (currentSort === "date-desc") {
      return b.date.localeCompare(a.date) ||
        a.order - b.order ||
        a.time.localeCompare(b.time);
    }

    if (currentSort === "created-asc") {
      return a.createdAt - b.createdAt;
    }

    if (currentSort === "created-desc") {
      return b.createdAt - a.createdAt;
    }

    if (currentSort === "text-asc") {
      return a.text.localeCompare(b.text, "ja");
    }

    if (currentSort === "manual") {
      return a.date.localeCompare(b.date) ||
        a.order - b.order ||
        a.createdAt - b.createdAt;
    }

    return a.date.localeCompare(b.date) ||
      a.order - b.order ||
      a.time.localeCompare(b.time);
  });

  return result;
}

function renderStats() {
  const total = todos.length;
  const completed = todos.filter(
    (todo) => todo.completed
  ).length;

  el.totalCount.textContent = total;
  el.activeCount.textContent = total - completed;
  el.completedCount.textContent = completed;

  el.overdueCount.textContent =
    todos.filter(isOverdue).length;
}

function renderTodo(todo, index, group) {
  const overdue = isOverdue(todo);

  const tags = todo.tags.length
    ? `<div class="todo-tags">${todo.tags.map((tag) => {
        const color = settings.tagColors[tag];

        const style = color
          ? ` style="--tag-color:${color};--tag-bg:${color}22"`
          : "";

        return `<span class="todo-tag"${style}>${escapeHTML(tag)}</span>`;
      }).join("")}</div>`
    : "";

  return `
    <article class="todo-item ${todo.completed ? "completed" : ""} ${overdue ? "overdue" : ""}">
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
          ${todo.time
            ? `<span class="todo-time">${escapeHTML(todo.time)}</span>`
            : ""}
          ${todo.category
            ? `<span class="todo-category">${escapeHTML(todo.category)}</span>`
            : ""}
          ${overdue
            ? '<span class="overdue-label">期限切れ</span>'
            : ""}
        </div>

        <p class="todo-text">${escapeHTML(todo.text)}</p>

        ${tags}
      </div>

      <div class="todo-actions">
        <button
          class="small-button"
          type="button"
          data-action="up"
          data-id="${escapeHTML(todo.id)}"
          aria-label="上へ移動"
          ${index === 0 ? "disabled" : ""}
        >↑</button>

        <button
          class="small-button"
          type="button"
          data-action="down"
          data-id="${escapeHTML(todo.id)}"
          aria-label="下へ移動"
          ${index === group.length - 1 ? "disabled" : ""}
        >↓</button>

        <button
          class="small-button"
          type="button"
          data-action="edit"
          data-id="${escapeHTML(todo.id)}"
        >編集</button>
      </div>
    </article>
  `;
}

function render() {
  updateCategoryOptions();
  renderStats();

  const visible = getVisibleTodos();
  const groups = new Map();

  for (const todo of visible) {
    if (!groups.has(todo.date)) {
      groups.set(todo.date, []);
    }

    groups.get(todo.date).push(todo);
  }

  let entries = [...groups.entries()];

  if (currentSort === "date-desc") {
    entries.reverse();
  }

  el.todoList.innerHTML = entries.map(([date, group]) => `
    <section class="date-group">
      <div class="date-heading">
        <h3>${escapeHTML(formatDate(date))}</h3>
        <small>${group.length}件</small>
      </div>

      ${group.map((todo, index) =>
        renderTodo(todo, index, group)
      ).join("")}
    </section>
  `).join("");

  el.emptyMessage.hidden = visible.length !== 0;
  el.resultCount.textContent = `${visible.length}件`;
}

function openAddDialog() {
  editingId = null;

  el.form.reset();

  el.dialogTitle.textContent = "TODOを追加";
  el.todoId.value = "";
  el.todoDate.value = todayString();
  el.todoTime.value = "";

  el.deleteButton.hidden = true;

  el.dialog.showModal();
  el.todoText.focus();
}

function openEditDialog(id) {
  const todo = todos.find(
    (item) => item.id === id
  );

  if (!todo) {
    return;
  }

  editingId = id;

  el.dialogTitle.textContent = "TODOを編集";
  el.todoId.value = todo.id;
  el.todoDate.value = todo.date;
  el.todoTime.value = todo.time;
  el.todoText.value = todo.text;
  el.todoCategory.value = todo.category;
  el.todoTags.value = todo.tags.join(", ");
  el.todoCompleted.checked = todo.completed;

  el.deleteButton.hidden = false;

  el.dialog.showModal();
}

function closeDialog() {
  if (el.dialog.open) {
    el.dialog.close();
  }
}

function saveTodo(event) {
  event.preventDefault();

  const date = el.todoDate.value;
  const time = el.todoTime.value;
  const text = el.todoText.value.trim();

  if (
    !isValidDate(date) ||
    !isValidTime(time) ||
    !text
  ) {
    alert("日付・時刻・内容を確認してください。");
    return;
  }

  const now = Date.now();

  const data = {
    date,
    time,
    text,
    category: el.todoCategory.value.trim(),
    tags: normalizeTags(el.todoTags.value),
    completed: el.todoCompleted.checked,
    updatedAt: now
  };

  if (editingId) {
    const index = todos.findIndex(
      (todo) => todo.id === editingId
    );

    if (index !== -1) {
      todos[index] = {
        ...todos[index],
        ...data
      };
    }
  } else {
    const maxOrder = todos
      .filter((todo) => todo.date === date)
      .reduce(
        (max, todo) => Math.max(max, todo.order),
        -1
      );

    todos.push({
      id: createId(),
      ...data,
      createdAt: now,
      order: maxOrder + 1
    });
  }

  closeDialog();
  saveData();
}

function deleteTodo() {
  if (!editingId) {
    return;
  }

  if (!confirm("このTODOを削除しますか？")) {
    return;
  }

  todos = todos.filter(
    (todo) => todo.id !== editingId
  );

  closeDialog();
  saveData();
}

function toggleCompleted(id, completed) {
  const todo = todos.find(
    (item) => item.id === id
  );

  if (!todo) {
    return;
  }

  todo.completed = completed;
  todo.updatedAt = Date.now();

  saveData();
}

function moveTodo(id, direction) {
  const todo = todos.find(
    (item) => item.id === id
  );

  if (!todo) {
    return;
  }

  const group = todos
    .filter((item) => item.date === todo.date)
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.createdAt - b.createdAt
    );

  const index = group.findIndex(
    (item) => item.id === id
  );

  const target = index + direction;

  if (
    target < 0 ||
    target >= group.length
  ) {
    return;
  }

  const first = group[index];
  const second = group[target];

  const temporary = first.order;

  first.order = second.order;
  second.order = temporary;

  saveData();
}

function setFilter(filter) {
  currentFilter = filter;

  el.filterButtons
    .querySelectorAll("[data-filter]")
    .forEach((button) => {
      button.classList.toggle(
        "active",
        button.dataset.filter === filter
      );
    });

  render();
}

function toggleMenu(force) {
  const open = typeof force === "boolean"
    ? force
    : el.controlPanel.hidden;

  el.controlPanel.hidden = !open;

  el.menuToggle.setAttribute(
    "aria-expanded",
    String(open)
  );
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

  setTimeout(
    () => URL.revokeObjectURL(url),
    1000
  );
}

function exportData() {
  downloadJSON(
    buildData(),
    `todo-list-${todayString()}.json`
  );
}

function exportBackup() {
  const backups = getBackupList();

  if (!backups.length) {
    alert("保存済みバックアップはありません。");
    return;
  }

  downloadJSON(
    {
      app: "todo-list",
      version: TODO_VERSION,
      exportedAt: new Date().toISOString(),
      backups
    },
    `todo-list-backups-${todayString()}.json`
  );
}

function importDataFile(file) {
  if (!file) {
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const converted = convertLegacyData(parsed);

      if (!confirm(
        `TODO ${converted.todos.length}件を読み込みます。\n現在のデータはバックアップされます。`
      )) {
        return;
      }

      createBackup();

      todos = converted.todos;
      settings = converted.settings;

      document.documentElement.dataset.theme =
        settings.theme;

      el.themeSelect.value = settings.theme;

      saveData(false);

      el.migrationStatus.textContent =
        "JSONデータを読み込みました";

      alert("読み込みが完了しました。");
    } catch (error) {
      console.error(error);

      alert(
        `読み込みに失敗しました。\n${error.message}`
      );
    } finally {
      el.importFile.value = "";
    }
  };

  reader.onerror = () => {
    alert("ファイルを読み込めませんでした。");
    el.importFile.value = "";
  };

  reader.readAsText(file);
}

function initialize() {
  if (initialized) {
    return;
  }

  initialized = true;

  try {
    bindElements();

    const loaded = migrateLocalStorage();

    if (!loaded) {
      todos = [];
      settings = {
        theme: "system",
        tagColors: {}
      };
    }

    document.documentElement.dataset.theme =
      settings.theme;

    el.themeSelect.value = settings.theme;

    el.menuToggle.addEventListener(
      "click",
      () => toggleMenu()
    );

    el.menuClose.addEventListener(
      "click",
      () => toggleMenu(false)
    );

    el.addButton.addEventListener(
      "click",
      openAddDialog
    );

    el.searchInput.addEventListener(
      "input",
      render
    );

    el.categoryFilter.addEventListener(
      "change",
      (event) => {
        currentCategory = event.target.value;
        render();
      }
    );

    el.sortSelect.addEventListener(
      "change",
      (event) => {
        currentSort = event.target.value;
        render();
      }
    );

    el.themeSelect.addEventListener(
      "change",
      (event) => {
        setTheme(event.target.value);
      }
    );

    el.filterButtons.addEventListener(
      "click",
      (event) => {
        const button = event.target.closest(
          "[data-filter]"
        );

        if (button) {
          setFilter(button.dataset.filter);
        }
      }
    );

    el.todoList.addEventListener(
      "click",
      (event) => {
        const button = event.target.closest(
          "[data-action]"
        );

        if (!button) {
          return;
        }

        const id = button.dataset.id;
        const action = button.dataset.action;

        if (action === "edit") {
          openEditDialog(id);
        }

        if (action === "up") {
          moveTodo(id, -1);
        }

        if (action === "down") {
          moveTodo(id, 1);
        }
      }
    );

    el.todoList.addEventListener(
      "change",
      (event) => {
        const checkbox = event.target.closest(
          'input[data-action="complete"]'
        );

        if (checkbox) {
          toggleCompleted(
            checkbox.dataset.id,
            checkbox.checked
          );
        }
      }
    );

    el.form.addEventListener(
      "submit",
      saveTodo
    );

    el.dialogClose.addEventListener(
      "click",
      closeDialog
    );

    el.cancelButton.addEventListener(
      "click",
      closeDialog
    );

    el.deleteButton.addEventListener(
      "click",
      deleteTodo
    );

    el.exportButton.addEventListener(
      "click",
      exportData
    );

    el.backupButton.addEventListener(
      "click",
      exportBackup
    );

    el.importButton.addEventListener(
      "click",
      () => el.importFile.click()
    );

    el.importFile.addEventListener(
      "change",
      (event) => {
        importDataFile(event.target.files[0]);
      }
    );

    render();

    el.saveStatus.textContent = "準備完了";

    console.info(
      "ToDo Lists v2.0 initialized"
    );
  } catch (error) {
    console.error(
      "初期化に失敗しました:",
      error
    );

    const status = document.querySelector(
      "#save-status"
    );

    if (status) {
      status.textContent =
        `起動エラー: ${error.message}`;
    }

    const migrationStatus = document.querySelector(
      "#migration-status"
    );

    if (migrationStatus) {
      migrationStatus.textContent =
        "起動に失敗しました。HTMLとJavaScriptを確認してください。";
    }

    initialized = false;
  }
}

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initialize,
    { once: true }
  );
} else {
  initialize();
}
