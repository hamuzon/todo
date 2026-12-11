"use strict";

const TODO_VERSION = "2.0";
const STORAGE_KEY = "todo_events_V2.0";
const BACKUP_KEY = "todo_events_V2.0_backups";
const MAX_BACKUPS = 10;

const elements = {};

let todos = [];
let currentFilter = "all";
let currentSort = "date-asc";
let currentTheme = "system";
let storageLoadError = false;

let dataId = null;
let dataCreatedAt = null;
let dataUpdatedAt = null;

function unixTime() {
  return Math.floor(Date.now() / 1000);
}

function createUUID() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, character => {
    const random = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
    const value = character === "x" ? random : (random & 3) | 8;
    return value.toString(16);
  });
}

function createInternalId() {
  return `${unixTime()}-${createUUID()}`;
}

function bindElements() {
  const selectors = {
    addButton: "#add-button",
    exportButton: "#export-button",
    importButton: "#import-button",
    importFile: "#import-file",
    menuToggle: "#menu-toggle",
    controlPanel: "#control-panel",
    menuClose: "#menu-close",
    searchInput: "#search-input",
    filterButtons: "#filter-buttons",
    categoryFilter: "#category-filter",
    sortSelect: "#sort-select",
    themeSelect: "#theme-select",
    backupButton: "#backup-button",
    totalCount: "#total-count",
    activeCount: "#active-count",
    completedCount: "#completed-count",
    overdueCount: "#overdue-count",
    resultCount: "#result-count",
    todoList: "#todo-list",
    emptyMessage: "#empty-message",
    saveStatus: "#save-status",
    todoDialog: "#todo-dialog",
    todoForm: "#todo-form",
    dialogTitle: "#dialog-title",
    dialogClose: "#dialog-close",
    todoId: "#todo-id",
    todoDate: "#todo-date",
    todoStartTime: "#todo-start-time",
    todoEndTime: "#todo-end-time",
    todoDeadline: "#todo-deadline",
    todoText: "#todo-text",
    todoCategory: "#todo-category",
    todoTags: "#todo-tags",
    todoCompleted: "#todo-completed",
    categoryOptions: "#category-options",
    deleteButton: "#delete-button",
    cancelButton: "#cancel-button"
  };

  for (const [key, selector] of Object.entries(selectors)) {
    const element = document.querySelector(selector);

    if (!element) {
      throw new Error(`HTML要素が見つかりません: ${selector}`);
    }

    elements[key] = element;
  }
}

function getToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00`);

  return !Number.isNaN(date.getTime()) &&
    date.getFullYear() === Number(value.slice(0, 4)) &&
    date.getMonth() + 1 === Number(value.slice(5, 7)) &&
    date.getDate() === Number(value.slice(8, 10));
}

function isValidOptionalDate(value) {
  return value === "" || isValidDate(value);
}

function isValidTime(value) {
  return value === "" ||
    (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => {
    const replacements = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };

    return replacements[character];
  });
}

function normalizeTags(value) {
  if (Array.isArray(value)) {
    return [...new Set(value.map(tag => String(tag).trim()).filter(Boolean))];
  }

  if (typeof value === "string") {
    return [...new Set(value.split(/[,、，]/).map(tag => tag.trim()).filter(Boolean))];
  }

  return [];
}

function normalizeTimestamp(value, fallback) {
  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return fallback;
  }

  return Math.floor(number);
}

function normalizeTodo(item, index = 0) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error(`${index + 1}件目のTODOデータが不正です。`);
  }

  const date = String(item.date ?? "");
  const deadline = String(item.deadline ?? "");
  const text = String(item.text ?? item.title ?? "").trim();
  const startTime = String(item.startTime ?? item.time ?? "");
  const endTime = String(item.endTime ?? "");

  if (!isValidDate(date)) {
    throw new Error(`${index + 1}件目の予定日が不正です。`);
  }

  if (!isValidOptionalDate(deadline)) {
    throw new Error(`${index + 1}件目の期限日が不正です。`);
  }

  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    throw new Error(`${index + 1}件目の時刻が不正です。`);
  }

  if (!text) {
    throw new Error(`${index + 1}件目のTODO内容が空です。`);
  }

  const timestamp = unixTime();

  return {
    id: String(item.id || createInternalId()),
    date,
    startTime,
    endTime,
    deadline,
    text,
    category: String(item.category ?? "").trim(),
    tags: normalizeTags(item.tags),
    completed: Boolean(item.completed),
    createdAt: normalizeTimestamp(item.createdAt, timestamp),
    updatedAt: normalizeTimestamp(item.updatedAt, timestamp),
    order: Number.isFinite(Number(item.order)) ? Number(item.order) : index
  };
}

function normalizeData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("JSONデータの形式が正しくありません。");
  }

  if (data.app && data.app !== "todo-list") {
    throw new Error("ToDo Listsのデータではありません。");
  }

  if (data.version && String(data.version) !== TODO_VERSION) {
    throw new Error(`対応していないバージョンです: ${data.version}`);
  }

  if (!Array.isArray(data.todos)) {
    throw new Error("TODO一覧が見つかりません。");
  }

  const timestamp = unixTime();
  const normalizedTodos = data.todos.map(normalizeTodo);
  const ids = new Set();

  for (const todo of normalizedTodos) {
    if (ids.has(todo.id)) {
      todo.id = createInternalId();
    }

    ids.add(todo.id);
  }

  return {
    todos: normalizedTodos,
    id: typeof data.id === "string" && data.id
      ? data.id
      : createInternalId(),
    createdAt: normalizeTimestamp(data.createdAt, timestamp),
    updatedAt: normalizeTimestamp(data.updatedAt, timestamp),
    settings: {
      theme: ["system", "light", "dark"].includes(data.settings?.theme)
        ? data.settings.theme
        : "system",
      sort: [
        "date-asc",
        "date-desc",
        "deadline-asc",
        "deadline-desc",
        "created-asc",
        "created-desc",
        "text-asc",
        "manual"
      ].includes(data.settings?.sort)
        ? data.settings.sort
        : "date-asc"
    }
  };
}

function loadStorage() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (!raw) {
    todos = [];
    dataId = createInternalId();
    dataCreatedAt = unixTime();
    dataUpdatedAt = dataCreatedAt;
    return;
  }

  try {
    const parsed = JSON.parse(raw);
    const normalized = normalizeData(parsed);

    todos = normalized.todos;
    dataId = normalized.id;
    dataCreatedAt = normalized.createdAt;
    dataUpdatedAt = normalized.updatedAt;
    currentTheme = normalized.settings.theme;
    currentSort = normalized.settings.sort;
  } catch (error) {
    storageLoadError = true;
    todos = [];
    console.error("保存データの読み込みに失敗しました。", error);
    setStatus("保存データを読み込めません。元データを保護しています。");
  }
}

function createData() {
  const timestamp = unixTime();

  return {
    app: "todo-list",
    version: TODO_VERSION,
    id: dataId,
    createdAt: dataCreatedAt,
    updatedAt: timestamp,
    todos: todos.map(todo => ({
      ...todo,
      tags: [...todo.tags]
    })),
    settings: {
      theme: currentTheme,
      sort: currentSort
    }
  };
}

function saveBackupSnapshot() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return;
    }

    let backups = [];

    try {
      backups = JSON.parse(localStorage.getItem(BACKUP_KEY) || "[]");
    } catch {
      backups = [];
    }

    if (!Array.isArray(backups)) {
      backups = [];
    }

    backups.unshift({
      savedAt: unixTime(),
      data: JSON.parse(raw)
    });

    localStorage.setItem(
      BACKUP_KEY,
      JSON.stringify(backups.slice(0, MAX_BACKUPS))
    );
  } catch (error) {
    console.warn("バックアップを作成できませんでした。", error);
  }
}

function saveData() {
  if (storageLoadError) {
    setStatus("保存停止中：元の保存データを保護しています。");
    return false;
  }

  try {
    const previousUpdatedAt = dataUpdatedAt;
    const timestamp = unixTime();

    dataUpdatedAt = timestamp;

    const data = createData();
    data.updatedAt = timestamp;

    saveBackupSnapshot();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    setStatus(`保存しました ${new Date().toLocaleTimeString("ja-JP")}`);
    return true;
  } catch (error) {
    console.error("保存に失敗しました。", error);
    setStatus("保存に失敗しました。ストレージ容量を確認してください。");
    return false;
  }
}

function setStatus(message) {
  if (elements.saveStatus) {
    elements.saveStatus.textContent = message;
  }
}

function applyTheme(theme, shouldSave = false) {
  currentTheme = ["system", "light", "dark"].includes(theme)
    ? theme
    : "system";

  let actualTheme = currentTheme;

  if (currentTheme === "system") {
    actualTheme = matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  document.documentElement.dataset.theme = actualTheme;
  document.documentElement.style.colorScheme = actualTheme;

  if (elements.themeSelect) {
    elements.themeSelect.value = currentTheme;
  }

  if (shouldSave) {
    saveData();
  }
}

function isOverdue(todo) {
  return !todo.completed && Boolean(todo.deadline) && todo.deadline < getToday();
}

function formatDate(dateString) {
  if (!isValidDate(dateString)) {
    return dateString;
  }

  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short"
  }).format(new Date(`${dateString}T00:00:00`));
}

function formatTime(todo) {
  const start = todo.startTime;
  const end = todo.endTime;

  if (start && end) return `${start} ～ ${end}`;
  if (start) return start;
  if (end) return `～ ${end}`;

  return "";
}

function getCategories() {
  return [...new Set(
    todos.map(todo => todo.category.trim()).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, "ja"));
}

function renderCategories() {
  const categories = getCategories();
  const selected = elements.categoryFilter.value || "all";

  elements.categoryFilter.innerHTML = [
    '<option value="all">すべてのカテゴリ</option>',
    ...categories.map(category =>
      `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`
    )
  ].join("");

  elements.categoryFilter.value = categories.includes(selected) ? selected : "all";

  elements.categoryOptions.innerHTML = categories
    .map(category => `<option value="${escapeHTML(category)}"></option>`)
    .join("");
}

function getVisibleTodos() {
  const search = elements.searchInput.value.trim().toLocaleLowerCase();
  const category = elements.categoryFilter.value;

  let result = todos.filter(todo => {
    if (currentFilter === "today" && todo.date !== getToday()) return false;
    if (currentFilter === "active" && todo.completed) return false;
    if (currentFilter === "completed" && !todo.completed) return false;
    if (currentFilter === "overdue" && !isOverdue(todo)) return false;
    if (category !== "all" && todo.category !== category) return false;

    if (search) {
      const searchable = [
        todo.text,
        todo.category,
        todo.deadline,
        ...todo.tags
      ].join(" ").toLocaleLowerCase();

      if (!searchable.includes(search)) return false;
    }

    return true;
  });

  const dateCompare = (a, b) => {
    const dateResult = a.date.localeCompare(b.date);
    if (dateResult !== 0) return dateResult;

    const aTime = a.startTime || a.endTime || "99:99";
    const bTime = b.startTime || b.endTime || "99:99";

    return aTime.localeCompare(bTime) || a.order - b.order;
  };

  switch (currentSort) {
    case "date-asc":
      result.sort(dateCompare);
      break;
    case "date-desc":
      result.sort((a, b) => dateCompare(b, a));
      break;
    case "deadline-asc":
      result.sort((a, b) =>
        (a.deadline || "9999-99-99").localeCompare(b.deadline || "9999-99-99")
      );
      break;
    case "deadline-desc":
      result.sort((a, b) =>
        (b.deadline || "").localeCompare(a.deadline || "")
      );
      break;
    case "created-asc":
      result.sort((a, b) => a.createdAt - b.createdAt);
      break;
    case "created-desc":
      result.sort((a, b) => b.createdAt - a.createdAt);
      break;
    case "text-asc":
      result.sort((a, b) => a.text.localeCompare(b.text, "ja"));
      break;
    case "manual":
      result.sort((a, b) => a.order - b.order);
      break;
  }

  return result;
}

function renderStatistics() {
  const total = todos.length;
  const completed = todos.filter(todo => todo.completed).length;
  const overdue = todos.filter(isOverdue).length;

  elements.totalCount.textContent = total;
  elements.activeCount.textContent = total - completed;
  elements.completedCount.textContent = completed;
  elements.overdueCount.textContent = overdue;
}

function renderTodo(todo, index, groupTodos) {
  const time = formatTime(todo);
  const overdue = isOverdue(todo);

  const category = todo.category
    ? `<span class="todo-category">${escapeHTML(todo.category)}</span>`
    : "";

  const timeHTML = time
    ? `<span class="todo-time">🕒 ${escapeHTML(time)}</span>`
    : "";

  const deadlineHTML = todo.deadline
    ? `<span class="todo-deadline ${overdue ? "overdue" : ""}">期限：${escapeHTML(formatDate(todo.deadline))}</span>`
    : "";

  const tags = todo.tags
    .map(tag => `<span class="todo-tag">#${escapeHTML(tag)}</span>`)
    .join("");

  const overdueHTML = overdue
    ? '<span class="overdue-label">期限切れ</span>'
    : "";

  const upButton = index > 0
    ? `<button type="button" data-action="up" data-id="${escapeHTML(todo.id)}" aria-label="上へ移動">↑</button>`
    : "";

  const downButton = index < groupTodos.length - 1
    ? `<button type="button" data-action="down" data-id="${escapeHTML(todo.id)}" aria-label="下へ移動">↓</button>`
    : "";

  return `
    <article class="todo-item ${todo.completed ? "completed" : ""}">
      <input
        class="todo-check"
        type="checkbox"
        data-action="toggle"
        data-id="${escapeHTML(todo.id)}"
        aria-label="完了状態を変更"
        ${todo.completed ? "checked" : ""}
      >

      <div class="todo-content">
        <div class="todo-title-row">
          <span class="todo-text">${escapeHTML(todo.text)}</span>
          ${overdueHTML}
        </div>

        <div class="todo-meta">
          ${timeHTML}
          ${deadlineHTML}
          ${category}
          ${tags ? `<span class="todo-tags">${tags}</span>` : ""}
        </div>
      </div>

      <div class="todo-actions">
        ${upButton}
        ${downButton}
        <button type="button" class="edit-button" data-action="edit" data-id="${escapeHTML(todo.id)}">編集</button>
      </div>
    </article>
  `;
}

