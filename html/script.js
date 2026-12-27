"use strict";

function localDate(offset = 0) {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const STORAGE_KEY = "suchi-todo-v1";
const priorityNames = { low: "Low", medium: "Medium", high: "High" };
const priorityRank = { high: 0, medium: 1, low: 2 };
const viewNames = {
  all: "All Tasks",
  today: "Today",
  upcoming: "Upcoming",
  completed: "Completed Tasks"
};

const $ = (selector) => document.querySelector(selector);
const taskForm = $("#task-form");
const titleInput = $("#task-title");
const dateInput = $("#task-date");
const priorityInput = $("#task-priority");
const list = $("#task-list");
const dialog = $("#edit-dialog");
const editForm = $("#edit-form");
const editName = $("#edit-name");

let currentView = "all";
let editingId = null;
let undoAction = null;
let toastTimer;
let storageAvailable = true;
let tasks = loadTasks();

function exampleTasks() {
  return [
    { id: "example-1", title: "Plan the week", priority: "high", date: localDate(), completed: false, example: true },
    { id: "example-2", title: "Review project notes", priority: "medium", date: localDate(), completed: false, example: true },
    { id: "example-3", title: "Reply to important emails", priority: "low", date: localDate(1), completed: false, example: true },
    { id: "example-4", title: "Prepare today’s task list", priority: "low", date: localDate(), completed: true, example: true }
  ];
}

function loadTasks() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter((task) =>
          task &&
          typeof task.id === "string" &&
          typeof task.title === "string" &&
          Object.prototype.hasOwnProperty.call(priorityNames, task.priority) &&
          typeof task.date === "string" &&
          typeof task.completed === "boolean"
        );
      }
    }
  } catch {
    storageAvailable = false;
  }
  return exampleTasks();
}

