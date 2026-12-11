"use strict";

const TODO_VERSION = "2.0";
const STORAGE_KEY = "todo_events_V2.0";

const SORT_VALUES = [
  "date-asc",
  "date-desc",
  "deadline-asc",
  "deadline-desc",
  "created-asc",
  "created-desc",
  "text-asc",
  "manual"
];

const THEME_VALUES = ["system", "light", "dark"];
const DEFAULT_LIST_NAME = "リスト1";

const elements = {};

let todos = [];
let currentFilter = "all";
let currentSort = "date-asc";
let currentGroupBy = "date";
let currentTheme = "system";
let storageLoadError = false;
let listOrder = [];
let renamingList = "";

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

function getToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function toDateInputValue(date) {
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
    (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value));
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

function buildListOrder(savedOrder, todoList) {
  const order = [];
  const add = name => {
    const value = String(name ?? "").trim();
    if (value && !order.includes(value)) order.push(value);
  };

  if (Array.isArray(savedOrder)) {
    savedOrder.forEach(add);
  }

  (todoList || []).forEach(todo => add(todo.list));

  return order;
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

  const date = String(item.date ?? "").trim();
  const deadline = String(item.deadline ?? "").trim();
  const text = String(item.text ?? item.title ?? "").trim();
  const startTime = String(item.startTime ?? item.time ?? "").trim();
  const endTime = String(item.endTime ?? "").trim();
  let deadlineTime = String(item.deadlineTime ?? "").trim();

  if (!isValidOptionalDate(date)) {
    throw new Error(`${index + 1}件目の予定日が不正です。`);
  }

  if (!isValidOptionalDate(deadline)) {
    throw new Error(`${index + 1}件目の期限日が不正です。`);
  }

  if (!isValidTime(startTime) || !isValidTime(endTime) || !isValidTime(deadlineTime)) {
    throw new Error(`${index + 1}件目の時刻が不正です。`);
  }

  if (!text) {
    throw new Error(`${index + 1}件目のTODO内容が空です。`);
  }

  if (!deadline) {
    deadlineTime = "";
  }

  const timestamp = unixTime();

  return {
    id: String(item.id || createInternalId()),
    list: String(item.list ?? item.group ?? "").trim() || DEFAULT_LIST_NAME,
    date,
    startTime,
    endTime,
    deadline,
    deadlineTime,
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
      theme: THEME_VALUES.includes(data.settings?.theme)
        ? data.settings.theme
        : "system",
      sort: SORT_VALUES.includes(data.settings?.sort)
        ? data.settings.sort
        : "date-asc",
      groupBy: "date",
      listOrder: buildListOrder(data.settings?.listOrder, normalizedTodos)
    }
  };
}

function normalizeLegacyData(data) {
  const events = data && typeof data === "object"
    ? (data.events || data)
    : null;

  if (!events || typeof events !== "object" || Array.isArray(events)) {
    throw new Error("旧バージョンのTODOデータが見つかりません。");
  }

  const timestamp = unixTime();
  const result = [];
  let order = 0;

  for (const [date, value] of Object.entries(events)) {
    if (!isValidDate(date) || typeof value !== "string") {
      continue;
    }

    for (const rawLine of value.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      let startTime = "";
      let text = line;

      const match = line.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s+(.+)$/);

      if (match) {
        startTime = `${match[1]}:${match[2]}${match[3] ? `:${match[3]}` : ""}`;
        text = match[4];
      }

      if (!text.trim()) continue;

      result.push({
        id: createInternalId(),
        list: DEFAULT_LIST_NAME,
        date,
        startTime,
        endTime: "",
        deadline: "",
        deadlineTime: "",
        text: text.trim(),
        category: "",
        tags: [],
        completed: false,
        createdAt: timestamp,
        updatedAt: timestamp,
        order: order++
      });
    }
  }

  return {
    todos: result,
    id: createInternalId(),
    createdAt: timestamp,
    updatedAt: timestamp,
    settings: {
      theme: "system",
      sort: "date-asc",
      groupBy: "date",
      listOrder: [DEFAULT_LIST_NAME]
    }
  };
}

