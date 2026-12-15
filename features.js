/* ============================================================
   Study Battle — المرحلة 1: صفحات الطالب الجديدة
   المهام اليومية، وضع التركيز، الجداول، التقويم، الامتحانات،
   الإحصائيات، الإنجازات، النقاط الآلية، الإعدادات
   ============================================================ */
export function registerFeatures(api) {
  const { S, VIEWS, ACT, $, $$, esc, icon, ms, toast, openModal, confirmBox, run, avatar, badge, emptyBox,
    pageHead, firstName, db, fb, scheduleRender, mountView, noteCard } = api;
  const { doc, collection, writeBatch, serverTimestamp, increment } = fb;

  /* ---------- أدوات التاريخ والوقت ---------- */
  const pad = (n) => String(n).padStart(2, "0");
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const wdOf = (d) => (d.getDay() + 1) % 7; // السبت = 0 ... الجمعة = 6
  const weekStart = (d) => addDays(d, -wdOf(d));
  const todayKey = () => key(new Date());
  const DAYS = ["السبت", "الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const minOf = (t) => { if (!t) return null; const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const fmtDur = (sec) => { const m = Math.round(sec / 60); const h = Math.floor(m / 60); const r = m % 60; return h ? `${h}س${r ? ` ${r}د` : ""}` : `${r}د`; };
  const fmtClock = (t) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "م" : "ص"}`; };
  const fmtTimeRange = (s, e) => (s && e ? `${fmtClock(s)} – ${fmtClock(e)}` : s ? fmtClock(s) : "طوال اليوم");
  const dayLabel = (k) => { const d = parseKey(k); return `${DAYS[wdOf(d)]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const D = (n) => S.data[n] || [];
  const myUid = () => S.user.uid;
  const prefs = () => ({ dailyGoalMin: 120, weeklyGoalMin: 600, pomodoroWork: 25, pomodoroBreak: 5, ...((S.me && S.me.prefs) || {}) });

  /* ---------- حفظ وحذف عام ---------- */
  async function saveDoc(col, id, data) {
    const b = writeBatch(db);
    if (id) b.update(doc(db, col, id), { ...data, updatedAt: serverTimestamp() });
    else b.set(doc(collection(db, col)), { ...data, uid: myUid(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    await b.commit();
  }

  /* ---------- نماذج عامة ---------- */
  function subjectList() {
    const s = new Set();
    ["studyTasks", "lessonSchedules", "timetables", "exams", "studySessions"].forEach((c) => D(c).forEach((x) => { if (x.subject) s.add(x.subject); }));
    return [...s].sort((a, b) => a.localeCompare(b, "ar"));
  }
  function fieldHtml(f) {
    const v = f.value ?? "";
    let inner;
    if (f.type === "select") inner = `<select id="f-${f.id}">${f.options.map(([val, lab]) => `<option value="${esc(val)}" ${String(val) === String(v) ? "selected" : ""}>${esc(lab)}</option>`).join("")}</select>`;
    else if (f.type === "textarea") inner = `<textarea id="f-${f.id}" maxlength="${f.max || 400}" placeholder="${esc(f.placeholder || "")}">${esc(v)}</textarea>`;
    else inner = `<input id="f-${f.id}" type="${f.type || "text"}" value="${esc(v)}" ${f.max ? `maxlength="${f.max}"` : ""} ${f.min !== undefined ? `min="${f.min}"` : ""} ${f.maxn !== undefined ? `max="${f.maxn}"` : ""} ${f.list ? `list="dl-subjects" autocomplete="off"` : ""} placeholder="${esc(f.placeholder || "")}">`;
    return `<label class="field" id="w-${f.id}"><span>${esc(f.label)}${f.required ? " *" : ""}</span>${inner}</label>`;
  }
  function formModal({ title, fields, saveLabel = "حفظ", onSave, validate, onMount }) {
    const flat = fields.flat();
    const html = `<h2>${esc(title)}</h2>` +
      fields.map((f) => (Array.isArray(f) ? `<div class="two-col">${f.map(fieldHtml).join("")}</div>` : fieldHtml(f))).join("") +
      `<datalist id="dl-subjects">${subjectList().map((s) => `<option value="${esc(s)}">`).join("")}</datalist>` +
      `<p class="form-error" id="fm-err"></p><div class="modal-actions"><button class="btn ghost" data-close>إلغاء</button><button class="btn primary" id="fm-save">${esc(saveLabel)}</button></div>`;
    openModal(html, {
      onMount: (el, close) => {
        if (onMount) onMount(el);
        $("#fm-save", el).addEventListener("click", (ev) => {
          const vals = {};
          flat.forEach((f) => { const i = $(`#f-${f.id}`, el); vals[f.id] = i ? (f.type === "number" ? (i.value === "" ? null : Number(i.value)) : i.value.trim()) : ""; });
          const err = $("#fm-err", el); err.textContent = "";
          for (const f of flat) if (f.required && (vals[f.id] === "" || vals[f.id] === null)) { err.textContent = `اكتب: ${f.label}`; return; }
          const msg = validate && validate(vals);
          if (msg) { err.textContent = msg; return; }
          run(ev.currentTarget, async () => { await onSave(vals); close(); }, "تم الحفظ");
        });
      }
    });
  }
  async function confirmDelete(col, id, text) {
    if (!(await confirmBox({ title: "تأكيد الحذف", text, ok: "حذف", danger: true }))) return;
    await run(null, async () => { const b = writeBatch(db); b.delete(doc(db, col, id)); await b.commit(); }, "تم الحذف");
  }

  /* ---------- النقاط الآلية ---------- */
  const DEFAULTS = { task: 5, session: 5, dailyCap: 50 };
  const cfg = (k) => (S.settings && typeof S.settings[k] === "number" ? S.settings[k] : DEFAULTS[k]);
  const utcKey = () => { const d = new Date(); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`; };
  const dailyDoc = () => D("pointsDaily").find((x) => x.id === `${myUid()}_${utcKey()}`);
  const pointsToday = () => (dailyDoc() ? dailyDoc().total || 0 : 0);
  const hasAward = (kind, id) => D("pointsHistory").some((h) => h.id === `${kind}_${id}`);
  const canAward = (kind, id) => !hasAward(kind, id) && pointsToday() + cfg(kind) <= cfg("dailyCap");
  function addAward(b, kind, sourceId) {
    const amount = cfg(kind), hid = `${kind}_${sourceId}`, uid = myUid();
    b.set(doc(db, "pointsHistory", hid), { uid, amount, reason: kind === "task" ? "إكمال مهمة" : "جلسة مذاكرة", sourceType: kind, sourceId, createdAt: serverTimestamp() });
    const dk = `${uid}_${utcKey()}`;
    if (dailyDoc()) b.update(doc(db, "pointsDaily", dk), { total: increment(amount), lastAwardId: hid });
    else b.set(doc(db, "pointsDaily", dk), { uid, total: amount, lastAwardId: hid });
    b.update(doc(db, "users", uid), { points: increment(amount), lastAwardId: hid });
    b.update(doc(db, "leaderboard", uid), { points: increment(amount), lastAwardId: hid });
    return amount;
  }

  /* ---------- إحصائيات ---------- */
  function activityData() {
    const secByDay = {}, tasksByDay = {};
    D("studySessions").forEach((s) => { secByDay[s.date] = (secByDay[s.date] || 0) + (s.durationSec || 0); });
    D("studyTasks").forEach((t) => { if (t.done && t.doneAt) { const k = key(new Date(t.doneAt)); tasksByDay[k] = (tasksByDay[k] || 0) + 1; } });
    const active = new Set([...Object.keys(secByDay), ...Object.keys(tasksByDay)]);
    return { secByDay, tasksByDay, active };
  }
  function streakOf(a) { let d = new Date(), n = 0; if (!a.active.has(key(d))) d = addDays(d, -1); while (a.active.has(key(d))) { n++; d = addDays(d, -1); } return n; }
  function perfectWeek(a) {
    const weeks = {};
    a.active.forEach((k) => { const ws = key(weekStart(parseKey(k))); (weeks[ws] = weeks[ws] || new Set()).add(k); });
    return Object.values(weeks).some((s) => s.size >= 7);
  }
  function weekSec(a) { const ws = weekStart(new Date()); let t = 0; for (let i = 0; i < 7; i++) t += a.secByDay[key(addDays(ws, i))] || 0; return t; }
  function stats() {
    const a = activityData();
    const totalSec = Object.values(a.secByDay).reduce((x, y) => x + y, 0);
    const tasksDone = D("studyTasks").filter((t) => t.done).length;
    return { a, totalSec, tasksDone, sessions: D("studySessions").length, streak: streakOf(a), perfect: perfectWeek(a), todaySec: a.secByDay[todayKey()] || 0, weekSec: weekSec(a) };
  }
  const ACHIEVEMENTS = [
    { k: "first_task", t: "First Task", d: "أكمل أول مهمة", ic: "check-circle", target: 1, val: (s) => s.tasksDone },
    { k: "first_session", t: "First Study Session", d: "سجّل أول جلسة مذاكرة", ic: "clock", target: 1, val: (s) => s.sessions },
    { k: "streak3", t: "Study Streak ×3", d: "3 أيام مذاكرة متتالية", ic: "zap", target: 3, val: (s) => s.streak },
    { k: "streak7", t: "Study Streak ×7", d: "7 أيام متتالية", ic: "zap", target: 7, val: (s) => s.streak },
    { k: "streak30", t: "Study Streak ×30", d: "30 يوم متتالي", ic: "zap", target: 30, val: (s) => s.streak },
    { k: "focus10", t: "Focus Master", d: "10 ساعات تركيز إجمالاً", ic: "star", target: 36000, val: (s) => s.totalSec, fmt: (v) => fmtDur(v) },
    { k: "focus50", t: "Focus Legend", d: "50 ساعة تركيز إجمالاً", ic: "award", target: 180000, val: (s) => s.totalSec, fmt: (v) => fmtDur(v) },
    { k: "perfect", t: "Perfect Week", d: "نشاط في كل أيام أسبوع كامل", ic: "calendar", target: 1, val: (s) => (s.perfect ? 1 : 0) },
    { k: "tasks25", t: "Task Crusher", d: "أكمل 25 مهمة", ic: "list", target: 25, val: (s) => s.tasksDone },
    { k: "tasks100", t: "Task Machine", d: "أكمل 100 مهمة", ic: "list", target: 100, val: (s) => s.tasksDone }
  ];

  /* ---------- أحداث اليوم (للوحة والتقويم) ---------- */
  const TYPES = { lesson: ["موعد", "lesson"], study: ["مذاكرة", "study"], task: ["مهمة", "task"], exam: ["امتحان", "exam"], event: ["حدث", "event"] };
  function eventsOn(k) {
    const w = wdOf(parseKey(k)), ev = [];
    D("lessonSchedules").forEach((x) => { if ((x.date && x.date === k) || (!x.date && x.weekday === w)) ev.push({ type: "lesson", id: x.id, title: x.title, sub: x.subject, start: x.start, end: x.end, place: x.place }); });
    D("timetables").forEach((x) => { if (x.weekday === w) ev.push({ type: "study", id: x.id, title: x.subject, sub: x.topic, start: x.start, end: x.end, done: (x.doneDates || []).includes(k) }); });
    D("studyTasks").forEach((x) => { if (x.dueDate === k) ev.push({ type: "task", id: x.id, title: x.title, sub: x.subject, done: x.done }); });
    D("exams").forEach((x) => { if (x.date === k) ev.push({ type: "exam", id: x.id, title: x.name, sub: x.subject, start: x.time }); });
    D("calendarEvents").forEach((x) => { if (x.date === k) ev.push({ type: "event", id: x.id, title: x.title, sub: x.notes, start: x.start, end: x.end }); });
    return ev.sort((a, b) => (minOf(a.start) ?? 9999) - (minOf(b.start) ?? 9999));
  }
  function agendaHtml(k, { actions = false } = {}) {
    const ev = eventsOn(k);
    if (!ev.length) return `<p class="muted small" style="padding:6px 2px">لا توجد أحداث في هذا اليوم.</p>`;
    return `<div class="list">${ev.map((e) => `
      <div class="row ${e.done ? "is-done" : ""}">
        <span class="ev-dot ev-${e.type}"></span>
        <div class="grow"><div class="title">${esc(e.title)}${e.done ? " ✓" : ""}</div>
          <div class="sub">${TYPES[e.type][0]} · ${fmtTimeRange(e.start, e.end)}${e.sub ? ` · ${esc(e.sub)}` : ""}${e.place ? ` · ${esc(e.place)}` : ""}</div></div>
        ${actions && e.type === "event" ? `<button class="btn ghost sm" data-act="ev-edit" data-id="${e.id}">${icon("edit")}</button><button class="btn danger-soft sm" data-act="ev-del" data-id="${e.id}">${icon("trash")}</button>` : ""}
      </div>`).join("")}</div>`;
  }

  /* ============================================================
     الإعدادات
     ============================================================ */
  VIEWS.student.settings = {
    needs: [],
    render() {
      const p = prefs();
      return `${pageHead("الإعدادات", "أهدافك وإعدادات المؤقّت")}
        <div class="card" style="max-width:560px">
          <div class="two-col">
            <label class="field"><span>هدف المذاكرة اليومي (دقيقة)</span><input id="st-daily" type="number" min="10" max="720" value="${p.dailyGoalMin}"></label>
            <label class="field"><span>هدف المذاكرة الأسبوعي (دقيقة)</span><input id="st-weekly" type="number" min="30" max="5000" value="${p.weeklyGoalMin}"></label>
            <label class="field"><span>مدة التركيز في Pomodoro (دقيقة)</span><input id="st-pw" type="number" min="5" max="120" value="${p.pomodoroWork}"></label>
            <label class="field"><span>مدة الراحة (دقيقة)</span><input id="st-pb" type="number" min="1" max="60" value="${p.pomodoroBreak}"></label>
          </div>
          <div class="actions"><button class="btn primary" data-act="settings-save">حفظ الإعدادات</button>
            <button class="btn ghost" data-act="edit-profile">${icon("edit")} تعديل الملف الشخصي</button></div>
        </div>`;
    }
  };
  ACT["settings-save"] = (el) => {
    const n = (id, lo, hi, d) => { const v = Math.round(Number($(id).value)); return v >= lo && v <= hi ? v : d; };
    const p = prefs();
    const next = { dailyGoalMin: n("#st-daily", 10, 720, p.dailyGoalMin), weeklyGoalMin: n("#st-weekly", 30, 5000, p.weeklyGoalMin), pomodoroWork: n("#st-pw", 5, 120, p.pomodoroWork), pomodoroBreak: n("#st-pb", 1, 60, p.pomodoroBreak) };
    run(el, async () => { const b = writeBatch(db); b.update(doc(db, "users", myUid()), { prefs: next }); await b.commit(); }, "تم حفظ الإعدادات");
  };

  /* ============================================================
     المهام اليومية
     ============================================================ */
  const P = { date: todayKey() };
  const PRI = { high: ["عالية", "bad"], med: ["متوسطة", "warn"], low: ["منخفضة", "info"] };
  function taskForm(t) {
    formModal({
      title: t ? "تعديل المهمة" : "مهمة جديدة",
      fields: [
        { id: "title", label: "اسم المهمة", value: t?.title, required: true, max: 120 },
        [{ id: "subject", label: "المادة", value: t?.subject, max: 60, list: true }, { id: "lesson", label: "الدرس", value: t?.lesson, max: 120 }],
        [{ id: "priority", label: "الأولوية", type: "select", value: t?.priority || "med", options: [["high", "عالية"], ["med", "متوسطة"], ["low", "منخفضة"]] },
         { id: "targetMin", label: "الوقت المستهدف (دقيقة)", type: "number", value: t?.targetMin ?? 30, min: 0, maxn: 600 }],
        { id: "dueDate", label: "موعد التنفيذ", type: "date", value: t?.dueDate || P.date, required: true }
      ],
      onSave: (v) => saveDoc("studyTasks", t?.id, t
        ? { title: v.title, subject: v.subject, lesson: v.lesson, priority: v.priority, targetMin: v.targetMin || 0, dueDate: v.dueDate }
        : { title: v.title, subject: v.subject, lesson: v.lesson, priority: v.priority, targetMin: v.targetMin || 0, dueDate: v.dueDate, done: false, doneAt: null })
    });
  }
  function taskRow(t, late) {
    const award = !t.done && canAward("task", t.id);
    return `<div class="row ${t.done ? "is-done" : ""}">
      <button class="check ${t.done ? "on" : ""}" data-act="task-toggle" data-id="${t.id}" aria-label="تبديل الإكمال">${t.done ? icon("check") : ""}</button>
      <div class="grow"><div class="title">${esc(t.title)}</div>
        <div class="sub">${[t.subject, t.lesson].filter(Boolean).map(esc).join(" · ")}${t.targetMin ? ` · ${t.targetMin}د` : ""}${late ? ` · <span class="late">متأخرة (${fmtDay2(t.dueDate)})</span>` : ""}</div></div>
      <span class="badge ${PRI[t.priority]?.[1] || "info"}">${PRI[t.priority]?.[0] || ""}</span>
      ${award ? `<span class="pts">+${cfg("task")}</span>` : ""}
      <button class="btn ghost sm" data-act="task-edit" data-id="${t.id}" aria-label="تعديل">${icon("edit")}</button>
      <button class="btn danger-soft sm" data-act="task-del" data-id="${t.id}" aria-label="حذف">${icon("trash")}</button>
    </div>`;
  }
  const fmtDay2 = (k) => { const d = parseKey(k); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  VIEWS.student.planner = {
    needs: ["studyTasks", "pointsHistory", "pointsDaily"],
    render() {
      const all = D("studyTasks");
      const today = P.date === todayKey();
      const day = all.filter((t) => t.dueDate === P.date).sort((a, b) => Number(a.done) - Number(b.done) || ({ high: 0, med: 1, low: 2 }[a.priority] - { high: 0, med: 1, low: 2 }[b.priority]));
      const late = today ? all.filter((t) => !t.done && t.dueDate < todayKey()).sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : [];
      const done = day.filter((t) => t.done).length, mins = day.reduce((s, t) => s + (t.targetMin || 0), 0);
      return `${pageHead("المهام اليومية", "أنت اللي بتنظّم مهامك. كل مهمة بتكملها بتكسّبك نقاط.", `<button class="btn primary" data-act="task-new">${icon("plus")} مهمة جديدة</button>`)}
        <div class="card-flat date-nav">
          <button class="icon-btn" data-act="pl-day" data-n="-1" aria-label="اليوم السابق">›</button>
          <div class="grow center-text"><b>${dayLabel(P.date)}</b>${today ? ` <span class="badge info">اليوم</span>` : ""}
            <div class="muted small">${done} من ${day.length} مكتملة${mins ? ` · ${mins} دقيقة مستهدفة` : ""}</div></div>
          <input type="date" id="pl-date" value="${P.date}" style="width:auto">
          ${today ? "" : `<button class="btn soft sm" data-act="pl-today">اليوم</button>`}
          <button class="icon-btn" data-act="pl-day" data-n="1" aria-label="اليوم التالي">‹</button>
        </div>
        <p class="muted small">النقاط اليومية: ${pointsToday()} / ${cfg("dailyCap")}</p>
        ${late.length ? `<div class="section-title"><span>مهام متأخرة</span></div><div class="list">${late.map((t) => taskRow(t, true)).join("")}</div>` : ""}
        <div class="section-title"><span>مهام اليوم</span></div>
        ${day.length ? `<div class="list">${day.map((t) => taskRow(t, false)).join("")}</div>` : emptyBox("list", "لا توجد مهام في هذا اليوم", "اضغط «مهمة جديدة» وابدأ تخطيط يومك.")}`;
    }
  };
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "pl-date" && e.target.value) { P.date = e.target.value; mountView(true); } });
  ACT["pl-day"] = (el) => { P.date = key(addDays(parseKey(P.date), Number(el.dataset.n))); mountView(true); };
  ACT["pl-today"] = () => { P.date = todayKey(); mountView(true); };
  ACT["task-new"] = () => taskForm(null);
  ACT["task-edit"] = (el) => taskForm(D("studyTasks").find((x) => x.id === el.dataset.id));
  ACT["task-del"] = (el) => confirmDelete("studyTasks", el.dataset.id, "هتتحذف المهمة. (النقاط اللي اتكسبت منها بتفضل زي ما هي.)");
  ACT["task-toggle"] = (el) => {
    const t = D("studyTasks").find((x) => x.id === el.dataset.id); if (!t) return;
    run(el, async () => {
      const b = writeBatch(db), ref = doc(db, "studyTasks", t.id);
      if (t.done) { b.update(ref, { done: false, doneAt: null, updatedAt: serverTimestamp() }); await b.commit(); return; }
      b.update(ref, { done: true, doneAt: Date.now(), updatedAt: serverTimestamp() });
      let got = 0;
      if (canAward("task", t.id)) got = addAward(b, "task", t.id);
      await b.commit();
      toast(got ? `أحسنت! +${got} نقطة 🎉` : hasAward("task", t.id) ? "تم إكمال المهمة (النقاط اتحسبت قبل كده)" : "تم إكمال المهمة (وصلت للحد اليومي للنقاط)", "ok");
    });
  };

  /* ============================================================
     مواعيد المدرسة والدروس
     ============================================================ */
  function lessonForm(x) {
    formModal({
      title: x ? "تعديل الموعد" : "موعد جديد",
      fields: [
        { id: "title", label: "النشاط (مدرسة / درس خارجي ...)", value: x?.title, required: true, max: 120 },
        { id: "subject", label: "المادة (اختياري)", value: x?.subject, max: 60, list: true },
        { id: "repeat", label: "التكرار", type: "select", value: x?.date ? "once" : "weekly", options: [["weekly", "كل أسبوع"], ["once", "مرة واحدة في تاريخ معيّن"]] },
        { id: "weekday", label: "اليوم", type: "select", value: x?.weekday ?? 0, options: DAYS.map((d, i) => [i, d]) },
        { id: "date", label: "التاريخ", type: "date", value: x?.date || todayKey() },
        [{ id: "start", label: "وقت البداية", type: "time", value: x?.start, required: true }, { id: "end", label: "وقت النهاية", type: "time", value: x?.end, required: true }],
        { id: "place", label: "المكان", value: x?.place, max: 80 },
        { id: "notes", label: "ملاحظات", type: "textarea", value: x?.notes, max: 400 }
      ],
      onMount: (el) => {
        const sync = () => { const once = $("#f-repeat", el).value === "once"; $("#w-weekday", el).hidden = once; $("#w-date", el).hidden = !once; };
        $("#f-repeat", el).addEventListener("change", sync); sync();
      },
      validate: (v) => (minOf(v.end) <= minOf(v.start) ? "وقت النهاية لازم يكون بعد البداية." : ""),
      onSave: (v) => saveDoc("lessonSchedules", x?.id, { title: v.title, subject: v.subject, weekday: v.repeat === "once" ? -1 : Number(v.weekday), date: v.repeat === "once" ? v.date : "", start: v.start, end: v.end, place: v.place, notes: v.notes })
    });
  }
  VIEWS.student.schedule = {
    needs: ["lessonSchedules"],
    render() {
      const all = D("lessonSchedules"), weekly = all.filter((x) => !x.date), once = all.filter((x) => x.date && x.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date));
      const item = (x) => `<div class="row"><span class="ev-dot ev-lesson"></span><div class="grow"><div class="title">${esc(x.title)}${x.subject ? ` — ${esc(x.subject)}` : ""}</div><div class="sub">${fmtTimeRange(x.start, x.end)}${x.place ? ` · ${esc(x.place)}` : ""}${x.notes ? ` · ${esc(x.notes)}` : ""}</div></div>
        <button class="btn ghost sm" data-act="ls-edit" data-id="${x.id}">${icon("edit")}</button><button class="btn danger-soft sm" data-act="ls-del" data-id="${x.id}">${icon("trash")}</button></div>`;
      return `${pageHead("مواعيد المدرسة والدروس", "مواعيدك الثابتة: المدرسة والدروس الخارجية", `<button class="btn primary" data-act="ls-new">${icon("plus")} موعد جديد</button>`)}
        ${all.length ? "" : emptyBox("calendar", "لسه ما سجلتش مواعيد", "سجّل مواعيد المدرسة والدروس عشان تظهر في تقويمك.")}
        ${DAYS.map((d, i) => { const l = weekly.filter((x) => x.weekday === i).sort((a, b) => (minOf(a.start) || 0) - (minOf(b.start) || 0)); return l.length ? `<div class="section-title"><span>${d}</span></div><div class="list">${l.map(item).join("")}</div>` : ""; }).join("")}
        ${once.length ? `<div class="section-title"><span>مواعيد لمرة واحدة</span></div><div class="list">${once.map((x) => item({ ...x, notes: `${dayLabel(x.date)}${x.notes ? " · " + x.notes : ""}` })).join("")}</div>` : ""}`;
    }
  };
  ACT["ls-new"] = () => lessonForm(null);
  ACT["ls-edit"] = (el) => lessonForm(D("lessonSchedules").find((x) => x.id === el.dataset.id));
  ACT["ls-del"] = (el) => confirmDelete("lessonSchedules", el.dataset.id, "هيتحذف الموعد.");

  /* ============================================================
     جدول المذاكرة
     ============================================================ */
  function timetableForm(x) {
    formModal({
      title: x ? "تعديل جلسة المذاكرة" : "جلسة مذاكرة جديدة",
      fields: [
        { id: "subject", label: "المادة", value: x?.subject, required: true, max: 60, list: true },
        { id: "topic", label: "الدرس أو المهمة", value: x?.topic, max: 120 },
        { id: "weekday", label: "اليوم", type: "select", value: x?.weekday ?? wdOf(new Date()), options: DAYS.map((d, i) => [i, d]) },
        [{ id: "start", label: "وقت البداية", type: "time", value: x?.start, required: true }, { id: "end", label: "وقت النهاية", type: "time", value: x?.end, required: true }]
      ],
      validate: (v) => (minOf(v.end) <= minOf(v.start) ? "وقت النهاية لازم يكون بعد البداية." : ""),
      onSave: (v) => saveDoc("timetables", x?.id, x ? { subject: v.subject, topic: v.topic, weekday: Number(v.weekday), start: v.start, end: v.end } : { subject: v.subject, topic: v.topic, weekday: Number(v.weekday), start: v.start, end: v.end, doneDates: [] })
    });
  }
  VIEWS.student.timetable = {
    needs: ["timetables"],
    render() {
      const all = D("timetables"), ws = weekStart(new Date()), tk = todayKey();
      const totalMin = all.reduce((s, x) => s + Math.max(0, (minOf(x.end) || 0) - (minOf(x.start) || 0)), 0);
      return `${pageHead("جدول المذاكرة", `${all.length} جلسة أسبوعية · ${fmtDur(totalMin * 60)} في الأسبوع`, `<button class="btn primary" data-act="tt-new">${icon("plus")} جلسة جديدة</button>
        <button class="btn soft" data-act="tt-gen">${icon("zap")} اقتراح جدول</button>`)}
        ${all.length ? "" : emptyBox("list", "جدول المذاكرة فاضي", "حدّد إيه اللي هتذاكره وإمتى.")}
        ${DAYS.map((d, i) => {
          const l = all.filter((x) => x.weekday === i).sort((a, b) => (minOf(a.start) || 0) - (minOf(b.start) || 0)); if (!l.length) return "";
          const dk = key(addDays(ws, i));
          return `<div class="section-title"><span>${d}${dk === tk ? ` <span class="badge info">اليوم</span>` : ""}</span><span class="muted small">${fmtDay2(dk)}</span></div><div class="list">${l.map((x) => {
            const done = (x.doneDates || []).includes(dk);
            return `<div class="row ${done ? "is-done" : ""}"><button class="check ${done ? "on" : ""}" data-act="tt-done" data-id="${x.id}" data-date="${dk}" aria-label="تمت الجلسة">${done ? icon("check") : ""}</button>
              <div class="grow"><div class="title">${esc(x.subject)}${x.topic ? ` — ${esc(x.topic)}` : ""}</div><div class="sub">${fmtTimeRange(x.start, x.end)} · ${fmtDur(Math.max(0, minOf(x.end) - minOf(x.start)) * 60)}</div></div>
              <button class="btn ghost sm" data-act="tt-edit" data-id="${x.id}">${icon("edit")}</button><button class="btn danger-soft sm" data-act="tt-del" data-id="${x.id}">${icon("trash")}</button></div>`;
          }).join("")}</div>`;
        }).join("")}`;
    }
  };
  ACT["tt-new"] = () => timetableForm(null);
  ACT["tt-edit"] = (el) => timetableForm(D("timetables").find((x) => x.id === el.dataset.id));
  ACT["tt-del"] = (el) => confirmDelete("timetables", el.dataset.id, "هتتحذف الجلسة من الجدول.");
  ACT["tt-done"] = (el) => {
    const x = D("timetables").find((y) => y.id === el.dataset.id); if (!x) return;
    const dk = el.dataset.date, has = (x.doneDates || []).includes(dk);
    const next = (has ? x.doneDates.filter((d) => d !== dk) : [...(x.doneDates || []), dk]).slice(-100);
    run(el, () => saveDoc("timetables", x.id, { doneDates: next }));
  };
  // اقتراح جدول (يعرض اقتراح فقط، والتنفيذ بموافقة الطالب)
  ACT["tt-gen"] = () => {
    const subs = subjectList();
    openModal(`<h2>اقتراح جدول مذاكرة</h2>
      <p class="muted small">اكتب المواد (مادة في كل سطر)، وأنا أقترح توزيع على أيام الأسبوع بعيد عن مواعيدك. هتشوف الاقتراح وتوافق أو تتجاهل.</p>
      <label class="field"><span>المواد</span><textarea id="g-subs" maxlength="400" placeholder="رياضيات&#10;علوم&#10;لغة عربية">${esc(subs.join("\n"))}</textarea></label>
      <div class="two-col"><label class="field"><span>الأيام في الأسبوع</span><input id="g-days" type="number" min="1" max="7" value="5"></label>
      <label class="field"><span>مدة كل جلسة (دقيقة)</span><input id="g-len" type="number" min="15" max="180" value="45"></label>
      <label class="field"><span>أبدأ من الساعة</span><input id="g-start" type="time" value="17:00"></label>
      <label class="field"><span>وأقفل قبل الساعة</span><input id="g-end" type="time" value="21:00"></label></div>
      <div id="g-out"></div>
      <div class="modal-actions"><button class="btn ghost" data-close>إغلاق</button><button class="btn primary" id="g-go">اعرض الاقتراح</button></div>`, {
      onMount: (el, close) => {
        let plan = [];
        $("#g-go", el).addEventListener("click", () => {
          const sj = $("#g-subs", el).value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 12);
          const days = Math.min(7, Math.max(1, Number($("#g-days", el).value) || 5)), len = Math.min(180, Math.max(15, Number($("#g-len", el).value) || 45));
          const st = minOf($("#g-start", el).value) ?? 1020, en = minOf($("#g-end", el).value) ?? 1260;
          if (!sj.length) { toast("اكتب مادة واحدة على الأقل", "bad"); return; }
          plan = []; const used = [];
          for (let w = 0; w < 7 && used.length < days; w++) used.push(w);
          let si = 0;
          used.forEach((w) => {
            const busy = D("lessonSchedules").filter((x) => !x.date && x.weekday === w).map((x) => [minOf(x.start), minOf(x.end)]).concat(D("timetables").filter((x) => x.weekday === w).map((x) => [minOf(x.start), minOf(x.end)]));
            let t = st;
            while (t + len <= en) {
              const hit = busy.find(([a, b]) => t < b && t + len > a);
              if (hit) { t = hit[1]; continue; }
              plan.push({ subject: sj[si % sj.length], weekday: w, start: `${pad(Math.floor(t / 60))}:${pad(t % 60)}`, end: `${pad(Math.floor((t + len) / 60))}:${pad((t + len) % 60)}` });
              si++; t += len + 15; if (plan.filter((p) => p.weekday === w).length >= 2) break;
            }
          });
          $("#g-out", el).innerHTML = plan.length ? `<div class="section-title"><span>الاقتراح (${plan.length} جلسة)</span></div><div class="list">${plan.map((p) => `<div class="row"><span class="ev-dot ev-study"></span><div class="grow"><div class="title">${esc(p.subject)}</div><div class="sub">${DAYS[p.weekday]} · ${fmtTimeRange(p.start, p.end)}</div></div></div>`).join("")}</div>
            <div class="actions" style="margin-top:10px"><button class="btn success" id="g-ok">Accept — أضفهم للجدول</button><button class="btn ghost" id="g-no">Ignore — تجاهل</button></div>`
            : `<p class="muted">مفيش وقت فاضي كفاية في الفترة دي. جرّب توسّع الوقت.</p>`;
          const ok = $("#g-ok", el);
          if (ok) { ok.addEventListener("click", () => run(ok, async () => { const b = writeBatch(db); plan.forEach((p) => b.set(doc(collection(db, "timetables")), { uid: myUid(), subject: p.subject, topic: "", weekday: p.weekday, start: p.start, end: p.end, doneDates: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() })); await b.commit(); close(); }, "تمت إضافة الجلسات للجدول")); }
          const no = $("#g-no", el); if (no) no.addEventListener("click", () => { $("#g-out", el).innerHTML = ""; plan = []; });
        });
      }
    });
  };

  /* ============================================================
     الامتحانات
     ============================================================ */
  function examForm(x) {
    formModal({
      title: x ? "تعديل الامتحان" : "امتحان جديد",
      fields: [
        { id: "name", label: "اسم الامتحان", value: x?.name, required: true, max: 120 },
        { id: "subject", label: "المادة", value: x?.subject, max: 60, list: true },
        [{ id: "date", label: "التاريخ", type: "date", value: x?.date, required: true }, { id: "time", label: "الوقت", type: "time", value: x?.time }],
        { id: "notes", label: "ملاحظات", type: "textarea", value: x?.notes, max: 400 }
      ],
      onSave: (v) => saveDoc("exams", x?.id, { name: v.name, subject: v.subject, date: v.date, time: v.time, notes: v.notes })
    });
  }
  const examAt = (x) => { const d = parseKey(x.date); const m = minOf(x.time); d.setHours(m == null ? 8 : Math.floor(m / 60), m == null ? 0 : m % 60, 0, 0); return d; };
  function countdown(x) {
    const diff = examAt(x) - Date.now();
    if (diff <= 0) return "";
    const days = Math.floor(diff / 86400000), hrs = Math.floor((diff % 86400000) / 3600000);
    if (days >= 1) return `باقي ${days} يوم${hrs ? ` و${hrs} ساعة` : ""}`;
    if (hrs >= 1) return `باقي ${hrs} ساعة`;
    return `باقي ${Math.max(1, Math.floor(diff / 60000))} دقيقة`;
  }
  const upcomingExams = () => D("exams").filter((x) => examAt(x) > Date.now()).sort((a, b) => examAt(a) - examAt(b));
  VIEWS.student.exams = {
    needs: ["exams"],
    render() {
      const up = upcomingExams(), past = D("exams").filter((x) => examAt(x) <= Date.now()).sort((a, b) => examAt(b) - examAt(a));
      const row = (x, isPast) => `<div class="row ${isPast ? "is-done" : ""}"><span class="ev-dot ev-exam"></span><div class="grow"><div class="title">${esc(x.name)}${x.subject ? ` — ${esc(x.subject)}` : ""}</div>
        <div class="sub">${dayLabel(x.date)}${x.time ? ` · ${fmtClock(x.time)}` : ""}${x.notes ? ` · ${esc(x.notes)}` : ""}</div></div>
        ${isPast ? "" : `<span class="badge warn">${countdown(x)}</span>`}
        <button class="btn ghost sm" data-act="ex-edit" data-id="${x.id}">${icon("edit")}</button><button class="btn danger-soft sm" data-act="ex-del" data-id="${x.id}">${icon("trash")}</button></div>`;
      return `${pageHead("الامتحانات", "أضف امتحاناتك وتابع العد التنازلي", `<button class="btn primary" data-act="ex-new">${icon("plus")} امتحان جديد</button>`)}
        <div class="section-title"><span>القادمة</span></div>
        ${up.length ? `<div class="list">${up.map((x) => row(x, false)).join("")}</div>` : emptyBox("file", "مفيش امتحانات قادمة")}
        ${past.length ? `<div class="section-title"><span>السابقة</span></div><div class="list">${past.map((x) => row(x, true)).join("")}</div>` : ""}`;
    }
  };
  ACT["ex-new"] = () => examForm(null);
  ACT["ex-edit"] = (el) => examForm(D("exams").find((x) => x.id === el.dataset.id));
  ACT["ex-del"] = (el) => confirmDelete("exams", el.dataset.id, "هيتحذف الامتحان.");

  /* ============================================================
     التقويم
     ============================================================ */
  const C = { mode: "month", cursor: new Date(), sel: todayKey() };
  function eventForm(x) {
    formModal({
      title: x ? "تعديل الحدث" : "حدث جديد",
      fields: [
        { id: "title", label: "اسم الحدث", value: x?.title, required: true, max: 120 },
        { id: "date", label: "التاريخ", type: "date", value: x?.date || C.sel, required: true },
        [{ id: "start", label: "من", type: "time", value: x?.start }, { id: "end", label: "إلى", type: "time", value: x?.end }],
        { id: "notes", label: "ملاحظات", type: "textarea", value: x?.notes, max: 400 }
      ],
      validate: (v) => (v.start && v.end && minOf(v.end) <= minOf(v.start) ? "وقت النهاية لازم يكون بعد البداية." : ""),
      onSave: (v) => saveDoc("calendarEvents", x?.id, { title: v.title, date: v.date, start: v.start, end: v.end, notes: v.notes })
    });
  }
  VIEWS.student.calendar = {
    needs: ["lessonSchedules", "timetables", "studyTasks", "exams", "calendarEvents"],
    render() {
      const cur = C.cursor, y = cur.getFullYear(), m = cur.getMonth();
      let title, body;
      if (C.mode === "month") {
        title = `${MONTHS[m]} ${y}`;
        const first = new Date(y, m, 1), start = addDays(first, -wdOf(first)), tk = todayKey();
        const cells = [];
        for (let i = 0; i < 42; i++) {
          const d = addDays(start, i), k = key(d); if (i >= 35 && d.getMonth() !== m) break;
          const ev = eventsOn(k), types = [...new Set(ev.map((e) => e.type))];
          cells.push(`<button class="cal-cell ${d.getMonth() !== m ? "other" : ""} ${k === tk ? "today" : ""} ${k === C.sel ? "sel" : ""}" data-act="cal-day" data-key="${k}"><span class="n">${d.getDate()}</span><span class="dots">${types.slice(0, 4).map((t) => `<i class="ev-dot ev-${t}"></i>`).join("")}</span></button>`);
        }
        body = `<div class="cal-grid">${DAYS.map((d) => `<div class="cal-dow">${d.slice(0, 3)}</div>`).join("")}${cells.join("")}</div>
          <div class="section-title"><span>${dayLabel(C.sel)}</span><button class="btn soft sm" data-act="ev-new">${icon("plus")} حدث</button></div>${agendaHtml(C.sel, { actions: true })}`;
      } else if (C.mode === "week") {
        const ws = weekStart(cur); title = `${fmtDay2(key(ws))} – ${fmtDay2(key(addDays(ws, 6)))}`;
        body = Array.from({ length: 7 }, (_, i) => { const k = key(addDays(ws, i)); return `<div class="card-flat" style="margin-bottom:10px"><div class="section-title" style="margin:0 0 6px"><span>${dayLabel(k)}${k === todayKey() ? ` <span class="badge info">اليوم</span>` : ""}</span></div>${agendaHtml(k, { actions: true })}</div>`; }).join("");
      } else {
        title = dayLabel(C.sel);
        body = `<div class="section-title"><span>جدول اليوم</span><button class="btn soft sm" data-act="ev-new">${icon("plus")} حدث</button></div>${agendaHtml(C.sel, { actions: true })}`;
      }
      const legend = Object.entries(TYPES).map(([t, [l]]) => `<span class="lg"><i class="ev-dot ev-${t}"></i>${l}</span>`).join("");
      return `${pageHead("تقويمي", "كل مواعيدك في مكان واحد")}
        <div class="chips">${[["month", "شهري"], ["week", "أسبوعي"], ["day", "يومي"]].map(([k, l]) => `<button class="chip ${C.mode === k ? "active" : ""}" data-act="cal-mode" data-mode="${k}">${l}</button>`).join("")}</div>
        <div class="cal-nav"><button class="icon-btn" data-act="cal-nav" data-n="-1" aria-label="السابق">›</button><b class="grow center-text">${title}</b><button class="btn soft sm" data-act="cal-today">اليوم</button><button class="icon-btn" data-act="cal-nav" data-n="1" aria-label="التالي">‹</button></div>
        <div class="cal-legend">${legend}</div>${body}`;
    }
  };
  ACT["cal-mode"] = (el) => { C.mode = el.dataset.mode; mountView(true); };
  ACT["cal-day"] = (el) => { C.sel = el.dataset.key; C.cursor = parseKey(C.sel); mountView(true); };
  ACT["cal-today"] = () => { C.cursor = new Date(); C.sel = todayKey(); mountView(true); };
  ACT["cal-nav"] = (el) => {
    const n = Number(el.dataset.n);
    if (C.mode === "month") { C.cursor = new Date(C.cursor.getFullYear(), C.cursor.getMonth() + n, 1); C.sel = key(C.cursor); }
    else if (C.mode === "week") { C.cursor = addDays(C.cursor, 7 * n); C.sel = key(C.cursor); }
    else { C.sel = key(addDays(parseKey(C.sel), n)); C.cursor = parseKey(C.sel); }
    mountView(true);
  };
  ACT["ev-new"] = () => eventForm(null);
  ACT["ev-edit"] = (el) => eventForm(D("calendarEvents").find((x) => x.id === el.dataset.id));
  ACT["ev-del"] = (el) => confirmDelete("calendarEvents", el.dataset.id, "هيتحذف الحدث.");

  /* ============================================================
     وضع التركيز
     ============================================================ */
  const fkey = () => `sb_focus_${myUid()}`;
  let F = null, Fuid = null, ticker = null;
  const loadF = () => { if (F && Fuid === myUid()) return F; Fuid = myUid(); F = null; try { F = JSON.parse(localStorage.getItem(fkey())); } catch (e) { F = null; } if (!F) F = { status: "idle" }; return F; };
  const saveF = () => { try { localStorage.setItem(fkey(), JSON.stringify(F)); } catch (e) { /* ignore */ } };
  const phaseMs = () => (F.phaseElapsed || 0) + (F.status === "running" ? Date.now() - F.segStart : 0);
  const workMs = () => (F.workTotal || 0) + (F.phase === "work" ? phaseMs() : 0);
  const clock = (msv) => { const s = Math.max(0, Math.floor(msv / 1000)); const h = Math.floor(s / 3600); return `${h ? pad(h) + ":" : ""}${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
  function beep() {
    try { const Ctx = window.AudioContext || window.webkitAudioContext, c = new Ctx(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.value = 0.15; o.start(); setTimeout(() => { o.stop(); c.close(); }, 400); } catch (e) { /* ignore */ }
    try { navigator.vibrate && navigator.vibrate(250); } catch (e) { /* ignore */ }
  }
  function ensureTicker() { if (F.status === "running" && !ticker) ticker = setInterval(tick, 1000); if (F.status !== "running" && ticker) { clearInterval(ticker); ticker = null; } }
  function tick() {
    if (!S.user || !F || F.status !== "running") { if (!S.user && ticker) { clearInterval(ticker); ticker = null; F = null; } updatePill(); return; }
    if (F.mode === "pomodoro") {
      const limit = (F.phase === "work" ? F.workMin : F.breakMin) * 60000;
      if (phaseMs() >= limit) {
        if (F.phase === "work") { F.workTotal = (F.workTotal || 0) + limit; F.cycles = (F.cycles || 0) + 1; F.phase = "break"; } else { F.phase = "work"; }
        F.phaseElapsed = 0; F.segStart = Date.now(); saveF(); beep(); toast(F.phase === "break" ? "وقت الراحة ☕" : "يلا نرجع نركز 💪", "ok");
        if (S.view === "focus") mountView(true);
      }
    }
    updatePill();
    const d = $("#focus-display"); if (d) d.textContent = displayTime();
    const w = $("#focus-worked"); if (w) w.textContent = fmtDur(workMs() / 1000);
  }
  const displayTime = () => (F.mode === "pomodoro" ? clock((F.phase === "work" ? F.workMin : F.breakMin) * 60000 - phaseMs()) : clock(workMs()));
  function updatePill() {
    let p = $("#focus-pill");
    if (!p) return;
    const show = F && F.status !== "idle" && S.appStarted;
    p.hidden = !show; if (show) p.textContent = `⏱ ${displayTime()}${F.status === "paused" ? " ⏸" : ""}`;
  }
  function resetF() { F = { status: "idle" }; saveF(); ensureTicker(); updatePill(); }
  VIEWS.student.focus = {
    needs: ["studyTasks", "pointsHistory", "pointsDaily", "studySessions"],
    render() {
      loadF(); ensureTicker(); const p = prefs();
      const open = D("studyTasks").filter((t) => !t.done);
      if (F.status === "idle") {
        return `${pageHead("وضع التركيز", "مؤقّت للمذاكرة بدون تشتيت. الجلسة 25 دقيقة أو أكتر بتكسّبك نقاط.")}
          <div class="card" style="max-width:560px">
            <div class="chips"><button class="chip active" data-act="fc-mode" data-mode="pomodoro" id="fc-m1">Pomodoro</button><button class="chip" data-act="fc-mode" data-mode="free" id="fc-m2">مؤقّت حر</button></div>
            <div class="two-col" id="fc-pomo"><label class="field"><span>تركيز (دقيقة)</span><input id="fc-w" type="number" min="5" max="120" value="${p.pomodoroWork}"></label>
            <label class="field"><span>راحة (دقيقة)</span><input id="fc-b" type="number" min="1" max="60" value="${p.pomodoroBreak}"></label></div>
            <label class="field"><span>المادة (اختياري)</span><input id="fc-sub" list="dl-subjects" maxlength="60"></label>
            <label class="field"><span>ربط بمهمة (اختياري)</span><select id="fc-task"><option value="">— بدون —</option>${open.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join("")}</select></label>
            <datalist id="dl-subjects">${subjectList().map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
            <button class="btn primary block" data-act="fc-start">${icon("zap")} ابدأ</button>
          </div>`;
      }
      const run_ = F.status === "running";
      return `${pageHead("وضع التركيز", F.subject ? `مادة: ${F.subject}` : "")}
        <div class="card focus-card">
          <div class="badge ${F.mode === "pomodoro" ? (F.phase === "work" ? "info" : "ok") : "muted"}">${F.mode === "pomodoro" ? (F.phase === "work" ? "تركيز" : "راحة") : "مؤقّت حر"}</div>
          <div class="focus-time" id="focus-display">${displayTime()}</div>
          <p class="muted">وقت المذاكرة الفعلي: <b id="focus-worked">${fmtDur(workMs() / 1000)}</b>${F.mode === "pomodoro" ? ` · دورات: ${F.cycles || 0}` : ""}</p>
          <div class="actions" style="justify-content:center">
            <button class="btn ${run_ ? "ghost" : "primary"}" data-act="fc-toggle">${run_ ? "Pause — إيقاف مؤقت" : "Resume — استكمال"}</button>
            <button class="btn success" data-act="fc-finish">Finish — إنهاء وحفظ</button>
            <button class="btn danger-soft" data-act="fc-cancel">إلغاء</button>
          </div>
        </div>`;
    }
  };
  ACT["fc-mode"] = (el) => { $$("[data-act=fc-mode]").forEach((b) => b.classList.toggle("active", b === el)); $("#fc-pomo").hidden = el.dataset.mode === "free"; };
  ACT["fc-start"] = () => {
    const free = $("#fc-m2").classList.contains("active");
    const num = (id, d) => Math.min(120, Math.max(1, Math.round(Number($(id).value)) || d));
    F = { status: "running", mode: free ? "free" : "pomodoro", workMin: num("#fc-w", 25), breakMin: num("#fc-b", 5), phase: "work", phaseElapsed: 0, workTotal: 0, cycles: 0, segStart: Date.now(), startedAt: Date.now(), subject: $("#fc-sub").value.trim(), taskId: $("#fc-task").value };
    saveF(); ensureTicker(); mountView(true);
  };
  ACT["fc-toggle"] = () => {
    if (F.status === "running") { F.phaseElapsed = phaseMs(); F.status = "paused"; } else { F.status = "running"; F.segStart = Date.now(); }
    saveF(); ensureTicker(); mountView(true); updatePill();
  };
  ACT["fc-cancel"] = async () => { if (await confirmBox({ title: "إلغاء الجلسة؟", text: "الجلسة هتتمسح ومش هتتسجل.", ok: "إلغاء الجلسة", danger: true })) { resetF(); mountView(true); } };
  ACT["fc-finish"] = (el) => {
    const sec = Math.round(workMs() / 1000);
    if (F.status === "running") { F.phaseElapsed = phaseMs(); F.status = "paused"; saveF(); ensureTicker(); }
    if (sec < 60) { toast("الجلسة أقل من دقيقة ومش هتتسجل", "bad"); resetF(); mountView(true); return; }
    run(el, async () => {
      const b = writeBatch(db), ref = doc(collection(db, "studySessions"));
      b.set(ref, { uid: myUid(), subject: F.subject || "", taskId: F.taskId || "", mode: F.mode, durationSec: Math.min(sec, 43200), date: key(new Date(F.startedAt)), startedAt: F.startedAt, createdAt: serverTimestamp() });
      let got = 0;
      if (sec >= 1500 && canAward("session", ref.id)) got = addAward(b, "session", ref.id);
      await b.commit();
      resetF(); mountView(true);
      toast(`تم حفظ الجلسة (${fmtDur(sec)})${got ? ` · +${got} نقطة 🎉` : sec >= 1500 ? " · وصلت للحد اليومي للنقاط" : ""}`, "ok");
    });
  };

  /* ============================================================
     الإحصائيات
     ============================================================ */
  VIEWS.student.stats = {
    needs: ["studySessions", "studyTasks", "pointsHistory", "pointsDaily"],
    render() {
      const s = stats(), p = prefs(), a = s.a;
      const last7 = Array.from({ length: 7 }, (_, i) => { const d = addDays(new Date(), i - 6); const k = key(d); return { k, label: DAYS[wdOf(d)].slice(0, 3), sec: a.secByDay[k] || 0, tasks: a.tasksByDay[k] || 0 }; });
      const max = Math.max(1, ...last7.map((x) => x.sec));
      const bySub = {}; D("studySessions").forEach((x) => { const k = x.subject || "بدون مادة"; bySub[k] = (bySub[k] || 0) + (x.durationSec || 0); });
      const subs = Object.entries(bySub).sort((x, y) => y[1] - x[1]).slice(0, 6), smax = Math.max(1, ...subs.map((x) => x[1]));
      const active14 = Array.from({ length: 14 }, (_, i) => a.active.has(key(addDays(new Date(), -i)))).filter(Boolean).length;
      const dayPct = Math.min(100, Math.round((s.todaySec / 60 / p.dailyGoalMin) * 100)), weekPct = Math.min(100, Math.round((s.weekSec / 60 / p.weeklyGoalMin) * 100));
      const prog = (label, pct, note) => `<div class="prog"><div class="prog-top"><span>${label}</span><b>${pct}%</b></div><div class="bar"><i style="width:${pct}%"></i></div><div class="muted small">${note}</div></div>`;
      const tile = (ic, n, l) => `<div class="card stat"><span class="ic-wrap">${icon(ic)}</span><div><div class="num">${n}</div><div class="lbl">${l}</div></div></div>`;
      return `${pageHead("الإحصائيات", "نظرة على مذاكرتك وتقدمك")}
        <div class="grid stats">${tile("clock", fmtDur(s.todaySec), "مذاكرة اليوم")}${tile("calendar", fmtDur(s.weekSec), "مذاكرة الأسبوع")}${tile("check-circle", s.tasksDone, "مهام مكتملة")}${tile("zap", s.streak, "أيام متتالية")}</div>
        <div class="grid cols-2">
          <div class="card"><h3>ساعات المذاكرة (آخر 7 أيام)</h3><div class="bars">${last7.map((x) => `<div class="bcol"><span class="bval">${x.sec ? fmtDur(x.sec) : ""}</span><div class="bbar"><i style="height:${Math.round((x.sec / max) * 100)}%"></i></div><span class="blab">${x.label}</span></div>`).join("")}</div></div>
          <div class="card"><h3>تحقيق الأهداف</h3>${prog("هدف اليوم", dayPct, `${fmtDur(s.todaySec)} من ${p.dailyGoalMin} دقيقة`)}${prog("هدف الأسبوع", weekPct, `${fmtDur(s.weekSec)} من ${p.weeklyGoalMin} دقيقة`)}${prog("انتظامك (آخر 14 يوم)", Math.round((active14 / 14) * 100), `${active14} يوم نشاط من 14`)}</div>
          <div class="card"><h3>أكتر المواد مذاكرة</h3>${subs.length ? subs.map(([n, sec]) => `<div class="prog"><div class="prog-top"><span>${esc(n)}</span><b>${fmtDur(sec)}</b></div><div class="bar"><i style="width:${Math.round((sec / smax) * 100)}%"></i></div></div>`).join("") : `<p class="muted">سجّل جلسات تركيز وهتظهر هنا.</p>`}</div>
          <div class="card"><h3>المهام المكتملة (آخر 7 أيام)</h3><div class="bars">${last7.map((x) => { const mx = Math.max(1, ...last7.map((y) => y.tasks)); return `<div class="bcol"><span class="bval">${x.tasks || ""}</span><div class="bbar"><i style="height:${Math.round((x.tasks / mx) * 100)}%"></i></div><span class="blab">${x.label}</span></div>`; }).join("")}</div>
            <p class="muted small" style="margin-top:10px">نتائج الكويزات وتقدم المواد هتظهر هنا في المرحلة الجاية مع المناهج.</p></div>
        </div>`;
    }
  };

  /* ============================================================
     الإنجازات والنقاط
     ============================================================ */
  VIEWS.student.achievements = {
    needs: ["studySessions", "studyTasks", "pointsHistory", "pointsDaily"],
    render() {
      const s = stats(), hist = [...D("pointsHistory")].sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, 10);
      const unlocked = ACHIEVEMENTS.filter((x) => x.val(s) >= x.target).length;
      return `${pageHead("الإنجازات", `${unlocked} من ${ACHIEVEMENTS.length} إنجاز`)}
        <div class="grid stats">
          <div class="card stat"><span class="ic-wrap warn">${icon("star")}</span><div><div class="num">${S.me.points || 0}</div><div class="lbl">إجمالي النقاط</div></div></div>
          <div class="card stat"><span class="ic-wrap">${icon("zap")}</span><div><div class="num">${pointsToday()} / ${cfg("dailyCap")}</div><div class="lbl">نقاط اليوم (الحد اليومي)</div></div></div>
        </div>
        <div class="grid cards">${ACHIEVEMENTS.map((x) => { const v = Math.min(x.val(s), x.target), ok = v >= x.target, f = x.fmt || ((n) => n);
          return `<div class="card ach ${ok ? "on" : ""}"><span class="ic-wrap ${ok ? "ok" : ""}">${icon(x.ic)}</span><div class="grow"><b>${x.t}</b><div class="muted small">${x.d}</div>
            <div class="bar"><i style="width:${Math.round((v / x.target) * 100)}%"></i></div><div class="muted small">${ok ? "تم الإنجاز ✓" : `${f(v)} / ${f(x.target)}`}</div></div></div>`; }).join("")}</div>
        <div class="section-title"><span>آخر النقاط</span></div>
        ${hist.length ? `<div class="list">${hist.map((h) => `<div class="row"><span class="act-ic ok">${icon("star")}</span><div class="grow"><div class="title">${esc(h.reason)}</div><div class="sub">${api.fmtDate(h.createdAt)}</div></div><span class="pts-num">+${h.amount}</span></div>`).join("")}</div>` : `<p class="muted">لسه ما كسبتش نقاط. أكمل مهمة أو سجّل جلسة تركيز.</p>`}
        <p class="muted small" style="margin-top:12px">النقاط بتتحسب تلقائياً وبتتحمي بقواعد قاعدة البيانات: مفيش مكافأة بتتكرر لنفس المهمة أو الجلسة، وفي حد يومي للنقاط.</p>`;
    }
  };

  /* ============================================================
     لوحة الطالب الرئيسية
     ============================================================ */
  VIEWS.student.home = {
    needs: ["studyTasks", "lessonSchedules", "timetables", "exams", "calendarEvents", "studySessions", "pointsHistory", "pointsDaily", "notes", "leaderboard"],
    render() {
      const s = stats(), p = prefs(), tk = todayKey();
      const todayTasks = D("studyTasks").filter((t) => t.dueDate === tk), doneToday = todayTasks.filter((t) => t.done).length;
      const next = upcomingExams()[0];
      const rank = [...D("leaderboard")].sort((a, b) => (b.points || 0) - (a.points || 0)).findIndex((x) => x.id === myUid()) + 1;
      const dayPct = Math.min(100, Math.round((s.todaySec / 60 / p.dailyGoalMin) * 100));
      const ach = ACHIEVEMENTS.filter((x) => x.val(s) >= x.target).slice(-3).reverse();
      const note = [...D("notes")].sort((a, b) => ms(b.createdAt) - ms(a.createdAt))[0];
      const tile = (ic, n, l, cls = "") => `<div class="card stat"><span class="ic-wrap ${cls}">${icon(ic)}</span><div><div class="num">${n}</div><div class="lbl">${l}</div></div></div>`;
      return `<div class="card hero-card">${avatar(S.me.photo, S.me.fullName, 64)}
          <div><h2>أهلاً يا ${esc(firstName(S.me.fullName))} 👋</h2><p>${api.gradeLabel(S.me.gradeKey)} · هدف النهارده ${p.dailyGoalMin} دقيقة (${dayPct}%)</p></div>
          <div class="big-pts"><b>${S.me.points || 0}</b>نقطة</div></div>
        <div class="grid stats">
          ${tile("check-circle", `${doneToday}/${todayTasks.length}`, "مهام اليوم", "ok")}
          ${tile("clock", fmtDur(s.todaySec), "مذاكرة اليوم")}
          ${tile("calendar", fmtDur(s.weekSec), "مذاكرة الأسبوع")}
          ${tile("zap", s.streak, "أيام متتالية", "warn")}
          ${tile("award", rank ? `#${rank}` : "—", "ترتيبك")}
        </div>
        ${next ? `<div class="card exam-card"><span class="ev-dot ev-exam"></span><div class="grow"><b>أقرب امتحان: ${esc(next.name)}${next.subject ? ` — ${esc(next.subject)}` : ""}</b><div class="muted small">${dayLabel(next.date)}${next.time ? ` · ${fmtClock(next.time)}` : ""}</div></div><span class="badge warn">${countdown(next)}</span></div>` : ""}
        <div class="actions" style="margin:14px 0"><a class="btn primary" href="#/planner">${icon("plus")} مهمة جديدة</a><a class="btn soft" href="#/focus">${icon("clock")} ابدأ تركيز</a></div>
        <div class="section-title"><span>جدول اليوم</span><a class="small" href="#/calendar">التقويم</a></div>${agendaHtml(tk)}
        ${ach.length ? `<div class="section-title"><span>آخر الإنجازات</span><a class="small" href="#/achievements">الكل</a></div><div class="list">${ach.map((x) => `<div class="row"><span class="act-ic ok">${icon(x.ic)}</span><div class="grow"><div class="title">${x.t}</div><div class="sub">${x.d}</div></div></div>`).join("")}</div>` : ""}
        ${note ? `<div class="section-title"><span>آخر ملاحظة من الأدمن</span><a class="small" href="#/notes">عرض الكل</a></div>${noteCard(note)}` : ""}`;
    }
  };

  /* ---------- تذكيرات للجرس (امتحانات ومهام متأخرة) ---------- */
  S.extraBell = () => {
    const out = [], now = Date.now();
    upcomingExams().filter((x) => examAt(x) - now < 3 * 86400000).forEach((x) => out.push({ ic: "file", text: `امتحان ${x.name}: ${countdown(x)}`, t: now, go: "exams", unread: false }));
    const late = D("studyTasks").filter((t) => !t.done && t.dueDate < todayKey()).length;
    if (late) out.push({ ic: "list", text: `عندك ${late} مهمة متأخرة`, t: now - 1, go: "planner", unread: false });
    const free = D("studySessions").some((x) => x.date === todayKey());
    if (!free && new Date().getHours() >= 16) out.push({ ic: "clock", text: "لسه ما ذاكرتش النهارده. ابدأ جلسة تركيز", t: now - 2, go: "focus", unread: false });
    return out;
  };

  // تفعيل المؤقّت لو فيه جلسة شغّالة من قبل
  setTimeout(() => { try { if (S.user) { loadF(); ensureTicker(); updatePill(); } } catch (e) { /* ignore */ } }, 1500);
}