function saveTasks() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
  const statusEl = $("#save-status");
  const warningEl = $("#storage-warning");
  if (statusEl) {
    statusEl.textContent = storageAvailable ? "Saved in this browser" : "Saving is currently unavailable";
  }
  if (warningEl) warningEl.hidden = storageAvailable;
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `task-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatDate(value) {
  if (!value) return "No due date";
  if (value === localDate()) return "Today";
  if (value === localDate(1)) return "Tomorrow";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function matchesView(task, view) {
  if (view === "today") return task.date === localDate();
  if (view === "upcoming") return Boolean(task.date && task.date > localDate());
  if (view === "completed") return task.completed;
  return true;
}

function visibleTasks() {
  const order = $("#sort-order")?.value ?? "default";
  const today = localDate();
  return tasks
    .filter((task) => matchesView(task, currentView))
    .sort((a, b) => {
      if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
      if (order === "priority") return priorityRank[a.priority] - priorityRank[b.priority];
      if (order === "date") return (a.date || "9999-12-31").localeCompare(b.date || "9999-12-31");
      if (order === "overdue") {
        const aOver = a.date && a.date < today && !a.completed ? 0 : 1;
        const bOver = b.date && b.date < today && !b.completed ? 0 : 1;
        return aOver - bOver;
      }
      return 0;
    });
}

function render() {
  $("#current-date").textContent = new Intl.DateTimeFormat("en-US", {
    weekday: "short", day: "numeric", month: "short"
  }).format(new Date());

  document.querySelectorAll("[data-count]").forEach((badge) => {
    badge.textContent = tasks.filter((task) => matchesView(task, badge.dataset.count)).length;
  });

  document.querySelectorAll(".nav-item").forEach((button) => {
    const active = button.dataset.view === currentView;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });

  const completed = tasks.filter((task) => task.completed).length;
  const percent = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  $("#progress-percent").textContent = `${percent}%`;
  $("#progress-text").textContent = `${completed} / ${tasks.length} complete`;
  $("#progress-ring").setAttribute("aria-label", `${percent} percent complete`);
  $("#ring-value").style.strokeDashoffset = String(182.21 * (1 - percent / 100));
  $("#ring-value").style.opacity = percent === 0 ? "0" : "1";

  const shown = visibleTasks();
  $("#list-title").textContent = viewNames[currentView];
  $("#list-count").textContent = String(shown.length);
  list.replaceChildren(...shown.map(createTaskRow));

  $("#empty-state").hidden = shown.length > 0;
  $("#empty-text").textContent = currentView === "completed"
    ? "Completed tasks will appear here when you check them off."
    : "Add a new task above to get started.";
  $("#list-summary").textContent = `${shown.length} tasks shown`;
  $("#remove-examples").hidden = !tasks.some((task) => task.example);
  $("#clear-completed").hidden = completed === 0;
}

function createTaskRow(task) {
  const row = $("#task-template").content.firstElementChild.cloneNode(true);
  row.dataset.id = task.id;
  row.classList.toggle("is-completed", task.completed);
  row.querySelector(".task-name").textContent = task.title;

  const checkbox = row.querySelector(".task-check");
  checkbox.checked = task.completed;
  checkbox.setAttribute("aria-label", `${task.title} — toggle completion`);
  checkbox.addEventListener("change", () => {
    task.completed = checkbox.checked;
    saveTasks();
    render();
    const newRow = [...list.children].find((item) => item.dataset.id === task.id);
    if (newRow) newRow.querySelector(".task-check")?.focus({ preventScroll: true });
    else document.querySelector(`.nav-item[data-view="${currentView}"]`)?.focus();
  });

  const badge = row.querySelector(".priority-badge");
  badge.classList.add(`priority-${task.priority}`);
  badge.textContent = priorityNames[task.priority];

  const due = row.querySelector(".due-date");
  const overdue = Boolean(task.date && task.date < localDate() && !task.completed);
  due.classList.toggle("is-overdue", overdue);
  due.querySelector("span").textContent = overdue ? `Overdue · ${formatDate(task.date)}` : formatDate(task.date);

  const edit = row.querySelector(".edit-task");
  edit.setAttribute("aria-label", `${task.title} — edit`);
  edit.addEventListener("click", () => openEdit(task));

  const remove = row.querySelector(".delete-task");
  remove.setAttribute("aria-label", `${task.title} — delete`);
  remove.addEventListener("click", () => removeTasks((item) => item.id === task.id, "Task deleted."));

  return row;
}

function showToast(message, undo = null) {
  clearTimeout(toastTimer);
  undoAction = undo;
  $("#toast-message").textContent = message;
  $("#undo-button").hidden = !undo;
  $("#toast").hidden = false;
  toastTimer = setTimeout(hideToast, 8000);
}

function hideToast() {
  clearTimeout(toastTimer);
  $("#toast").hidden = true;
  undoAction = null;
}

function removeTasks(predicate, message) {
  const removed = [];
  const remaining = [];
  tasks.forEach((task, index) => {
    if (predicate(task)) removed.push({ task, index });
    else remaining.push(task);
  });
  if (!removed.length) return;

  tasks = remaining;
  saveTasks();
  render();
  showToast(message, () => {
    for (const { task, index } of removed) {
      if (!tasks.some((item) => item.id === task.id)) {
        tasks.splice(Math.min(index, tasks.length), 0, task);
      }
    }
    saveTasks();
    render();
  });
}

function validateTitle(input) {
  if (!input.value.trim()) {
    input.setCustomValidity("Please enter a task name.");
    input.reportValidity();
    return false;
  }
  return true;
}

taskForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!validateTitle(titleInput)) return;

  const task = {
    id: newId(),
    title: titleInput.value.trim(),
    priority: priorityInput.value,
    date: dateInput.value,
    completed: false,
    example: false
  };
  tasks.unshift(task);
  if (!matchesView(task, currentView)) currentView = "all";
  saveTasks();
  render();
  taskForm.reset();
  dateInput.value = localDate();
  titleInput.focus();
  showToast("Task added.");
});

function openEdit(task) {
  editingId = task.id;
  editName.value = task.title;
  editName.setCustomValidity("");
  $("#edit-priority").value = task.priority;
  $("#edit-date").value = task.date;
  dialog.showModal();
  editName.focus();
}

function closeEdit() {
  dialog.close();
}

editForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!validateTitle(editName)) return;
  const task = tasks.find((item) => item.id === editingId);
  if (!task) {
    closeEdit();
    return;
  }
  task.title = editName.value.trim();
  task.priority = $("#edit-priority").value;
  task.date = $("#edit-date").value;
  task.example = false;
  saveTasks();
  closeEdit();
  render();
  showToast("Changes saved.");
});

[titleInput, editName].forEach((input) => {
  input.addEventListener("input", () => input.setCustomValidity(""));
});
$("#close-dialog").addEventListener("click", closeEdit);
$("#cancel-edit").addEventListener("click", closeEdit);
dialog.addEventListener("close", () => { editingId = null; });

document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    currentView = button.dataset.view;
    render();
  });
});

$("#sort-order").addEventListener("change", render);
$("#remove-examples").addEventListener("click", () => removeTasks((task) => task.example, "Example tasks removed."));
$("#clear-completed").addEventListener("click", () => removeTasks((task) => task.completed, "Completed tasks cleared."));
$("#undo-button").addEventListener("click", () => {
  const action = undoAction;
  hideToast();
  if (action) {
    action();
    showToast("Deleted tasks restored.");
  }
});
$("#close-toast").addEventListener("click", hideToast);

window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY) return;
  tasks = event.newValue === null ? [] : loadTasks();
  if (dialog.open) closeEdit();
  hideToast();
  render();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) render();
});

dateInput.value = localDate();
saveTasks();
render();