function parseImportedData(parsed) {
  if (parsed && typeof parsed === "object" && Array.isArray(parsed.todos)) {
    return normalizeData(parsed);
  }

  if (parsed && typeof parsed === "object" && parsed.events && typeof parsed.events === "object") {
    return normalizeLegacyData(parsed);
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const keys = Object.keys(parsed);

    if (keys.some(key => isValidDate(key))) {
      return normalizeLegacyData({ events: parsed });
    }
  }

  throw new Error("TODOデータの形式が正しくありません。");
}

function applyNormalizedData(normalized) {
  todos = normalized.todos;
  dataId = normalized.id;
  dataCreatedAt = normalized.createdAt;
  dataUpdatedAt = normalized.updatedAt;
  currentTheme = normalized.settings.theme;
  currentSort = normalized.settings.sort;
  currentGroupBy = normalized.settings.groupBy;
  listOrder = normalized.settings.listOrder;
}

function loadStorage() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (raw) {
    try {
      applyNormalizedData(normalizeData(JSON.parse(raw)));
    } catch (error) {
      storageLoadError = true;
      todos = [];
      console.error("保存データの読み込みに失敗しました。", error);
      setStatus("保存データを読み込めません。元データを保護しています。");
    }

    return;
  }

  const timestamp = unixTime();
  todos = [];
  dataId = createInternalId();
  dataCreatedAt = timestamp;
  dataUpdatedAt = timestamp;
  currentGroupBy = "date";
  listOrder = [DEFAULT_LIST_NAME];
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
      sort: currentSort,
      groupBy: currentGroupBy,
      listOrder: [...listOrder]
    }
  };
}