function renderTodoList() {
  const visibleTodos = getVisibleTodos();
  const groups = new Map();

  for (const todo of visibleTodos) {
    if (!groups.has(todo.date)) groups.set(todo.date, []);
    groups.get(todo.date).push(todo);
  }

  let html = "";

  for (const [date, groupTodos] of groups) {
    html += `
      <section class="date-group">
        <h3 class="date-heading">
          ${escapeHTML(formatDate(date))}
          <span class="date-heading-count">${groupTodos.length}件</span>
        </h3>
        ${groupTodos.map((todo, index) => renderTodo(todo, index, groupTodos)).join("")}
      </section>
    `;
  }

  elements.todoList.innerHTML = html;
  elements.resultCount.textContent = `${visibleTodos.length}件`;
  elements.emptyMessage.hidden = visibleTodos.length !== 0;
  elements.todoList.hidden = visibleTodos.length === 0;
}

function render() {
  renderStatistics();
  renderCategories();
  renderTodoList();
}

function openAddDialog() {
  elements.todoForm.reset();

  elements.todoId.value = "";
  elements.todoDate.value = getToday();
  elements.todoStartTime.value = "";
  elements.todoEndTime.value = "";
  elements.todoDeadline.value = "";
  elements.dialogTitle.textContent = "TODOを追加";
  elements.deleteButton.hidden = true;

  elements.todoDialog.showModal();
  elements.todoText.focus();
}

