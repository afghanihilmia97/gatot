const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = { data: null, view: "dashboard", roomId: null, signup: false, refreshTimer: null, toastTimer: null, agentHistory: [], videoSignature: null };
const statusLabels = { todo: "Akan dikerjakan", doing: "Sedang dikerjakan", done: "Selesai" };
const videoStatusLabels = { queued: "Dalam antrean", running: "Sedang dibuat", completed: "Selesai", failed: "Gagal" };

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error("Server memberikan respons yang tidak valid."); }
  if (!response.ok) throw new Error(result.error || "Permintaan tidak berhasil.");
  return result;
}

function notify(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function setAuthMode(signup) {
  state.signup = signup;
  $("#auth-title").textContent = signup ? "Buat ruang kerja kamu." : "Selamat datang kembali.";
  $("#auth-copy").textContent = signup
    ? "Mulai workspace baru atau gabung ke workspace tim."
    : "Masuk untuk melanjutkan pekerjaan bersama tim.";
  $("#name-field").hidden = !signup;
  $("#invite-field").hidden = !signup;
  $("#auth-form").elements.password.autocomplete = signup ? "new-password" : "current-password";
  $("#auth-submit").innerHTML = signup ? "Buat akun <span>↗</span>" : "Masuk ke kantor <span>↗</span>";
  $("#auth-switch-copy").textContent = signup ? "Sudah punya akun?" : "Belum punya akun?";
  $("#auth-toggle").textContent = signup ? "Masuk" : "Buat akun";
}

async function loadState() {
  try {
    state.data = await api("/api/state", { headers: {} });
    $("#auth-screen").hidden = true;
    $("#app-shell").hidden = false;
    render();
  } catch (error) {
    if (error.message.includes("masuk") || error.message.includes("Sesi berakhir")) {
      showAuth();
      return;
    }
    notify(error.message);
  }
}

function showAuth() {
  $("#app-shell").hidden = true;
  $("#auth-screen").hidden = false;
}

function initials(name) {
  return (name || "?").trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

function escapeDate(value, options = { day: "numeric", month: "short" }) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Belum ditentukan" : new Intl.DateTimeFormat("id-ID", options).format(date);
}

function render() {
  const data = state.data;
  if (!data) return;
  $("#workspace-name").textContent = data.workspace.name;
  $("#invite-code").textContent = data.workspace.invite_code;
  $("#profile-name").textContent = data.user.name;
  $("#profile-email").textContent = data.user.email;
  $("#profile-avatar").textContent = initials(data.user.name);
  $("#top-avatar").textContent = initials(data.user.name);
  $("#ai-name").textContent = data.user.name.split(/\s+/)[0];
  $("#today-label").textContent = escapeDate(new Date(), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const hour = new Date().getHours();
  $("#welcome-title").textContent = `${hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 18 ? "Selamat sore" : "Selamat malam"}, ${data.user.name.split(/\s+/)[0]}.`;
  $("#welcome-date").textContent = escapeDate(new Date(), { weekday: "long", day: "numeric", month: "long", year: "numeric" }).toUpperCase();
  $("#stat-open").textContent = data.tasks.filter(task => task.status !== "done").length;
  $("#stat-doing").textContent = data.tasks.filter(task => task.status === "doing").length;
  $("#stat-done").textContent = data.tasks.filter(task => task.status === "done").length;
  $("#stat-events").textContent = data.events.filter(event => new Date(event.starts_at) >= new Date()).length;
  $("#stat-members").textContent = data.members.length;
  $("#nav-task-count").textContent = data.tasks.filter(task => task.status !== "done").length;
  $("#member-total").textContent = `${data.members.length} anggota`;
  renderRooms();
  renderTasks();
  renderEvents();
  renderMembers();
  renderMessages();
  renderVideos();
  showView(state.view);
}

function renderVideos() {
  const videos = state.data.videos || [];
  const signature = JSON.stringify(videos);
  if (signature === state.videoSignature) return;
  state.videoSignature = signature;
  const list = $("#video-job-list");
  list.replaceChildren();
  if (!videos.length) {
    list.append(empty("Belum ada video. Hasil pembuatan akan muncul di sini."));
    return;
  }
  for (const video of videos) {
    const card = document.createElement("article");
    card.className = "panel video-job-card";
    const header = document.createElement("div");
    header.className = "video-job-header";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${video.actual_duration} detik · ${video.aspect_ratio}`;
    const metadata = document.createElement("p");
    metadata.textContent = `${videoStatusLabels[video.status] || video.status} · ${video.creator} · ${escapeDate(video.created_at)}`;
    details.append(title, metadata);
    const operations = document.createElement("span");
    operations.className = "video-operation-count";
    operations.textContent = `${video.operation_count} operasi`;
    header.append(details, operations);
    const prompt = document.createElement("p");
    prompt.className = "video-prompt";
    prompt.textContent = video.prompt;
    card.append(header, prompt);

    if (video.status === "completed") {
      const player = document.createElement("video");
      player.className = "video-player";
      player.controls = true;
      player.preload = "metadata";
      player.src = `/api/videos/${encodeURIComponent(video.id)}/file`;
      const download = document.createElement("a");
      download.className = "subtle-link video-download";
      download.href = player.src;
      download.download = `mark-veo-${video.id}.mp4`;
      download.textContent = "Unduh MP4 ↓";
      card.append(player, download);
    } else if (video.status === "failed") {
      const error = document.createElement("p");
      error.className = "video-error";
      error.textContent = video.error || "Pembuatan video gagal.";
      card.append(error);
    } else {
      const progressText = document.createElement("p");
      progressText.className = "video-progress-text";
      progressText.textContent = video.progress_text;
      const progress = document.createElement("progress");
      progress.className = "video-progress";
      progress.max = 100;
      progress.value = video.progress;
      progress.setAttribute("aria-label", `${video.progress}% selesai`);
      card.append(progressText, progress);
    }
    list.append(card);
  }
}

function renderRooms() {
  const list = $("#room-list");
  list.replaceChildren();
  const select = $("#chat-room-select");
  const previous = state.roomId;
  select.replaceChildren();
  for (const room of state.data.rooms) {
    const button = document.createElement("button");
    button.className = `room-button${room.id === state.roomId ? " active" : ""}`;
    button.innerHTML = '<span class="room-hash">#</span>';
    const label = document.createElement("span");
    label.className = "room-name";
    label.textContent = room.name;
    button.append(label);
    button.addEventListener("click", () => { state.roomId = room.id; renderRooms(); renderMessages(); });
    list.append(button);
    const option = document.createElement("option");
    option.value = room.id;
    option.textContent = `# ${room.name}`;
    select.append(option);
  }
  if (!state.data.rooms.some(room => room.id === state.roomId)) state.roomId = state.data.rooms[0]?.id ?? null;
  if (state.roomId) select.value = state.roomId;
  select.onchange = () => {
    state.roomId = Number(select.value);
    renderRooms();
    renderMessages();
  };
  const current = state.data.rooms.find(room => room.id === state.roomId);
  $("#chat-room-title").textContent = current?.name || "Belum ada ruang";
  if (previous !== state.roomId) renderMessages();
}

function renderTasks() {
  const tasks = state.data.tasks;
  const preview = $("#task-preview");
  preview.replaceChildren();
  const latest = [...tasks].sort((a, b) => b.id - a.id).slice(0, 4);
  if (!latest.length) preview.append(empty("Belum ada tugas. Buat tugas pertamamu di halaman Tugas."));
  for (const task of latest) {
    const row = document.createElement("div");
    row.className = "task-preview-row";
    const check = document.createElement("span");
    check.className = `task-check${task.status === "done" ? " done" : ""}`;
    const title = document.createElement("span");
    title.className = "task-preview-title";
    title.textContent = task.title;
    const meta = document.createElement("span");
    meta.className = "task-preview-meta";
    meta.textContent = task.assignee || statusLabels[task.status];
    row.append(check, title, meta);
    preview.append(row);
  }
  const columns = $("#task-columns");
  columns.replaceChildren();
  for (const [status, label] of Object.entries(statusLabels)) {
    const column = document.createElement("section");
    column.className = "task-column";
    const matching = tasks.filter(task => task.status === status);
    const heading = document.createElement("div");
    heading.className = "task-column-head";
    const headingText = document.createElement("strong");
    headingText.textContent = label;
    const count = document.createElement("span");
    count.textContent = matching.length;
    heading.append(headingText, count);
    column.append(heading);
    if (!matching.length) column.append(empty("Belum ada tugas"));
    for (const task of matching) column.append(taskCard(task));
    columns.append(column);
  }
}

function taskCard(task) {
  const card = document.createElement("article");
  card.className = "task-card";
  const title = document.createElement("p");
  title.className = "task-card-title";
  title.textContent = task.title;
  const meta = document.createElement("div");
  meta.className = "task-card-meta";
  const assignee = document.createElement("span");
  assignee.textContent = task.assignee ? `♙ ${task.assignee}` : `Oleh ${task.creator}`;
  const due = document.createElement("span");
  due.textContent = task.due_date ? escapeDate(`${task.due_date}T12:00:00`) : "";
  meta.append(assignee, due);
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Ubah status tugas ${task.title}`);
  for (const [value, label] of Object.entries(statusLabels)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = task.status === value;
    select.append(option);
  }
  select.addEventListener("change", async () => {
    try {
      await api(`/api/tasks/${task.id}`, { method: "PATCH", body: JSON.stringify({ status: select.value }) });
      await loadState();
    } catch (error) { notify(error.message); }
  });
  card.append(title, meta, select);
  return card;
}

function renderEvents() {
  const now = new Date();
  const upcoming = state.data.events
    .filter(event => !Number.isNaN(new Date(event.starts_at).getTime()) && new Date(event.starts_at) >= now)
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));
  $("#agenda-preview").replaceChildren();
  $("#agenda-full").replaceChildren();
  if (!upcoming.length) {
    $("#agenda-preview").append(empty("Belum ada agenda. Tambahkan jadwal tim."));
    $("#agenda-full").append(empty("Belum ada agenda terjadwal."));
  }
  for (const event of upcoming) {
    $("#agenda-full").append(eventRow(event));
  }
  for (const event of upcoming.slice(0, 3)) {
    $("#agenda-preview").append(eventRow(event));
  }
}

function eventRow(event) {
  const row = document.createElement("div");
  row.className = "agenda-item";
  const date = new Date(event.starts_at);
  const dateBox = document.createElement("div");
  dateBox.className = "agenda-date";
  const day = document.createElement("strong");
  day.textContent = Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("id-ID", { day: "numeric" }).format(date);
  const month = document.createElement("small");
  month.textContent = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("id-ID", { month: "short" }).format(date);
  dateBox.append(day, month);
  const copy = document.createElement("div");
  copy.className = "agenda-copy";
  const title = document.createElement("strong");
  title.textContent = event.title;
  const time = document.createElement("small");
  time.textContent = Number.isNaN(date.getTime()) ? event.starts_at : `${escapeDate(event.starts_at, { weekday: "short", hour: "2-digit", minute: "2-digit" })} · oleh ${event.creator}`;
  copy.append(title, time);
  row.append(dateBox, copy);
  return row;
}

function renderMembers() {
  const list = $("#member-list");
  list.replaceChildren();
  for (const member of state.data.members) {
    const chip = document.createElement("div");
    chip.className = "member-chip";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = initials(member.name);
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = member.name;
    const email = document.createElement("small");
    email.textContent = member.email;
    copy.append(name, email);
    chip.append(avatar, copy);
    list.append(chip);
  }
}

function renderMessages() {
  if (!state.data) return;
  const list = $("#message-list");
  const currentRoom = state.data.rooms.find(room => room.id === state.roomId);
  $("#chat-room-title").textContent = currentRoom?.name || "Belum ada ruang";
  list.replaceChildren();
  const messages = state.data.messages.filter(message => message.room_id === state.roomId);
  if (!messages.length) list.append(empty("Percakapan dimulai di sini. Kirim pesan pertama ke tim."));
  for (const message of messages) {
    const row = document.createElement("article");
    row.className = "message";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.textContent = initials(message.author);
    const body = document.createElement("div");
    body.className = "message-body";
    const meta = document.createElement("div");
    meta.className = "message-meta";
    const author = document.createElement("strong");
    author.textContent = message.author;
    const timestamp = document.createElement("time");
    const parsed = new Date(`${message.created_at.replace(" ", "T")}Z`);
    timestamp.textContent = Number.isNaN(parsed.getTime()) ? "" : new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit" }).format(parsed);
    meta.append(author, timestamp);
    const content = document.createElement("p");
    content.className = "message-content";
    content.textContent = message.content;
    body.append(meta, content);
    row.append(avatar, body);
    list.append(row);
  }
  list.scrollTop = list.scrollHeight;
}

function empty(message) {
  const note = document.createElement("p");
  note.className = "empty-note";
  note.textContent = message;
  return note;
}

function showView(view) {
  state.view = view;
  $$(".view-panel").forEach(panel => { panel.hidden = panel.id !== `view-${view}`; });
  $$(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.nav === view));
  const labels = { dashboard: "Ringkasan", chat: "Obrolan", tasks: "Tugas", calendar: "Jadwal", ai: "Asisten AI", videos: "Video Veo" };
  $("#page-crumb").textContent = labels[view] || "Ringkasan";
}

$$("[data-nav]").forEach(button => button.addEventListener("click", () => showView(button.dataset.nav)));
$("#auth-toggle").addEventListener("click", () => setAuthMode(!state.signup));
$("#auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const authForm = event.currentTarget;
  const form = new FormData(authForm);
  const payload = Object.fromEntries(form.entries());
  const endpoint = state.signup ? "/api/register" : "/api/login";
  const button = $("#auth-submit");
  button.disabled = true;
  try {
    await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    authForm.reset();
    await loadState();
  } catch (error) { notify(error.message); }
  finally { button.disabled = false; }
});

$("#logout-button").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST", body: "{}" });
    state.data = null;
    showAuth();
  } catch (error) { notify(error.message); }
});

$("#copy-invite").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(state.data.workspace.invite_code);
    notify("Kode undangan disalin.");
  } catch { notify(`Kode undangan: ${state.data.workspace.invite_code}`); }
});

$("#add-room").addEventListener("click", async () => {
  const name = window.prompt("Nama ruang baru:");
  if (!name?.trim()) return;
  try {
    const room = await api("/api/rooms", { method: "POST", body: JSON.stringify({ name }) });
    state.roomId = room.id;
    await loadState();
    showView("chat");
  } catch (error) { notify(error.message); }
});

$("#message-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = event.currentTarget.elements.content;
  if (!state.roomId || !input.value.trim()) return;
  try {
    await api("/api/messages", { method: "POST", body: JSON.stringify({ room_id: state.roomId, content: input.value }) });
    input.value = "";
    await loadState();
    showView("chat");
  } catch (error) { notify(error.message); }
});

$("#task-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    await api("/api/tasks", { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    await loadState();
    showView("tasks");
    notify("Tugas ditambahkan.");
  } catch (error) { notify(error.message); }
});

$("#event-form").addEventListener("submit", async event => {
  event.preventDefault();
  const eventForm = event.currentTarget;
  const form = new FormData(eventForm);
  const payload = { title: form.get("title"), starts_at: new Date(form.get("starts_at")).toISOString() };
  try {
    await api("/api/events", { method: "POST", body: JSON.stringify(payload) });
    eventForm.reset();
    await loadState();
    showView("calendar");
    notify("Agenda ditambahkan.");
  } catch (error) { notify(error.message); }
});

function videoOperationCount(duration) {
  return 1 + Math.max(0, Math.ceil((duration - 8) / 7));
}

$("#video-duration").addEventListener("change", event => {
  const duration = Number(event.currentTarget.value);
  const count = videoOperationCount(duration);
  const actualDuration = 8 + (count - 1) * 7;
  $("#video-operation-estimate").textContent = `${count} operasi Veo`;
  $("#video-duration-estimate").textContent = `Hasil video: sekitar ${actualDuration} detik.`;
});

$("#video-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const button = $("#video-submit");
  const duration = Number(values.get("duration"));
  button.disabled = true;
  try {
    const result = await api("/api/videos", {
      method: "POST",
      body: JSON.stringify({
        prompt: values.get("prompt"),
        duration,
        aspect_ratio: values.get("aspect_ratio"),
        confirm_cost: values.get("confirm_cost") === "on",
      }),
    });
    form.reset();
    $("#video-operation-estimate").textContent = "1 operasi Veo";
    $("#video-duration-estimate").textContent = "Hasil video: sekitar 8 detik.";
    await refreshWorkspace();
    showView("videos");
    notify(`Job video dimulai: ${result.operation_count} operasi, hasil sekitar ${result.actual_duration} detik.`);
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
});

function agentActionLabel(action) {
  if (action.error) return `Belum dilakukan: ${action.error}`;
  if (action.type === "create_task") return `Tugas dibuat: ${action.title}`;
  if (action.type === "update_task_status") return `Status tugas #${action.id} → ${statusLabels[action.status]}`;
  if (action.type === "create_event") return `Agenda dibuat: ${action.title}`;
  if (action.type === "create_room") return `Ruang dibuat: #${action.name}`;
  if (action.type === "send_message") return `Draf untuk #${action.room_name}: ${action.content}`;
  return "Tindakan selesai.";
}

function renderAgentHistory() {
  const answer = $("#ai-answer");
  answer.replaceChildren();
  if (!state.agentHistory.length) {
    const mark = document.createElement("div");
    mark.className = "ai-answer-mark";
    mark.textContent = "✳";
    const text = document.createElement("p");
    text.textContent = "Asisten siap membantu menyusun pekerjaan workspace kamu. Coba pilih salah satu ide di atas atau ketik pertanyaan.";
    answer.append(mark, text);
    return;
  }

  for (const entry of state.agentHistory) {
    const row = document.createElement("article");
    row.className = `agent-message${entry.role === "user" ? " agent-message-user" : ""}`;
    const mark = document.createElement("div");
    mark.className = `agent-answer-mark${entry.role === "user" ? " agent-user-mark" : ""}`;
    mark.textContent = entry.role === "user" ? initials(state.data?.user.name) : "✳";
    const body = document.createElement("div");
    body.className = "agent-message-body";
    const text = document.createElement("p");
    text.textContent = entry.content;
    body.append(text);

    for (const action of entry.actions || []) {
      const result = document.createElement("div");
      result.className = `agent-action-result${action.error ? " agent-action-error" : ""}`;
      const description = document.createElement("span");
      description.textContent = agentActionLabel(action);
      result.append(description);
      if (action.confirmation_id && !action.confirmed) {
        const confirm = document.createElement("button");
        confirm.className = "button button-primary agent-confirm-button";
        confirm.type = "button";
        confirm.textContent = `Kirim ke #${action.room_name}`;
        confirm.addEventListener("click", () => confirmAgentMessage(action, confirm));
        result.append(confirm);
      } else if (action.confirmed) {
        const sent = document.createElement("span");
        sent.className = "agent-confirmed";
        sent.textContent = "Terkirim";
        result.append(sent);
      }
      body.append(result);
    }
    row.append(mark, body);
    answer.append(row);
  }
  answer.scrollTop = answer.scrollHeight;
}

async function confirmAgentMessage(action, button) {
  button.disabled = true;
  try {
    const result = await api("/api/ai/confirm", {
      method: "POST",
      body: JSON.stringify({ draft_id: action.confirmation_id }),
    });
    action.confirmed = true;
    await refreshWorkspace();
    renderAgentHistory();
    notify("Pesan AI berhasil dikirim ke ruang tim.");
    const room = state.data?.rooms.find(item => item.id === result.room_id);
    if (room) {
      state.roomId = room.id;
      renderRooms();
    }
  } catch (error) {
    button.disabled = false;
    notify(error.message);
  }
}

async function askAI(message) {
  state.agentHistory.push({ role: "user", content: message });
  const userEntry = state.agentHistory.at(-1);
  state.agentHistory.push({ role: "model", content: "Sedang memahami instruksi dan workspace…", actions: [] });
  renderAgentHistory();
  const assistantEntry = state.agentHistory.at(-1);
  const submitButton = $("#ai-form button[type=\"submit\"]");
  const suggestionButtons = $$(".suggestion-chip");
  submitButton.disabled = true;
  suggestionButtons.forEach(button => { button.disabled = true; });
  try {
    const history = state.agentHistory
      .slice(0, -2)
      .slice(-12)
      .map(({ role, content, historyContent }) => ({
        role,
        content: historyContent || content,
      }));
    const result = await api("/api/ai", {
      method: "POST",
      body: JSON.stringify({ message: userEntry.content, history }),
    });
    assistantEntry.content = result.answer;
    assistantEntry.actions = result.actions || [];
    const historyResult = assistantEntry.actions
      .map(action => action.error ? `Failed: ${action.error}` : `${action.type}: ${agentActionLabel(action)}`)
      .join("\n");
    assistantEntry.historyContent = historyResult
      ? `${assistantEntry.content}\n\nWorkspace action results:\n${historyResult}`
      : assistantEntry.content;
    await refreshWorkspace();
  } catch (error) {
    assistantEntry.content = `Agent tidak dapat menyelesaikan permintaan: ${error.message}`;
  } finally {
    submitButton.disabled = false;
    suggestionButtons.forEach(button => { button.disabled = false; });
    renderAgentHistory();
  }
}

$("#ai-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = event.currentTarget.elements.message;
  const message = input.value.trim();
  if (!message) return;
  input.value = "";
  await askAI(message);
});

$("#ai-form textarea").addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    $("#ai-form").requestSubmit();
  }
});

$$(".suggestion-chip").forEach(button => button.addEventListener("click", () => askAI(button.dataset.prompt)));

async function refreshWorkspace() {
  if (!state.data) return;
  try {
    const fresh = await api("/api/state", { headers: {} });
    state.data = fresh;
    render();
  } catch (error) {
    if (error.message.includes("masuk") || error.message.includes("Sesi berakhir")) {
      clearInterval(state.refreshTimer);
      state.data = null;
      showAuth();
    }
  }
}

setAuthMode(false);
loadState();
state.refreshTimer = setInterval(refreshWorkspace, 12_000);