function saveData() {
  if (storageLoadError) {
    setStatus("保存停止中：元の保存データを保護しています。");
    return false;
  }

  try {
    const timestamp = unixTime();

    dataUpdatedAt = timestamp;

    const data = createData();
    data.updatedAt = timestamp;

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
  currentTheme = THEME_VALUES.includes(theme)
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

  const themeColor = document.querySelector('meta[name="theme-color"]');

  if (themeColor) {
    themeColor.content = actualTheme === "dark" ? "#171a21" : "#fdf6e3";
  }

  if (elements.themeSelect) {
    elements.themeSelect.value = currentTheme;
  }

  if (shouldSave) {
    saveData();
  }
}

function getDeadlineTimestamp(todo) {
  if (!todo.deadline) {
    return null;
  }

  const time = todo.deadlineTime || "23:59:59";
  const timestamp = new Date(`${todo.deadline}T${time}`).getTime();

  return Number.isNaN(timestamp) ? null : timestamp;
}

function isOverdue(todo) {
  if (todo.completed) {
    return false;
  }

  const timestamp = getDeadlineTimestamp(todo);

  return timestamp !== null && timestamp < Date.now();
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

function formatDeadline(todo) {
  if (!todo.deadline) {
    return "";
  }

  const date = formatDate(todo.deadline);

  return todo.deadlineTime ? `${date} ${todo.deadlineTime}` : date;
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

function getListName(todo) {
  return todo.list && todo.list.trim() ? todo.list.trim() : DEFAULT_LIST_NAME;
}

function getLists() {
  const names = new Set(todos.map(getListName));
  const ordered = [];

  for (const name of listOrder) {
    const value = String(name ?? "").trim();
    if (value && !ordered.includes(value) && (names.has(value) || listOrder.includes(value))) {
      ordered.push(value);
    }
  }

  const rest = [...names]
    .filter(name => !ordered.includes(name))
    .sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));

  return [...ordered, ...rest];
}

function ensureList(name) {
  const value = String(name ?? "").trim();

  if (value && !listOrder.includes(value)) {
    listOrder.push(value);
  }
}

function getListTodoCount(name) {
  return todos.filter(todo => getListName(todo) === name).length;
}

function getNextListName() {
  const lists = new Set(getLists());
  let number = 1;

  while (lists.has(`リスト${number}`)) {
    number += 1;
  }

  return `リスト${number}`;
}

function renderLists() {
  const lists = getLists();

  elements.listOptions.innerHTML = lists
    .map(list => `<option value="${escapeHTML(list)}"></option>`)
    .join("");

  if (renamingList && !lists.includes(renamingList)) {
    renamingList = "";
  }

  elements.listManageItems.innerHTML = lists
    .map((list, index) => {
      if (renamingList === list) {
        return `
          <li class="list-manage-item editing" data-list="${escapeHTML(list)}">
            <input type="text" class="list-rename-input" maxlength="50" value="${escapeHTML(list)}" aria-label="新しいリスト名">
            <div class="list-manage-actions">
              <button type="button" data-list-action="rename-save">保存</button>
              <button type="button" data-list-action="rename-cancel">キャンセル</button>
            </div>
          </li>
        `;
      }

      return `
        <li class="list-manage-item" data-list="${escapeHTML(list)}">
          <span class="list-manage-name">
            ${escapeHTML(list)}
            <span class="list-manage-count">${getListTodoCount(list)}件</span>
          </span>
          <div class="list-manage-actions">
            ${lists.length > 1 ? `
              <button type="button" data-list-action="up" aria-label="${escapeHTML(list)}を上へ移動" ${index === 0 ? "disabled" : ""}>↑</button>
              <button type="button" data-list-action="down" aria-label="${escapeHTML(list)}を下へ移動" ${index === lists.length - 1 ? "disabled" : ""}>↓</button>
            ` : ""}
            <button type="button" data-list-action="rename">名前変更</button>
            <button type="button" data-list-action="delete" class="danger-ghost">削除</button>
          </div>
        </li>
      `;
    })
    .join("") || '<li class="list-manage-empty">リストがありません。</li>';
}

function createList() {
  const name = getNextListName();

  listOrder.push(name);

  if (!saveData()) {
    listOrder = listOrder.filter(item => item !== name);
    return;
  }

  render();
  setStatus(`リスト「${name}」を作成しました。`);
}

function renameList(oldName, newName) {
  newName = String(newName ?? "").trim();

  if (!oldName) {
    return;
  }

  if (!newName) {
    alert("新しいリスト名を入力してください。");
    return;
  }

  if (newName === oldName) {
    renamingList = "";
    render();
    return;
  }

  if (getLists().includes(newName)) {
    alert("同じ名前のリストがすでにあります。");
    return;
  }

  const previousTodos = todos.map(todo => ({ ...todo, tags: [...todo.tags] }));
  const previousOrder = [...listOrder];

  todos = todos.map(todo =>
    getListName(todo) === oldName ? { ...todo, list: newName, updatedAt: unixTime() } : todo
  );

  listOrder = listOrder.map(name => (name === oldName ? newName : name));
  ensureList(newName);

  if (!saveData()) {
    todos = previousTodos;
    listOrder = previousOrder;
    render();
    return;
  }

  renamingList = "";
  render();
  setStatus(`リスト「${oldName}」を「${newName}」に変更しました。`);
}

function deleteList(name) {
  if (!name) {
    return;
  }

  const targetTodos = todos.filter(todo => getListName(todo) === name);

  if (targetTodos.length > 0) {
    alert(`リスト「${name}」にはTODOが${targetTodos.length}件あります。\nTODOを移動するか削除してから、リストを削除してください。`);
    return;
  }

  const previousOrder = [...listOrder];

  listOrder = listOrder.filter(item => item !== name);

  if (!saveData()) {
    listOrder = previousOrder;
    render();
    return;
  }

  renamingList = "";
  render();
  setStatus(`リスト「${name}」を削除しました。`);
}

function moveList(name, direction) {
  if (!name) {
    return;
  }

  const lists = getLists();
  const index = lists.indexOf(name);

  if (index === -1) {
    return;
  }

  const targetIndex = index + direction;

  if (targetIndex < 0 || targetIndex >= lists.length) {
    return;
  }

  listOrder = lists;
  [listOrder[index], listOrder[targetIndex]] = [listOrder[targetIndex], listOrder[index]];

  if (!saveData()) {
    return;
  }

  render();
  setStatus(`リスト「${name}」を移動しました。`);
}

function getDeadlineKey(todo) {
  return todo.deadline
    ? `${todo.deadline}T${todo.deadlineTime || "23:59:59"}`
    : "9999-12-31T99:99:99";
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
        getListName(todo),
        todo.category,
        todo.deadline,
        todo.deadlineTime,
        ...todo.tags
      ].join(" ").toLocaleLowerCase();

      if (!searchable.includes(search)) return false;
    }

    return true;
  });

  const dateCompare = (a, b) => {
    if (!a.date && b.date) return 1;
    if (a.date && !b.date) return -1;

    const dateResult = a.date.localeCompare(b.date);
    if (dateResult !== 0) return dateResult;

    const aTime = a.startTime || a.endTime || "99:99:99";
    const bTime = b.startTime || b.endTime || "99:99:99";

    return aTime.localeCompare(bTime) || a.order - b.order;
  };

  const deadlineCompare = (a, b) => {
    if (!a.deadline && b.deadline) return 1;
    if (a.deadline && !b.deadline) return -1;

    return getDeadlineKey(a).localeCompare(getDeadlineKey(b)) ||
      a.order - b.order;
  };

  switch (currentSort) {
    case "date-asc":
      result.sort(dateCompare);
      break;
    case "date-desc":
      result.sort((a, b) => {
        if (!a.date && b.date) return 1;
        if (a.date && !b.date) return -1;
        return dateCompare(b, a);
      });
      break;
    case "deadline-asc":
      result.sort(deadlineCompare);
      break;
    case "deadline-desc":
      result.sort((a, b) => {
        if (!a.deadline && b.deadline) return 1;
        if (a.deadline && !b.deadline) return -1;
        return getDeadlineKey(b).localeCompare(getDeadlineKey(a)) ||
          a.order - b.order;
      });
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

function renderInlineMarkdown(text) {
  const tokens = [];
  let result = text;

  result = result.replace(/`([^`\n]+)`/g, (_, code) => {
    tokens.push(`<code>${code}</code>`);
    return `\u0000INLINE${tokens.length - 1}\u0000`;
  });

  result = result.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    if (!/^(https?:\/\/|mailto:)/i.test(url)) {
      return match;
    }

    tokens.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    return `\u0000INLINE${tokens.length - 1}\u0000`;
  });

  result = result.replace(/\|\|([^|]+)\|\|/g, '<span class="spoiler">$1</span>');
  result = result.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/__([^_]+)__/g, "<u>$1</u>");
  result = result.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  result = result.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  result = result.replace(/_([^_\n]+)_/g, "<em>$1</em>");

  return result.replace(/\u0000INLINE(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
}

const ALLOWED_MARKDOWN_TAGS = new Set([
  "P", "BR", "STRONG", "EM", "U", "DEL", "CODE", "PRE",
  "UL", "OL", "LI", "BLOCKQUOTE", "H3", "H4", "H5", "H6", "HR", "A", "SPAN"
]);

function sanitizeMarkdownHTML(html) {
  const template = document.createElement("template");
  template.innerHTML = html;

  const walk = parent => {
    for (const node of [...parent.children]) {
      if (!ALLOWED_MARKDOWN_TAGS.has(node.tagName)) {
        node.remove();
        continue;
      }

      for (const attribute of [...node.attributes]) {
        const name = attribute.name.toLowerCase();

        if (name === "href" && node.tagName === "A") {
          continue;
        }

        if (name === "class" && (node.tagName === "CODE" || node.tagName === "SPAN")) {
          continue;
        }

        node.removeAttribute(attribute.name);
      }

      if (node.tagName === "A") {
        const href = node.getAttribute("href") || "";

        if (!/^(https?:\/\/|mailto:)/i.test(href)) {
          node.removeAttribute("href");
        } else {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
      }

      walk(node);
    }
  };

  walk(template.content);

  return template.innerHTML;
}

function renderMarkdown(source) {
  const codeBlocks = [];
  const escaped = escapeHTML(source).replace(/\r\n?/g, "\n");

  const text = escaped.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, language, code) => {
    const className = language.trim().toLowerCase().replace(/[^\w-]/g, "");
    const classAttribute = className ? ` class="language-${className}"` : "";

    codeBlocks.push(`<pre><code${classAttribute}>${code.replace(/\n$/, "")}</code></pre>`);
    return `\u0000BLOCK${codeBlocks.length - 1}\u0000`;
  });

  const html = [];
  let paragraph = [];
  let quote = [];
  let listStack = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${paragraph.map(renderInlineMarkdown).join("<br>")}</p>`);
      paragraph = [];
    }
  };

  const flushQuote = () => {
    if (quote.length) {
      html.push(`<blockquote>${quote.map(renderInlineMarkdown).join("<br>")}</blockquote>`);
      quote = [];
    }
  };

  const closeLists = () => {
    while (listStack.length) {
      const level = listStack.pop();

      if (level.started) {
        html.push("</li>");
      }

      html.push(`</${level.type}>`);
    }
  };

  const flushAll = () => {
    flushParagraph();
    flushQuote();
    closeLists();
  };

  const handleListItem = (indent, type, content) => {
    flushParagraph();
    flushQuote();

    while (listStack.length && indent < listStack[listStack.length - 1].indent) {
      const level = listStack.pop();

      if (level.started) {
        html.push("</li>");
      }

      html.push(`</${level.type}>`);
    }

    if (!listStack.length || indent > listStack[listStack.length - 1].indent) {
      listStack.push({ indent, type, started: false });
      html.push(`<${type}>`);
    } else {
      const level = listStack[listStack.length - 1];

      if (level.type !== type) {
        if (level.started) {
          html.push("</li>");
        }

        html.push(`</${level.type}>`);
        level.type = type;
        level.started = false;
        html.push(`<${type}>`);
      } else if (level.started) {
        html.push("</li>");
      }
    }

    const level = listStack[listStack.length - 1];
    level.started = true;

    const itemContent = content.replace(/^\[( |x|X)\]\s+/, (_, mark) =>
      mark === " " ? "☐ " : "☑ "
    );

    html.push(`<li>${renderInlineMarkdown(itemContent)}`);
  };

  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\t/g, "    ");
    const trimmed = line.trim();

    if (!trimmed) {
      flushAll();
      continue;
    }

    if (/^\u0000BLOCK\d+\u0000$/.test(trimmed)) {
      flushAll();
      html.push(trimmed);
      continue;
    }

    let match = trimmed.match(/^-#\s+(.*)$/);

    if (match) {
      flushAll();
      html.push(`<p><span class="subtext">${renderInlineMarkdown(match[1])}</span></p>`);
      continue;
    }

    match = trimmed.match(/^(#{1,6})\s+(.*)$/);

    if (match) {
      flushAll();
      const level = Math.min(match[1].length + 2, 6);
      html.push(`<h${level}>${renderInlineMarkdown(match[2])}</h${level}>`);
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      flushAll();
      html.push("<hr>");
      continue;
    }

    match = trimmed.match(/^(?:&gt;|>)\s?(.*)$/);

    if (match) {
      flushParagraph();
      closeLists();
      quote.push(match[1]);
      continue;
    }

    match = line.match(/^(\s*)[-*+]\s+(.*)$/);

    if (match) {
      handleListItem(match[1].length, "ul", match[2]);
      continue;
    }

    match = line.match(/^(\s*)\d+[.)]\s+(.*)$/);

    if (match) {
      handleListItem(match[1].length, "ol", match[2]);
      continue;
    }

    flushQuote();
    closeLists();
    paragraph.push(trimmed);
  }

  flushAll();

  const rendered = html.join("").replace(/\u0000BLOCK(\d+)\u0000/g, (_, index) => codeBlocks[Number(index)]);

  return sanitizeMarkdownHTML(rendered);
}