function openEditDialog(id) {
  const todo = todos.find(item => item.id === id);
  if (!todo) return;

  elements.todoForm.reset();

  elements.todoId.value = todo.id;
  elements.todoDate.value = todo.date;
  elements.todoStartTime.value = todo.startTime;
  elements.todoEndTime.value = todo.endTime;
  elements.todoDeadline.value = todo.deadline;
  elements.todoText.value = todo.text;
  elements.todoCategory.value = todo.category;
  elements.todoTags.value = todo.tags.join(",");
  elements.todoCompleted.checked = todo.completed;

  elements.dialogTitle.textContent = "TODOを編集";
  elements.deleteButton.hidden = false;

  elements.todoDialog.showModal();
  elements.todoText.focus();
}

function saveTodo(event) {
  event.preventDefault();

  const id = elements.todoId.value;
  const date = elements.todoDate.value;
  const startTime = elements.todoStartTime.value;
  const endTime = elements.todoEndTime.value;
  const deadline = elements.todoDeadline.value;
  const text = elements.todoText.value.trim();
  const category = elements.todoCategory.value.trim();
  const tags = normalizeTags(elements.todoTags.value);
  const completed = elements.todoCompleted.checked;

  if (!isValidDate(date)) {
    alert("正しい予定日を入力してください。");
    return;
  }

  if (!isValidOptionalDate(deadline)) {
    alert("正しい期限日を入力してください。");
    return;
  }

  if (!isValidTime(startTime) || !isValidTime(endTime)) {
    alert("時刻を確認してください。");
    return;
  }

  if (!text) {
    alert("TODO内容を入力してください。");
    elements.todoText.focus();
    return;
  }

  const previousTodos = todos.map(todo => ({
    ...todo,
    tags: [...todo.tags]
  }));

  const now = unixTime();

  if (id) {
    const index = todos.findIndex(todo => todo.id === id);

    if (index === -1) {
      alert("編集対象のTODOが見つかりません。");
      return;
    }

    todos[index] = {
      ...todos[index],
      date,
      startTime,
      endTime,
      deadline,
      text,
      category,
      tags,
      completed,
      updatedAt: now
    };
  } else {
    const maxOrder = todos.reduce(
      (maximum, todo) => Math.max(maximum, todo.order),
      -1
    );

    todos.push({
      id: createInternalId(),
      date,
      startTime,
      endTime,
      deadline,
      text,
      category,
      tags,
      completed,
      createdAt: now,
      updatedAt: now,
      order: maxOrder + 1
    });
  }

  if (!saveData()) {
    todos = previousTodos;
    render();
    return;
  }

  elements.todoDialog.close();
  render();
}