function renderTodo(todo, index, groupTodos) {
  const time = formatTime(todo);
  const overdue = isOverdue(todo);
  const deadlineText = formatDeadline(todo);

  const category = todo.category
    ? `<span class="todo-category">${escapeHTML(todo.category)}</span>`
    : "";

  const timeHTML = time
    ? `<span class="todo-time">🕒 ${escapeHTML(time)}</span>`
    : "";

  const deadlineHTML = deadlineText
    ? `<span class="todo-deadline ${overdue ? "overdue" : ""}">期限：${escapeHTML(deadlineText)}</span>`
    : "";

  const tags = todo.tags
    .map(tag => `<span class="todo-tag">#${escapeHTML(tag)}</span>`)
    .join("");

  const overdueHTML = overdue
    ? '<span class="overdue-label">期限切れ</span>'
    : "";

  const completedHTML = todo.completed
    ? '<span class="completed-badge">完了</span>'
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
          <div class="todo-text">${renderMarkdown(todo.text)}</div>
          ${completedHTML}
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
    const useList = !todo.date;
    const key = useList ? `list:${getListName(todo)}` : `date:${todo.date}`;

    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(todo);
  }

  const listNames = getLists();
  const showEmptyLists = currentFilter === "all" &&
    !elements.searchInput.value.trim() &&
    elements.categoryFilter.value === "all";

  if (showEmptyLists) {
    for (const name of listNames) {
      const key = `list:${name}`;
      if (!groups.has(key)) groups.set(key, []);
    }
  }

  const dateGroups = [];
  const listGroups = [];

  for (const [key, groupTodos] of groups) {
    if (key.startsWith("date:")) {
      dateGroups.push([key, groupTodos]);
    } else {
      listGroups.push([key, groupTodos]);
    }
  }

  listGroups.sort((a, b) => {
    const aIndex = listNames.indexOf(a[0].slice(5));
    const bIndex = listNames.indexOf(b[0].slice(5));

    if (aIndex !== bIndex) {
      const aOrder = aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex;
      const bOrder = bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex;
      return aOrder - bOrder;
    }

    return a[0].slice(5).localeCompare(b[0].slice(5), "ja", { numeric: true });
  });

  const orderedGroups = [...dateGroups, ...listGroups];

  let html = "";

  for (const [key, groupTodos] of orderedGroups) {
    if (key.startsWith("date:")) {
      const date = key.slice(5);
      const isToday = date === getToday();

      html += `
        <section class="date-group">
          <h3 class="date-heading${isToday ? " today" : ""}">
            ${escapeHTML(formatDate(date))}
            ${isToday ? '<span class="today-badge">今日</span>' : ""}
            <span class="date-heading-count">${groupTodos.length}件</span>
            <button type="button" class="list-add-button" data-action="add-to-date" data-date="${escapeHTML(date)}" aria-label="${escapeHTML(formatDate(date))}にTODOを追加">＋ 追加</button>
          </h3>
          ${groupTodos.map((todo, index) => renderTodo(todo, index, groupTodos)).join("")}
        </section>
      `;
    } else {
      const listName = key.slice(5);

      html += `
        <section class="date-group">
          <h3 class="date-heading list-heading-name">
            <span class="list-icon" aria-hidden="true">📋</span>
            ${escapeHTML(listName)}
            <span class="date-heading-count">${groupTodos.length}件</span>
            <button type="button" class="list-add-button" data-action="add-to-list" data-list="${escapeHTML(listName)}" aria-label="${escapeHTML(listName)}にTODOを追加">＋ 追加</button>
          </h3>
          ${groupTodos.map((todo, index) => renderTodo(todo, index, groupTodos)).join("")}
        </section>
      `;
    }
  }

  elements.todoList.innerHTML = html;
  elements.resultCount.textContent = `${visibleTodos.length}件`;

  const hasVisibleGroups = orderedGroups.length > 0;
  elements.emptyMessage.hidden = hasVisibleGroups;
  elements.todoList.hidden = !hasVisibleGroups;

  if (!hasVisibleGroups) {
    elements.emptyMessage.textContent = todos.length === 0
      ? "TODOはありません。右上の「追加」から作成できます。"
      : "条件に一致するTODOはありません。";
  }
}

function render() {
  renderStatistics();
  renderCategories();
  renderLists();
  renderTodoList();
}

function openAddDialog({ list = "", date = "" } = {}) {
  elements.todoForm.reset();

  elements.todoId.value = "";
  elements.todoListName.value = typeof list === "string" && list.trim()
    ? list.trim()
    : DEFAULT_LIST_NAME;
  elements.todoDate.value = typeof date === "string" && date ? date : getToday();
  elements.todoStartTime.value = "";
  elements.todoEndTime.value = "";
  elements.todoDeadline.value = "";
  elements.todoDeadlineTime.value = "";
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
  elements.todoListName.value = getListName(todo);
  elements.todoDate.value = todo.date;
  elements.todoStartTime.value = todo.startTime;
  elements.todoEndTime.value = todo.endTime;
  elements.todoDeadline.value = todo.deadline;
  elements.todoDeadlineTime.value = todo.deadlineTime;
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
  const date = elements.todoDate.value.trim();
  const listName = elements.todoListName.value.trim() || DEFAULT_LIST_NAME;
  const startTime = elements.todoStartTime.value;
  const endTime = elements.todoEndTime.value;
  const deadline = elements.todoDeadline.value.trim();
  let deadlineTime = elements.todoDeadlineTime.value;
  const text = elements.todoText.value.trim();
  const category = elements.todoCategory.value.trim();
  const tags = normalizeTags(elements.todoTags.value);
  const completed = elements.todoCompleted.checked;

  if (!isValidOptionalDate(date)) {
    alert("正しい予定日を入力してください。");
    return;
  }

  if (!isValidOptionalDate(deadline)) {
    alert("正しい期限日を入力してください。");
    return;
  }

  if (!isValidTime(startTime) || !isValidTime(endTime) || !isValidTime(deadlineTime)) {
    alert("時刻を確認してください。");
    return;
  }

  if (!text) {
    alert("TODO内容を入力してください。");
    elements.todoText.focus();
    return;
  }

  if (!deadline) {
    deadlineTime = "";
  }

  const previousTodos = todos.map(todo => ({
    ...todo,
    tags: [...todo.tags]
  }));
  const previousOrder = [...listOrder];
  const listWasNew = !listOrder.includes(listName);

  ensureList(listName);

  const now = unixTime();

  if (id) {
    const index = todos.findIndex(todo => todo.id === id);

    if (index === -1) {
      alert("編集対象のTODOが見つかりません。");
      return;
    }

    todos[index] = {
      ...todos[index],
      list: listName,
      date,
      startTime,
      endTime,
      deadline,
      deadlineTime,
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
      list: listName,
      date,
      startTime,
      endTime,
      deadline,
      deadlineTime,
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
    listOrder = previousOrder;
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

function clearCompleted() {
  const completed = todos.filter(todo => todo.completed);

  if (completed.length === 0) {
    setStatus("完了済みのTODOはありません。");
    return;
  }

  if (!confirm(`完了済みのTODO ${completed.length}件を削除しますか？`)) return;

  const previousTodos = todos;
  todos = todos.filter(todo => !todo.completed);

  if (!saveData()) {
    todos = previousTodos;
    render();
    return;
  }

  render();
  setStatus(`完了済みのTODO ${completed.length}件を削除しました。`);
}

function resetAll() {
  if (!confirm("すべてのTODOと設定を削除して初期状態に戻します。\nこの操作は取り消せません。よろしいですか？")) {
    return;
  }

  localStorage.removeItem(STORAGE_KEY);

  const timestamp = unixTime();
  todos = [];
  dataId = createInternalId();
  dataCreatedAt = timestamp;
  dataUpdatedAt = timestamp;
  currentFilter = "all";
  currentSort = "date-asc";
  currentGroupBy = "date";
  currentTheme = "system";
  storageLoadError = false;
  listOrder = [DEFAULT_LIST_NAME];

  elements.searchInput.value = "";
  elements.categoryFilter.value = "all";
  elements.sortSelect.value = currentSort;
  elements.themeSelect.value = currentTheme;
  applyTheme(currentTheme);

  elements.filterButtons.querySelectorAll("[data-filter]").forEach(button => {
    button.classList.toggle("active", button.dataset.filter === "all");
  });

  saveData();
  render();
  setStatus("すべてのTODOと設定をリセットしました。");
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

function formatFilenameTimestamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");

  return `${year}-${month}-${day}_${hours}-${minutes}-${seconds}`;
}

function exportData() {
  downloadJSON(
    createData(),
    `todo-${TODO_VERSION}_${formatFilenameTimestamp()}.json`
  );
  setStatus("JSONファイルを書き出しました。");
}

function snapshotState() {
  return {
    todos,
    dataId,
    dataCreatedAt,
    dataUpdatedAt,
    currentTheme,
    currentSort,
    currentGroupBy,
    storageLoadError
  };
}

function restoreState(snapshot) {
  todos = snapshot.todos;
  dataId = snapshot.dataId;
  dataCreatedAt = snapshot.dataCreatedAt;
  dataUpdatedAt = snapshot.dataUpdatedAt;
  currentTheme = snapshot.currentTheme;
  currentSort = snapshot.currentSort;
  currentGroupBy = snapshot.currentGroupBy;
  storageLoadError = snapshot.storageLoadError;

  applyTheme(currentTheme);
  elements.sortSelect.value = currentSort;
  render();
}

async function importDataFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const parsed = JSON.parse(await file.text());
    const normalized = parseImportedData(parsed);

    if (!confirm(`${normalized.todos.length}件のTODOを読み込みます。現在のデータは置き換えられます。よろしいですか？`)) {
      return;
    }

    const previous = snapshotState();

    applyNormalizedData(normalized);
    storageLoadError = false;
    applyTheme(currentTheme);
    elements.sortSelect.value = currentSort;
    if (!saveData()) {
      restoreState(previous);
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

function applyQuickDeadline(value) {
  if (value === "clear") {
    elements.todoDeadline.value = "";
    elements.todoDeadlineTime.value = "";
    return;
  }

  const days = Number(value);

  if (!Number.isFinite(days)) return;

  const date = new Date();
  date.setDate(date.getDate() + days);
  elements.todoDeadline.value = toDateInputValue(date);
}

function isTypingTarget(target) {
  if (!target) return false;

  return target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable;
}

function handleShortcut(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  if ((event.key === "n" || event.key === "N") && !isTypingTarget(document.activeElement)) {
    event.preventDefault();
    openAddDialog();
    return;
  }

  if (event.key === "/" && !isTypingTarget(document.activeElement)) {
    event.preventDefault();
    toggleMenu(true);
    elements.searchInput.focus();
  }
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
    clearCompletedButton: "#clear-completed-button",
    resetButton: "#reset-button",
    createListButton: "#create-list-button",
    listManageItems: "#list-manage-items",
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
    todoListName: "#todo-list-name",
    listOptions: "#list-options",
    todoDate: "#todo-date",
    clearDateButton: "#clear-date-button",
    todoStartTime: "#todo-start-time",
    todoEndTime: "#todo-end-time",
    todoDeadline: "#todo-deadline",
    todoDeadlineTime: "#todo-deadline-time",
    deadlineQuick: "#deadline-quick",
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

function bindEvents() {
  elements.addButton.addEventListener("click", () => openAddDialog());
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

  document.querySelector(".statistics").addEventListener("click", event => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    setFilter(button.dataset.filter);
    elements.todoList.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  elements.clearCompletedButton.addEventListener("click", clearCompleted);
  elements.resetButton.addEventListener("click", resetAll);

  elements.createListButton.addEventListener("click", createList);
  elements.listManageItems.addEventListener("click", event => {
    const button = event.target.closest("[data-list-action]");
    const item = button?.closest(".list-manage-item");

    if (!button || !item) return;

    const name = item.dataset.list;
    const action = button.dataset.listAction;

    if (action === "rename") {
      renamingList = name;
      renderLists();
      const input = elements.listManageItems.querySelector(".list-rename-input");
      input?.focus();
      input?.select();
    } else if (action === "rename-save") {
      renameList(name, item.querySelector(".list-rename-input").value);
    } else if (action === "rename-cancel") {
      renamingList = "";
      renderLists();
    } else if (action === "up") {
      moveList(name, -1);
    } else if (action === "down") {
      moveList(name, 1);
    } else if (action === "delete") {
      deleteList(name);
    }
  });

  elements.listManageItems.addEventListener("keydown", event => {
    const input = event.target.closest(".list-rename-input");
    const item = input?.closest(".list-manage-item");

    if (!input || !item) return;

    if (event.key === "Enter") {
      event.preventDefault();
      renameList(item.dataset.list, input.value);
    } else if (event.key === "Escape") {
      renamingList = "";
      renderLists();
    }
  });

  elements.todoForm.addEventListener("submit", saveTodo);

  elements.dialogClose.addEventListener("click", () => {
    elements.todoDialog.close();
  });

  elements.cancelButton.addEventListener("click", () => {
    elements.todoDialog.close();
  });

  elements.deleteButton.addEventListener("click", deleteTodo);
  elements.clearDateButton.addEventListener("click", () => {
    elements.todoDate.value = "";
    elements.todoDate.focus();
  });

  elements.deadlineQuick.addEventListener("click", event => {
    const button = event.target.closest("[data-days]");
    if (button) applyQuickDeadline(button.dataset.days);
  });

  elements.todoList.addEventListener("change", event => {
    const checkbox = event.target.closest('[data-action="toggle"]');

    if (checkbox) {
      toggleCompleted(checkbox.dataset.id, checkbox.checked);
    }
  });

  elements.todoList.addEventListener("click", event => {
    const spoiler = event.target.closest(".spoiler");

    if (spoiler) {
      spoiler.classList.toggle("revealed");
      return;
    }

    const button = event.target.closest("[data-action]");
    if (!button) return;

    if (button.dataset.action === "add-to-list") {
      openAddDialog({ list: button.dataset.list });
      return;
    }

    if (button.dataset.action === "add-to-date") {
      openAddDialog({ date: button.dataset.date });
      return;
    }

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

  document.addEventListener("keydown", handleShortcut);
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