function deleteTodo() {
  const id = elements.todoId.value;
  const todo = todos.find(item => item.id === id);

  if (!todo) return;
  if (!confirm(`「${todo.text}」を削除しますか？`)) return;

  const previousTodos = todos;
  todos = todos.filter(item => item.id !== id);

  if (!saveData()) {
    todos = previousTodos;
    render();
    return;
  }

  elements.todoDialog.close();
  render();
}

function toggleCompleted(id, completed) {
  const todo = todos.find(item => item.id === id);
  if (!todo) return;

  const previous = todo.completed;
  const previousUpdatedAt = todo.updatedAt;

  todo.completed = completed;
  todo.updatedAt = unixTime();

  if (!saveData()) {
    todo.completed = previous;
    todo.updatedAt = previousUpdatedAt;
  }

  render();
}

function moveTodo(id, direction) {
  const visibleTodos = getVisibleTodos();
  const index = visibleTodos.findIndex(todo => todo.id === id);
  const targetIndex = index + direction;

  if (index === -1 || targetIndex < 0 || targetIndex >= visibleTodos.length) return;

  const first = visibleTodos[index];
  const second = visibleTodos[targetIndex];

  if (first.date !== second.date) return;

  const firstOrder = first.order;
  const secondOrder = second.order;
  const previousSort = currentSort;

  first.order = secondOrder;
  second.order = firstOrder;

  currentSort = "manual";
  elements.sortSelect.value = currentSort;

  if (!saveData()) {
    first.order = firstOrder;
    second.order = secondOrder;
    currentSort = previousSort;
    elements.sortSelect.value = previousSort;
  }

  render();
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

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportData() {
  downloadJSON(createData(), `todo-list-${getToday()}.json`);
  setStatus("JSONファイルを書き出しました。");
}

function exportBackup() {
  const data = createData();

  downloadJSON(
    {
      ...data,
      backup: true,
      backupCreatedAt: unixTime()
    },
    `todo-list-backup-${getToday()}.json`
  );

  setStatus("バックアップを書き出しました。");
}

async function importDataFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const parsed = JSON.parse(await file.text());
    const normalized = normalizeData(parsed);

    if (!confirm(`${normalized.length}件のTODOを読み込みます。現在のデータは置き換えられます。よろしいですか？`)) {
      return;
    }

    const previous = {
      todos,
      dataId,
      dataCreatedAt,
      dataUpdatedAt,
      currentTheme,
      currentSort,
      storageLoadError
    };

    todos = normalized;
    dataId = typeof parsed.id === "string" && parsed.id
      ? parsed.id
      : createInternalId();
    dataCreatedAt = normalizeTimestamp(parsed.createdAt, unixTime());
    dataUpdatedAt = unixTime();
    storageLoadError = false;

    const settings = parsed.settings || {};

    currentTheme = ["system", "light", "dark"].includes(settings.theme)
      ? settings.theme
      : "system";

    currentSort = [
      "date-asc",
      "date-desc",
      "deadline-asc",
      "deadline-desc",
      "created-asc",
      "created-desc",
      "text-asc",
      "manual"
    ].includes(settings.sort)
      ? settings.sort
      : "date-asc";

    applyTheme(currentTheme);
    elements.sortSelect.value = currentSort;

    if (!saveData()) {
      todos = previous.todos;
      dataId = previous.dataId;
      dataCreatedAt = previous.dataCreatedAt;
      dataUpdatedAt = previous.dataUpdatedAt;
      currentTheme = previous.currentTheme;
      currentSort = previous.currentSort;
      storageLoadError = previous.storageLoadError;

      applyTheme(currentTheme);
      elements.sortSelect.value = currentSort;
      render();
      return;
    }

    render();
    setStatus(`${todos.length}件のTODOを読み込みました。`);
  } catch (error) {
    console.error("インポートエラー:", error);
    alert(`読み込みに失敗しました。\n${error.message}`);
  } finally {
    elements.importFile.value = "";
  }
}

function setFilter(filter) {
  currentFilter = filter;

  elements.filterButtons.querySelectorAll("[data-filter]").forEach(button => {
    button.classList.toggle("active", button.dataset.filter === filter);
  });

  renderTodoList();
}

function toggleMenu(show) {
  elements.controlPanel.hidden = !show;
  elements.menuToggle.setAttribute("aria-expanded", String(show));
}

function bindEvents() {
  elements.addButton.addEventListener("click", openAddDialog);
  elements.exportButton.addEventListener("click", exportData);

  elements.importButton.addEventListener("click", () => {
    elements.importFile.click();
  });

  elements.importFile.addEventListener("change", importDataFile);

  elements.menuToggle.addEventListener("click", () => {
    toggleMenu(elements.controlPanel.hidden);
  });

  elements.menuClose.addEventListener("click", () => {
    toggleMenu(false);
  });

  elements.searchInput.addEventListener("input", renderTodoList);
  elements.categoryFilter.addEventListener("change", renderTodoList);

  elements.sortSelect.addEventListener("change", () => {
    const previous = currentSort;
    currentSort = elements.sortSelect.value;

    if (!saveData()) {
      currentSort = previous;
      elements.sortSelect.value = previous;
    }

    renderTodoList();
  });

  elements.themeSelect.addEventListener("change", () => {
    const previous = currentTheme;
    applyTheme(elements.themeSelect.value);

    if (!saveData()) {
      applyTheme(previous);
    }
  });

  elements.filterButtons.addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (button) setFilter(button.dataset.filter);
  });

  elements.backupButton.addEventListener("click", exportBackup);
  elements.todoForm.addEventListener("submit", saveTodo);

  elements.dialogClose.addEventListener("click", () => {
    elements.todoDialog.close();
  });

  elements.cancelButton.addEventListener("click", () => {
    elements.todoDialog.close();
  });

  elements.deleteButton.addEventListener("click", deleteTodo);

  elements.todoList.addEventListener("change", event => {
    const checkbox = event.target.closest('[data-action="toggle"]');

    if (checkbox) {
      toggleCompleted(checkbox.dataset.id, checkbox.checked);
    }
  });

  elements.todoList.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const id = button.dataset.id;

    if (button.dataset.action === "edit") {
      openEditDialog(id);
    } else if (button.dataset.action === "up") {
      moveTodo(id, -1);
    } else if (button.dataset.action === "down") {
      moveTodo(id, 1);
    }
  });

  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (currentTheme === "system") applyTheme("system");
  });

  elements.todoDialog.addEventListener("click", event => {
    if (event.target === elements.todoDialog) {
      elements.todoDialog.close();
    }
  });
}

function initialize() {
  try {
    bindElements();
    loadStorage();

    elements.sortSelect.value = currentSort;
    applyTheme(currentTheme);

    bindEvents();
    render();

    if (!storageLoadError) {
      setStatus("準備完了");
    }
  } catch (error) {
    console.error("起動エラー:", error);

    const status = document.querySelector("#save-status");

    if (status) {
      status.textContent = `起動エラー: ${error.message}`;
    }
  }
}

document.addEventListener("DOMContentLoaded", initialize);
