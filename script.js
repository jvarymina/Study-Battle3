/* ============================================================
   Study Battle — منطق الموقع
   الواجهة + الاتصال بـ Firebase (Auth + Firestore)
   ============================================================ */
import { firebaseConfig } from "./firebase-config.js";
import { registerFeatures } from "./features.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, deleteUser
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, collection, getDoc, updateDoc, query, where, orderBy, limit,
  onSnapshot, writeBatch, runTransaction, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* ---------- أدوات صغيرة ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (n, cls = "") => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const ms = (t) => (t && typeof t.toMillis === "function" ? t.toMillis() : typeof t === "number" ? t : 0);

const EMAIL_DOMAIN = "studybattle.app";
const toEmail = (u) => `${String(u).trim().toLowerCase()}@${EMAIL_DOMAIN}`;
const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

/* من الصف الأول الابتدائي (g1) إلى الصف الثالث الثانوي (g12) */
const GRADE_NAMES = [
  "الأول الابتدائي", "الثاني الابتدائي", "الثالث الابتدائي",
  "الرابع الابتدائي", "الخامس الابتدائي", "السادس الابتدائي",
  "الأول الإعدادي", "الثاني الإعدادي", "الثالث الإعدادي",
  "الأول الثانوي", "الثاني الثانوي", "الثالث الثانوي"
];
const GRADE_KEYS = GRADE_NAMES.map((_, i) => `g${i + 1}`);
const gradeLabel = (k) => {
  const n = parseInt(String(k).slice(1), 10);
  return GRADE_NAMES[n - 1] ? `الصف ${GRADE_NAMES[n - 1]}` : "—";
};

let dtf, dayf;
try {
  dtf = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  dayf = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "short", day: "numeric", month: "short" });
} catch (e) {
  dtf = new Intl.DateTimeFormat("ar", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  dayf = new Intl.DateTimeFormat("ar", { weekday: "short", day: "numeric", month: "short" });
}
const fmtDate = (t) => { const m = typeof t === "number" ? t : ms(t); return m ? dtf.format(new Date(m)) : ""; };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtDay = (s) => { if (!s) return ""; const [y, m, d] = s.split("-").map(Number); return dayf.format(new Date(y, m - 1, d)); };

class AppError extends Error { constructor(msg) { super(msg); this.userMessage = msg; } }

/* ---------- Firebase ---------- */
const isConfigured = !!(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId &&
  !/PASTE|YOUR_/i.test(firebaseConfig.apiKey) && !/PASTE|YOUR_/i.test(firebaseConfig.projectId));
let auth, db;
if (isConfigured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

/* ---------- الحالة العامة ---------- */
const S = {
  user: null, me: null, isAdmin: false, mode: "student", view: "home",
  appStarted: false, signingUp: false, welcomeShown: false,
  data: {}, loaded: {}, errors: {}, settings: {}, bonusRules: [], unsubsData: [], unsubMe: null,
  mounted: null, bellOpen: false, bellSeenAtOpen: 0,
  q: { stuSearch: "", stuGrade: "", reqTab: "pending", actSearch: "" }
};

/* ============================================================
   واجهة: Toasts / Modals
   ============================================================ */
function toast(msg, type = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  const root = $("#toast-root");
  if (!root) return;
  root.appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, type === "bad" ? 5200 : 3200);
}

function openModal(html, opts = {}) {
  const el = document.createElement("div");
  el.className = "modal-backdrop";
  el.innerHTML = `<div class="modal ${opts.cls || ""}" role="dialog" aria-modal="true">${html}</div>`;
  $("#modal-root").appendChild(el);
  let closed = false;
  const close = (v) => {
    if (closed) return; closed = true;
    el.classList.add("closing"); setTimeout(() => el.remove(), 160);
    opts.onClose && opts.onClose(v);
  };
  el._persistent = !!opts.persistent;
  el._close = close;
  el.addEventListener("mousedown", (e) => { if (e.target === el && !opts.persistent) close(); });
  el.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
  if (opts.onMount) opts.onMount(el, close);
  const first = $("input:not([type=hidden]):not([type=file]), textarea, select", el);
  if (first && !opts.noFocus) setTimeout(() => first.focus({ preventScroll: true }), 50);
  return { el, close };
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const mods = $$(".modal-backdrop");
  const top = mods[mods.length - 1];
  if (top && !top._persistent) top._close && top._close();
  closePopovers();
});

function confirmBox({ title, text, ok = "تأكيد", danger = false }) {
  return new Promise((resolve) => {
    let result = false;
    openModal(`
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(text)}</p>
      <div class="modal-actions">
        <button class="btn ghost" data-close>إلغاء</button>
        <button class="btn ${danger ? "danger" : "primary"}" id="cf-ok">${esc(ok)}</button>
      </div>`, {
      onMount: (el, close) => { $("#cf-ok", el).addEventListener("click", () => { result = true; close(); }); },
      onClose: () => resolve(result)
    });
  });
}

async function run(btn, fn, okMsg) {
  if (btn) { btn.disabled = true; btn.classList.add("busy"); }
  try {
    const r = await fn();
    if (okMsg) toast(okMsg, "ok");
    return r;
  } catch (e) {
    console.error(e);
    toast(friendly(e), "bad");
  } finally {
    if (btn) { btn.disabled = false; btn.classList.remove("busy"); }
  }
}

function friendly(e) {
  if (e && e.userMessage) return e.userMessage;
  const c = (e && e.code) || "";
  const map = {
    "auth/email-already-in-use": "اسم المستخدم ده مستخدم قبل كده، جرّب اسم تاني.",
    "auth/invalid-credential": "اسم المستخدم أو كلمة المرور غلط.",
    "auth/wrong-password": "اسم المستخدم أو كلمة المرور غلط.",
    "auth/user-not-found": "اسم المستخدم أو كلمة المرور غلط.",
    "auth/invalid-email": "اسم المستخدم غير صالح.",
    "auth/weak-password": "كلمة المرور ضعيفة، اكتب 6 أحرف على الأقل.",
    "auth/too-many-requests": "محاولات كتير. استنى شوية وجرّب تاني.",
    "auth/network-request-failed": "مفيش اتصال بالإنترنت. اتأكد من الشبكة وجرّب تاني.",
    "auth/operation-not-allowed": "تسجيل الدخول بالإيميل/الباسورد مش مفعّل في Firebase.",
    "permission-denied": "الصلاحيات مرفوضة في Firestore. راجع قواعد الأمان.",
    "unavailable": "الاتصال بالخادم ضعيف. جرّب تاني.",
    "failed-precondition": "العملية ما اتنفذتش. حدّث الصفحة وجرّب تاني."
  };
  return map[c] || "حصلت مشكلة غير متوقعة. جرّب تاني.";
}

/* ============================================================
   الصور الشخصية
   ============================================================ */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new AppError("الملف ده مش صورة صالحة.")); };
    img.src = url;
  });
}

async function compressAvatar(file) {
  if (!file || !/^image\//.test(file.type)) throw new AppError("اختار صورة من فضلك.");
  const img = await loadImage(file);
  let outDim = 160, q = 0.82;
  for (let i = 0; i < 8; i++) {
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    const side = Math.min(img.width, img.height);
    const out = Math.round(Math.min(outDim, side));
    c.width = c.height = out;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
    const dataUrl = c.toDataURL("image/jpeg", q);
    if (dataUrl.length <= 40000) return dataUrl;
    if (q > 0.5) q -= 0.1; else outDim = Math.round(outDim * 0.8);
  }
  throw new AppError("الصورة كبيرة قوي. جرّب صورة أصغر.");
}

/* ============================================================
   عناصر عرض مشتركة
   ============================================================ */
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = (n) => { const p = String(n || "?").trim().split(/\s+/); return (p[0]?.[0] || "?") + (p[1]?.[0] || ""); };
function avatar(photo, name, size = 40) {
  if (photo) return `<img class="avatar" style="--s:${size}px" src="${esc(photo)}" alt="">`;
  return `<span class="avatar ph" style="--s:${size}px;--h:${hue(name)}">${esc(initials(name))}</span>`;
}
const badge = (k, label = "", cls = "info") => `<span class="badge ${cls}">${esc(label || k)}</span>`;
const emptyBox = (ic, title, text = "") => `<div class="empty">${icon(ic)}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ""}</div>`;
const loadingBox = () => `<div class="loading"><div class="spinner"></div><span>جارٍ التحميل…</span></div>`;
const pageHead = (title, sub = "", right = "") => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div>${right}</div>`;
const statBox = (ic, num, lbl, cls = "") => `<div class="card stat"><span class="ic-wrap ${cls}">${icon(ic)}</span><div><div class="num">${num}</div><div class="lbl">${esc(lbl)}</div></div></div>`;
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "";

/* ============================================================
   الاشتراك في البيانات (لحظي)
   ============================================================ */
function listenError(key, err) {
  console.error("listen error:", key, err);
  S.loaded[key] = true;
  S.errors[key] = err;
  if (!S._errToasted) {
    S._errToasted = true;
    toast("تعذّر تحميل بعض البيانات. اتأكد من صلاحيات Firestore.", "bad");
  }
  scheduleRender();
}

function sub(key, queries) {
  const parts = queries.map(() => []);
  const rebuild = () => {
    const m = new Map();
    parts.forEach((p) => p.forEach((d) => m.set(d.id, d)));
    S.data[key] = [...m.values()];
    S.loaded[key] = true;
    scheduleRender();
  };
  queries.forEach((q, i) => {
    S.unsubsData.push(onSnapshot(q, (snap) => {
      parts[i] = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
      rebuild();
    }, (err) => listenError(key, err)));
  });
}

function stopData() {
  S.unsubsData.forEach((u) => { try { u(); } catch (e) { /* ignore */ } });
  S.unsubsData = [];
  S.data = {};
  S.loaded = {};
  S.errors = {};
  S.settings = {};
  S.bonusRules = [];
  S._errToasted = false;
  S.mounted = null;
}

function startData() {
  stopData();
  const uid = S.user.uid;
  const col = (n) => collection(db, n);

  if (S.mode === "admin") {
    sub("users", [col("users")]);
    sub("notes", [query(col("notes"), orderBy("createdAt", "desc"))]);
    // الأدمن يرى السجل الكامل للأنشطة
    sub("activity", [query(col("activity"), orderBy("createdAt", "desc"), limit(300))]);
    sub("leaderboard", [col("leaderboard")]);
    sub("curriculumItems", [query(col("curriculumItems"), orderBy("createdAt", "desc"))]);
    sub("assessments", [query(col("assessments"), orderBy("createdAt", "desc"))]);
    sub("quizzes", [query(col("quizzes"), orderBy("createdAt", "desc"))]);

    S.unsubsData.push(onSnapshot(doc(db, "settings", "points"), (snap) => {
      const d = snap.exists() ? snap.data() : {};
      S.settings = d;
      S.bonusRules = Array.isArray(d.bonusRules) ? d.bonusRules : [];
      scheduleRender();
    }, () => { S.settings = {}; S.bonusRules = []; }));
  } else {
    const tokens = ["all", S.me.gradeKey, `u:${uid}`];
    sub("notes", tokens.map((t) => query(col("notes"), where("audience", "array-contains", t))));
    sub("notifications", [query(col("notifications"), where("uid", "==", uid))]);
    // كل طالب يرى نشاطه الشخصي ونقاطه الخاصة به فقط
    sub("activity", [query(col("activity"), where("uid", "==", uid))]);
    sub("leaderboard", [col("leaderboard")]);

    ["studyTasks", "lessonSchedules", "timetables", "exams", "calendarEvents", "studySessions", "pointsHistory", "pointsDaily", "quizAttempts"]
      .forEach((c) => sub(c, [query(col(c), where("uid", "==", uid))]));

    // المناهج والكتب والتقييمات والكويزات الخاصة بصف الطالب أو العامة
    ["curriculumItems", "assessments", "quizzes"].forEach((c) => {
      sub(c, [
        query(col(c), where("gradeKey", "==", S.me.gradeKey)),
        query(col(c), where("gradeKey", "==", "all"))
      ]);
    });

    S.unsubsData.push(onSnapshot(doc(db, "settings", "points"), (snap) => {
      const d = snap.exists() ? snap.data() : {};
      S.settings = d;
      S.bonusRules = Array.isArray(d.bonusRules) ? d.bonusRules : [];
      scheduleRender();
    }, () => { S.settings = {}; S.bonusRules = []; }));
  }
}

/* ============================================================
   الدخول / التسجيل / الحالة
   ============================================================ */
function showScreen(name) { document.body.dataset.screen = name; $("#app").hidden = name !== "app"; }

function setAuthTab(tab) {
  const login = tab === "login";
  $("#form-login").hidden = !login; $("#form-signup").hidden = login;
  $("#tab-login").classList.toggle("active", login); $("#tab-signup").classList.toggle("active", !login);
  $("#login-error").textContent = ""; $("#su-error").textContent = "";
}

function initAuthForms() {
  $("#su-grade").innerHTML = `<option value="">اختار الصف…</option>` + GRADE_KEYS.map((k) => `<option value="${k}">${gradeLabel(k)}</option>`).join("");

  $("#form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const u = $("#login-username").value.trim(), p = $("#login-password").value;
    const err = $("#login-error"); err.textContent = "";
    if (!u || !p) { err.textContent = "اكتب اسم المستخدم وكلمة المرور."; return; }
    if (!USERNAME_RE.test(u.toLowerCase())) { err.textContent = "اسم المستخدم أو كلمة المرور غلط."; return; }
    const btn = $("#login-btn"); btn.disabled = true; btn.classList.add("busy");
    try { await signInWithEmailAndPassword(auth, toEmail(u), p); }
    catch (ex) { console.error(ex); err.textContent = friendly(ex); }
    finally { btn.disabled = false; btn.classList.remove("busy"); }
  });

  $("#form-signup").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#su-name").value.trim().replace(/\s+/g, " ");
    const username = $("#su-username").value.trim().toLowerCase();
    const pw = $("#su-password").value, grade = $("#su-grade").value;
    const err = $("#su-error"); err.textContent = "";
    if (name.length < 2) { err.textContent = "اكتب اسمك الكامل."; return; }
    if (!USERNAME_RE.test(username)) { err.textContent = "اسم المستخدم لازم يكون من 3 إلى 20 حرف/رقم إنجليزي (ممكن . أو _)."; return; }
    if (pw.length < 6) { err.textContent = "كلمة المرور لازم تكون 6 أحرف على الأقل."; return; }
    if (!GRADE_KEYS.includes(grade)) { err.textContent = "اختار الصف الدراسي."; return; }
    const btn = $("#su-btn"); btn.disabled = true; btn.classList.add("busy");
    S.signingUp = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, toEmail(username), pw);
      try {
        const b = writeBatch(db);
        b.set(doc(db, "users", cred.user.uid), {
          fullName: name, username, gradeKey: grade, status: "pending", points: 0, photo: "", welcomed: false, createdAt: serverTimestamp()
        });
        b.set(doc(collection(db, "activity")), {
          uid: cred.user.uid, userName: name, type: "signup", text: "أنشأ حساباً جديداً وبانتظار الموافقة", createdAt: serverTimestamp()
        });
        await b.commit();
      } catch (ex) {
        try { await deleteUser(cred.user); } catch (e2) { /* ignore */ }
        throw ex;
      }
      S.signingUp = false;
      await handleAuth(auth.currentUser);
    } catch (ex) {
      console.error(ex); err.textContent = friendly(ex);
    } finally {
      S.signingUp = false; btn.disabled = false; btn.classList.remove("busy");
    }
  });
}

function teardown() {
  if (S.unsubMe) { S.unsubMe(); S.unsubMe = null; }
  stopData();
  S.me = null; S.isAdmin = false; S.appStarted = false; S.welcomeShown = false; S.user = null;
  closePopovers();
  $$(".modal-backdrop").forEach((m) => m._close && m._close());
}

async function handleAuth(u) {
  teardown();
  if (!u) { showScreen("auth"); return; }
  showScreen("splash");
  S.user = u;
  try {
    const uref = doc(db, "users", u.uid);
    const snap = await getDoc(uref);
    if (!snap.exists()) {
      await signOut(auth);
      showScreen("auth"); setAuthTab("login");
      $("#login-error").textContent = "الحساب ده غير مكتمل. اعمل حساب جديد أو كلّم الأدمن.";
      return;
    }
    const adm = await getDoc(doc(db, "admins", u.uid));
    S.isAdmin = adm.exists();
    const me = snap.data();
    if (S.isAdmin && me.status !== "approved") {
      const b = writeBatch(db);
      b.update(uref, { status: "approved", approvedAt: serverTimestamp() });
      b.set(doc(db, "leaderboard", u.uid), { uid: u.uid, name: me.fullName, gradeKey: me.gradeKey, points: me.points || 0, photo: me.photo || "" });
      await b.commit();
    }
    S.unsubMe = onSnapshot(uref, (s) => {
      if (!s.exists()) return;
      S.me = { id: s.id, ...s.data({ serverTimestamps: "estimate" }) };
      onMeChange();
    }, (err) => { console.error(err); toast(friendly(err), "bad"); });
  } catch (e) {
    console.error(e);
    toast(friendly(e), "bad");
    try { await signOut(auth); } catch (e2) { /* ignore */ }
    showScreen("auth");
  }
}

function showGate(status) {
  const ic = $("#gate-ic");
  if (status === "pending") {
    ic.className = "gate-ic"; ic.innerHTML = icon("clock");
    $("#gate-title").textContent = "طلبك بانتظار الموافقة";
    $("#gate-text").textContent = "استلمنا طلب تسجيلك. أول ما الأدمن يوافق هتدخل الموقع تلقائي من غير ما تعمل حاجة.";
  } else {
    ic.className = "gate-ic bad"; ic.innerHTML = icon("x");
    $("#gate-title").textContent = "تم رفض طلب التسجيل";
    $("#gate-text").textContent = "للأسف الأدمن ما وافقش على الحساب ده. لو شايف إن ده بالغلط كلّمه مباشرة.";
  }
  showScreen("gate");
}

function onMeChange() {
  const st = S.me.status;
  if (st === "approved") {
    if (!S.appStarted) startApp();
    else { renderChrome(); scheduleRender(); }
    maybeWelcome();
  } else {
    if (S.appStarted) { stopData(); S.appStarted = false; }
    showGate(st);
  }
}

/* ============================================================
   بدء التطبيق / الأوضاع / التنقل
   ============================================================ */
const NAV = {
  student: [
    ["home", "الرئيسية", "home"],
    ["planner", "المهام اليومية", "check-circle"],
    ["focus", "وضع التركيز", "clock"],
    ["curriculum", "المناهج والكتب", "file"],
    ["assessments", "التقييمات والأداءات", "list"],
    ["quizzes", "الكويزات", "zap"],
    ["schedule", "مواعيد الدروس", "calendar"],
    ["timetable", "جدول المذاكرة", "list"],
    ["calendar", "تقويمي", "calendar"],
    ["exams", "الامتحانات", "file"],
    ["stats", "الإحصائيات", "activity"],
    ["achievements", "الإنجازات", "star"],
    ["leaderboard", "المتصدرين", "award"],
    ["notes", "ملاحظات الأدمن", "file"],
    ["activity", "سجل نشاطي", "activity"],
    ["settings", "الإعدادات", "user"]
  ],
  admin: [
    ["home", "لوحة التحكم", "grid"],
    ["requests", "طلبات التسجيل", "user-plus"],
    ["students", "الطلاب", "users"],
    ["curriculum", "المناهج والكتب", "file"],
    ["assessments", "التقييمات والأداءات", "list"],
    ["quizzes", "الكويزات", "zap"],
    ["notes", "ملاحظات الأدمن", "file"],
    ["leaderboard", "المتصدرين", "award"],
    ["activity", "سجل النشاط", "activity"]
  ]
};

function startApp() {
  S.appStarted = true;
  const saved = localStorage.getItem(`sb_mode_${S.user.uid}`);
  S.mode = S.isAdmin ? (saved === "student" ? "student" : "admin") : "student";
  S.q = { stuSearch: "", stuGrade: "", reqTab: "pending", actSearch: "" };
  showScreen("app");
  startData();
  renderChrome();
  route();
}

function setMode(m) {
  if (!S.isAdmin || S.mode === m) return;
  S.mode = m;
  localStorage.setItem(`sb_mode_${S.user.uid}`, m);
  S.q = { stuSearch: "", stuGrade: "", reqTab: "pending", actSearch: "" };
  S.bellOpen = false;
  closePopovers();
  startData();
  renderChrome();
  location.hash = "#/home";
  route();
  toast(m === "admin" ? "اتحوّلت لوضع الأدمن" : "اتحوّلت لوضع الطالب", "ok");
}

function currentRoute() {
  const r = (location.hash || "#/home").replace(/^#\/?/, "").split("?")[0] || "home";
  return NAV[S.mode].some((n) => n[0] === r) ? r : "home";
}

function route() {
  if (!S.appStarted) return;
  S.view = currentRoute();
  S.mounted = null;
  closeMenu();
  renderChrome();
  mountView(true);
  window.scrollTo({ top: 0 });
}
window.addEventListener("hashchange", route);

/* ---------- الشريط العلوي والقائمة الجانبية ---------- */
function pendingUsers() { return (S.data.users || []).filter((u) => u.status === "pending"); }

function renderChrome() {
  if (!S.me) return;
  const admin = S.mode === "admin";
  $("#mode-pill").textContent = `الوضع الحالي: ${admin ? "أدمن" : "طالب"}`;
  $("#mode-pill").classList.toggle("admin", admin);

  const sw = $("#btn-switch");
  sw.hidden = !S.isAdmin;
  if (S.isAdmin) sw.innerHTML = `${icon("repeat")} ${admin ? "التبديل لوضع الطالب" : "التبديل لوضع الأدمن"}`;

  $("#btn-profile").innerHTML = avatar(S.me.photo, S.me.fullName, 38);

  $("#side-status").innerHTML = `
    <span class="label">Status Panel</span>
    <div class="mode-name ${admin ? "admin" : "student"}">${icon(admin ? "shield" : "user")} Current Mode: ${admin ? "Admin" : "Student"}</div>
    ${S.isAdmin ? `<button class="btn sm soft" data-act="switch-mode">${icon("repeat")} ${admin ? "Switch to Student Mode" : "Switch to Admin Mode"}</button>` : ""}`;

  const badges = admin ? { requests: pendingUsers().length } : {};
  $("#nav").innerHTML = NAV[S.mode].map(([k, label, ic]) =>
    `<a href="#/${k}" class="${S.view === k ? "active" : ""}" data-nav="${k}">${icon(ic)}<span>${label}</span>${badges[k] ? `<span class="nav-badge">${badges[k]}</span>` : ""}</a>`).join("");

  renderBellBadge();
  if (!$("#pop-profile").hidden) renderProfilePop();
  if (!$("#pop-bell").hidden) renderBellPop();
}

function closeMenu() { $("#app").classList.remove("nav-open"); }
function closePopovers() {
  S.bellOpen = false;
  const a = $("#pop-bell"), b = $("#pop-profile");
  if (a) a.hidden = true;
  if (b) b.hidden = true;
  if (S.me && S.appStarted) renderBellBadge();
}

/* ---------- الإشعارات (مصلّحة بالكامل) ---------- */
const NOTIF_ICON = { account_approved: "check-circle", points_added: "star", note: "file", bonus_rule: "zap" };

function bellItems() {
  if (!S.me) return [];
  if (S.mode === "admin") {
    const items = [];
    const pu = pendingUsers().length;
    if (pu) items.push({ ic: "user-plus", text: `${pu} طلب تسجيل جديد بانتظار الموافقة`, go: "requests", unread: true });
    return items;
  }
  const base = Math.max(ms(S.me.approvedAt), ms(S.me.createdAt));
  const seen = S.bellOpen ? S.bellSeenAtOpen : ms(S.me.notifSeenAt);
  const items = [];
  (S.data.notifications || []).forEach((n) => items.push({
    ic: NOTIF_ICON[n.type] || "bell",
    text: n.text,
    t: ms(n.createdAt),
    go: n.type === "account_approved" ? "home" : "achievements"
  }));
  (S.data.notes || []).filter((n) => ms(n.createdAt) > base)
    .forEach((n) => items.push({ ic: "file", text: "ملاحظة جديدة من الأدمن", t: ms(n.createdAt), go: "notes" }));
  items.sort((a, b) => b.t - a.t);
  const list = items.slice(0, 30).map((i) => ({ ...i, unread: i.t > seen }));
  const extra = typeof S.extraBell === "function" ? S.extraBell() : [];
  return [...extra, ...list];
}

function renderBellBadge() {
  const b = $("#bell-badge");
  if (!b || !S.me) return;
  const n = S.bellOpen ? 0 : bellItems().filter((i) => i.unread).length;
  b.hidden = !n;
  b.textContent = n > 9 ? "9+" : n;
}

function renderBellPop() {
  const pop = $("#pop-bell");
  if (!pop) return;
  const items = bellItems();
  pop.innerHTML = `
    <div class="pop-head">الإشعارات</div>
    ${items.length ? `<div class="pop-list">${items.map((i) => `
      <a class="pop-item ${i.unread ? "unread" : ""}" href="#/${i.go}" data-act="bell-go">
        <span class="act-ic">${icon(i.ic)}</span>
        <span>${esc(i.text)}${i.t ? `<span class="when">${fmtDate(i.t)}</span>` : ""}</span>
      </a>`).join("")}</div>`
    : `<div class="caught-up">${icon("check-circle")}<b>You're all caught up!</b><span>لا توجد إشعارات جديدة</span></div>`}`;
}

function toggleBell() {
  const pop = $("#pop-bell");
  if (!pop || !S.me) return;
  const wasHidden = pop.hidden;
  closePopovers();
  if (!wasHidden) {
    renderChrome();
    return;
  }
  S.bellOpen = true;
  S.bellSeenAtOpen = ms(S.me.notifSeenAt);
  renderBellPop();
  pop.hidden = false;
  if (S.mode === "student" && bellItems().some((i) => i.unread)) {
    updateDoc(doc(db, "users", S.user.uid), { notifSeenAt: serverTimestamp() }).catch((e) => console.error(e));
  }
}

/* ---------- قائمة الملف الشخصي ---------- */
let deferredInstall = null;
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
function updateInstallBar() {
  const bar = $("#install-bar");
  if (!bar) return;
  let dismissed = false;
  try { dismissed = sessionStorage.getItem("sb_install_dismissed") === "1"; } catch (e) { /* ignore */ }
  bar.hidden = !deferredInstall || dismissed || isStandalone();
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; updateInstallBar(); });
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  updateInstallBar();
  toast("تم تثبيت التطبيق ✅", "ok");
});

function renderProfilePop() {
  const m = S.me;
  if (!m) return;
  $("#pop-profile").innerHTML = `
    <div class="profile-card">${avatar(m.photo, m.fullName, 72)}<div class="nm">${esc(m.fullName)}</div><span class="muted small" dir="ltr">@${esc(m.username)}</span></div>
    <dl class="profile-info" style="margin:0">
      <div><dt>الصف</dt><dd style="margin:0">${gradeLabel(m.gradeKey)}</dd></div>
      <div><dt>النقاط</dt><dd style="margin:0">${m.points || 0}</dd></div>
      <div><dt>Current Mode</dt><dd style="margin:0">${S.mode === "admin" ? "Admin" : "Student"}</dd></div>
    </dl>
    <div class="profile-actions">
      <button class="btn ghost sm" data-act="edit-profile">${icon("edit")} تعديل الملف الشخصي</button>
      ${S.isAdmin ? `<button class="btn soft sm" data-act="switch-mode">${icon("repeat")} ${S.mode === "admin" ? "Switch to Student Mode" : "Switch to Admin Mode"}</button>` : ""}
      ${deferredInstall ? `<button class="btn soft sm" data-act="install">${icon("download")} تثبيت التطبيق</button>` : ""}
      <button class="btn danger-soft sm" data-act="logout">${icon("logout")} تسجيل الخروج</button>
    </div>`;
}

function toggleProfile() {
  const pop = $("#pop-profile");
  if (!pop) return;
  const wasHidden = pop.hidden;
  closePopovers();
  if (wasHidden) { renderProfilePop(); pop.hidden = false; }
}

/* ---------- الصورة الشخصية / تعديل الملف ---------- */
async function saveProfile({ name, photo }) {
  const uid = S.user.uid;
  const upd = {}, lb = {};
  if (name && name !== S.me.fullName) { upd.fullName = name; lb.name = name; }
  if (photo !== undefined && photo !== S.me.photo) { upd.photo = photo; lb.photo = photo; }
  const b = writeBatch(db);
  if (Object.keys(upd).length) {
    b.update(doc(db, "users", uid), upd);
    b.update(doc(db, "leaderboard", uid), lb);
    await b.commit();
  }
}

function editProfileModal({ welcome = false } = {}) {
  let photo;
  openModal(`
    <h2>${welcome ? "🎉 تم اعتماد حسابك!" : "تعديل الملف الشخصي"}</h2>
    ${welcome ? `<p class="muted">أهلاً بيك في Study Battle. اختار صورة شخصية عشان تظهر جنب اسمك في الموقع.</p>` : ""}
    <div class="avatar-pick">
      <div id="ap-preview">${avatar(S.me.photo, S.me.fullName, 96)}</div>
      <div class="pick-row" style="width:100%">
        <button class="btn soft" data-act="pick" data-target="ap-gallery">${icon("image")} من المعرض</button>
        <button class="btn soft" data-act="pick" data-target="ap-camera">${icon("camera")} من الكاميرا</button>
      </div>
      <input type="file" id="ap-gallery" accept="image/*" hidden>
      <input type="file" id="ap-camera" accept="image/*" capture="user" hidden>
    </div>
    ${welcome ? "" : `<label class="field"><span>الاسم الكامل</span><input id="ap-name" maxlength="60" value="${esc(S.me.fullName)}"></label>`}
    <div class="modal-actions">
      <button class="btn ghost" id="ap-skip" ${welcome ? "" : "data-close"}>${welcome ? "لاحقاً" : "إلغاء"}</button>
      <button class="btn primary" id="ap-save">${welcome ? "حفظ والبدء" : "حفظ"}</button>
    </div>`, {
    persistent: welcome, noFocus: true,
    onMount: (el, close) => {
      const onFile = async (ev) => {
        const f = ev.target.files[0]; ev.target.value = "";
        if (!f) return;
        try { photo = await compressAvatar(f); $("#ap-preview", el).innerHTML = avatar(photo, S.me.fullName, 96); }
        catch (e) { toast(friendly(e), "bad"); }
      };
      $("#ap-gallery", el).addEventListener("change", onFile);
      $("#ap-camera", el).addEventListener("change", onFile);
      if (welcome) {
        $("#ap-skip", el).addEventListener("click", async () => {
          await run(null, () => updateDoc(doc(db, "users", S.user.uid), { welcomed: true }));
          close();
        });
      }
      $("#ap-save", el).addEventListener("click", (ev) => run(ev.currentTarget, async () => {
        const nameEl = $("#ap-name", el);
        const name = nameEl ? nameEl.value.trim().replace(/\s+/g, " ") : S.me.fullName;
        if (name.length < 2) throw new AppError("اكتب اسم صحيح.");
        await saveProfile({ name, photo });
        if (welcome) await updateDoc(doc(db, "users", S.user.uid), { welcomed: true });
        close();
      }, "تم الحفظ"));
    }
  });
}

function maybeWelcome() {
  if (S.welcomeShown || !S.me || S.me.welcomed) return;
  S.welcomeShown = true;
  editProfileModal({ welcome: true });
}

/* ============================================================
   سجل النشاط والإشعارات (لكل مستخدم سجله + الكامل للأدمن)
   ============================================================ */
function logActivity(b, uid, userName, type, text) {
  b.set(doc(collection(db, "activity")), { uid, userName, type, text, createdAt: serverTimestamp() });
}
function notify(b, uid, type, text) {
  b.set(doc(collection(db, "notifications")), { uid, type, text, createdAt: serverTimestamp() });
}

/* ---------- قواعد النقاط التلقائية للأدمن ---------- */
function bonusRuleModal() {
  openModal(`
    <h2>قاعدة نقاط تلقائية جديدة</h2>
    <p class="muted small">حدد شرط إتمام أو مذاكرة، وأول ما الطالب يحققه يتسجّل في سجل نشاطه ونقاطه تلقائياً.</p>
    <label class="field"><span>اسم القاعدة / الرسالة</span><input id="br-title" maxlength="100" placeholder="مثال: إتمام 5 مهام هذا الأسبوع"></label>
    <div class="two-col">
      <label class="field"><span>نوع الشرط</span>
        <select id="br-metric">
          <option value="tasksDone">عدد المهام المكتملة</option>
          <option value="sessionsCount">عدد جلسات المذاكرة</option>
          <option value="studyMin">إجمالي دقائق المذاكرة</option>
        </select>
      </label>
      <label class="field"><span>العدد المطلوب</span><input id="br-target" type="number" min="1" max="500" value="5"></label>
    </div>
    <label class="field"><span>النقاط الممنوحة تلقائياً</span><input id="br-points" type="number" min="1" max="1000" value="25"></label>
    <p class="form-error" id="br-err"></p>
    <div class="modal-actions">
      <button class="btn ghost" data-close>إلغاء</button>
      <button class="btn primary" id="br-save">حفظ القاعدة</button>
    </div>`, {
    onMount: (el, close) => {
      $("#br-save", el).addEventListener("click", (ev) => {
        const err = $("#br-err", el); err.textContent = "";
        const title = $("#br-title", el).value.trim();
        const metric = $("#br-metric", el).value;
        const target = parseInt($("#br-target", el).value, 10);
        const points = parseInt($("#br-points", el).value, 10);
        if (title.length < 2) { err.textContent = "اكتب اسم القاعدة."; return; }
        if (!(target >= 1 && target <= 500)) { err.textContent = "العدد المطلوب من 1 إلى 500."; return; }
        if (!(points >= 1 && points <= 1000)) { err.textContent = "النقاط من 1 إلى 1000."; return; }
        run(ev.currentTarget, async () => {
          const rule = { id: `rule_${Date.now()}`, title, metric, target, points, createdAt: Date.now() };
          const next = [...(S.bonusRules || []), rule];
          const b = writeBatch(db);
          b.set(doc(db, "settings", "points"), { ...(S.settings || {}), bonusRules: next }, { merge: true });
          logActivity(b, S.user.uid, S.me.fullName, "bonus_rule", `أضاف قاعدة نقاط تلقائية: "${title}" (+${points} نقطة عند ${target})`);
          await b.commit();
          close();
        }, "تم حفظ القاعدة التلقائية");
      });
    }
  });
}

async function deleteBonusRule(ruleId) {
  const next = (S.bonusRules || []).filter((r) => r.id !== ruleId);
  const b = writeBatch(db);
  b.set(doc(db, "settings", "points"), { ...(S.settings || {}), bonusRules: next }, { merge: true });
  logActivity(b, S.user.uid, S.me.fullName, "bonus_rule", "حذف قاعدة نقاط تلقائية");
  await b.commit();
}

/* ============================================================
   عمليات الأدمن
   ============================================================ */
async function approveUser(id) {
  const u = (S.data.users || []).find((x) => x.id === id);
  if (!u) return;
  const b = writeBatch(db);
  b.update(doc(db, "users", id), { status: "approved", approvedAt: serverTimestamp() });
  b.set(doc(db, "leaderboard", id), { uid: id, name: u.fullName, gradeKey: u.gradeKey, points: u.points || 0, photo: u.photo || "" });
  logActivity(b, id, u.fullName, "account_approved", "تمت الموافقة على الحساب");
  notify(b, id, "account_approved", "تمت الموافقة على حسابك. أهلاً بيك في Study Battle!");
  await b.commit();
}

async function rejectUser(id) {
  const u = (S.data.users || []).find((x) => x.id === id);
  if (!u) return;
  const b = writeBatch(db);
  b.update(doc(db, "users", id), { status: "rejected" });
  logActivity(b, id, u.fullName, "account_rejected", "تم رفض طلب التسجيل");
  await b.commit();
}

function approvedStudents() { return (S.data.users || []).filter((u) => u.status === "approved").sort((a, b) => a.fullName.localeCompare(b.fullName, "ar")); }

function noteModal(prefUid = "") {
  const students = approvedStudents();
  openModal(`
    <h2>ملاحظة جديدة</h2>
    <div class="field"><span>موجّهة لـ</span>
      <div class="radio-row">
        <label><input type="radio" name="nt-aud" value="all" ${prefUid ? "" : "checked"}> كل الطلاب</label>
        <label><input type="radio" name="nt-aud" value="grade"> صف معيّن</label>
        <label><input type="radio" name="nt-aud" value="student" ${prefUid ? "checked" : ""}> طالب واحد</label>
      </div>
    </div>
    <div id="nt-grade-box" hidden><label class="field"><span>الصف</span><select id="nt-grade">${GRADE_KEYS.map((k) => `<option value="${k}">${gradeLabel(k)}</option>`).join("")}</select></label></div>
    <div id="nt-stu-box" ${prefUid ? "" : "hidden"}><label class="field"><span>الطالب</span><select id="nt-stu">${students.map((s) => `<option value="${s.id}" ${s.id === prefUid ? "selected" : ""}>${esc(s.fullName)} — ${gradeLabel(s.gradeKey)}</option>`).join("")}</select></label></div>
    <label class="field"><span>نص الملاحظة</span><textarea id="nt-text" maxlength="800" placeholder="اكتب الملاحظة…"></textarea></label>
    <p class="form-error" id="nt-error"></p>
    <div class="modal-actions">
      <button class="btn ghost" data-close>إلغاء</button>
      <button class="btn primary" id="nt-save">${icon("check")} نشر الملاحظة</button>
    </div>`, {
    onMount: (el, close) => {
      $$("input[name=nt-aud]", el).forEach((r) => r.addEventListener("change", () => {
        const v = $("input[name=nt-aud]:checked", el).value;
        $("#nt-grade-box", el).hidden = v !== "grade"; $("#nt-stu-box", el).hidden = v !== "student";
      }));
      $("#nt-save", el).addEventListener("click", (ev) => {
        const err = $("#nt-error", el); err.textContent = "";
        const text = $("#nt-text", el).value.trim();
        const v = $("input[name=nt-aud]:checked", el).value;
        if (text.length < 2) { err.textContent = "اكتب نص الملاحظة."; return; }
        let audience, label, type = v;
        if (v === "all") { audience = ["all"]; label = "كل الطلاب"; }
        else if (v === "grade") { const g = $("#nt-grade", el).value; audience = [g]; label = gradeLabel(g); }
        else {
          const sid = $("#nt-stu", el).value; const s = students.find((x) => x.id === sid);
          if (!s) { err.textContent = "اختار طالب."; return; }
          audience = [`u:${sid}`]; label = s.fullName;
        }
        run(ev.currentTarget, async () => {
          const b = writeBatch(db);
          b.set(doc(collection(db, "notes")), { text, audience, audienceType: type, audienceLabel: label, authorName: S.me.fullName, createdAt: serverTimestamp() });
          logActivity(b, S.user.uid, S.me.fullName, "note_created", `كتب ملاحظة موجّهة لـ ${label}`);
          await b.commit();
          close();
        }, "تم نشر الملاحظة");
      });
    }
  });
}

/* ============================================================
   صفحات مشتركة / طالب / أدمن
   ============================================================ */
const VIEWS = { student: {}, admin: {} };
function leaderboardSorted() { return [...(S.data.leaderboard || [])].sort((a, b) => (b.points || 0) - (a.points || 0) || String(a.name).localeCompare(String(b.name), "ar")); }

function leaderboardHtml() {
  const lb = leaderboardSorted();
  const medals = ["🥇", "🥈", "🥉"];
  const top = lb.slice(0, 3);
  return `
    ${pageHead("لوحة المتصدرين", "ترتيب الطلاب حسب النقاط")}
    ${lb.length ? `
    ${top.length >= 3 ? `<div class="podium">${top.map((u, i) => `
      <div class="pod p${i + 1}"><span class="medal">${medals[i]}</span>${avatar(u.photo, u.name, i === 0 ? 64 : 52)}<span class="nm">${esc(u.name)}</span><span class="sc">${u.points || 0} نقطة</span></div>`).join("")}</div>` : ""}
    <div class="list">${lb.map((u, i) => `
      <div class="row ${u.id === S.user.uid ? "me" : ""}">
        <span class="rank ${i < 3 ? "top" : ""}">${i < 3 ? medals[i] : i + 1}</span>
        ${avatar(u.photo, u.name, 40)}
        <div class="grow"><div class="title">${esc(u.name)}${u.id === S.user.uid ? " (أنت)" : ""}</div><div class="sub">${gradeLabel(u.gradeKey)}</div></div>
        <span class="pts-num">${u.points || 0} نقطة</span>
      </div>`).join("")}</div>` : emptyBox("award", "اللوحة فاضية لسه", "أول ما الطلاب يكسبوا نقاط هتظهر هنا.")}`;
}

function noteCard(n, canDelete = false) {
  return `<article class="card note"><div class="row" style="border:0;padding:0;background:none"><div class="grow"><b>${icon("shield")} ${esc(n.authorName || "الأدمن")}</b> <span class="muted small">· ${fmtDate(n.createdAt)}</span></div><span class="badge info">${esc(n.audienceLabel || "")}</span>${canDelete ? `<button class="btn danger-soft sm" data-act="note-delete" data-id="${n.id}">${icon("trash")}</button>` : ""}</div><p>${esc(n.text)}</p></article>`;
}

VIEWS.student.notes = {
  needs: ["notes"],
  render() {
    const list = [...(S.data.notes || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
    return `${pageHead("ملاحظات الأدمن", "رسائل موجّهة ليك")}${list.length ? `<div class="list">${list.map((n) => noteCard(n, false)).join("")}</div>` : emptyBox("file", "مفيش ملاحظات لحد دلوقتي")}`;
  }
};

const ACT_ICONS = {
  signup: ["user-plus", ""],
  account_approved: ["check-circle", "ok"],
  account_rejected: ["x", "bad"],
  points_added: ["star", "ok"],
  note_created: ["file", ""],
  bonus_rule: ["zap", "ok"],
  item_added: ["plus", ""],
  item_deleted: ["trash", "bad"]
};

function activityRows(list, withName) {
  return list.length ? `<div class="list">${list.map((a) => {
    const [ic, cls] = ACT_ICONS[a.type] || ["activity", ""];
    return `<div class="row"><span class="act-ic ${cls}">${icon(ic)}</span><div class="grow"><div class="title">${withName && a.userName ? `<b>${esc(a.userName)}</b> — ` : ""}${esc(a.text)}</div><div class="sub">${fmtDate(a.createdAt)}</div></div></div>`;
  }).join("")}</div>` : emptyBox("activity", "مفيش نشاط لسه");
}

VIEWS.student.activity = {
  needs: ["activity"],
  render() {
    const list = [...(S.data.activity || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
    return `${pageHead("سجل نشاطي", "سجل نشاطك ونقاطك الشخصية فقط")}${activityRows(list, false)}`;
  }
};

VIEWS.student.leaderboard = {
  needs: ["leaderboard"],
  render() { return leaderboardHtml(); }
};

/* ---------- صفحات الأدمن ---------- */
VIEWS.admin.home = {
  needs: ["users", "activity", "leaderboard"],
  render() {
    const users = S.data.users || [];
    const approved = users.filter((u) => u.status === "approved");
    const totalPts = approved.reduce((s, u) => s + (u.points || 0), 0);
    const act = [...(S.data.activity || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, 8);
    const rules = S.bonusRules || [];
    return `
      <div class="card hero-card">
        ${avatar(S.me.photo, S.me.fullName, 64)}
        <div><h2>لوحة تحكم الأدمن</h2><p>أهلاً ${esc(firstName(S.me.fullName))}، دي نظرة سريعة على الموقع.</p></div>
      </div>
      <div class="grid stats">
        ${statBox("users", approved.length, "طلاب معتمدين")}
        ${statBox("user-plus", pendingUsers().length, "طلبات تسجيل جديدة", "warn")}
        ${statBox("star", totalPts, "إجمالي النقاط الموزّعة", "ok")}
      </div>
      <div class="actions" style="margin-bottom:14px">
        <a class="btn primary" href="#/requests">${icon("user-plus")} طلبات التسجيل</a>
        <a class="btn soft" href="#/students">${icon("users")} الطلاب</a>
        <button class="btn soft" data-act="note-new">${icon("file")} ملاحظة جديدة</button>
        <button class="btn soft" data-act="bonus-rule-new">${icon("zap")} قاعدة نقاط تلقائية</button>
      </div>
      <div class="section-title"><span>قواعد النقاط التلقائية</span></div>
      ${rules.length ? `<div class="list">${rules.map((r) => `
        <div class="row">
          <span class="act-ic ok">${icon("zap")}</span>
          <div class="grow"><div class="title">${esc(r.title)}</div><div class="sub">الهدف: ${r.target} · المكافأة: +${r.points} نقطة</div></div>
          <button class="btn danger-soft sm" data-act="bonus-rule-del" data-id="${esc(r.id)}">${icon("trash")}</button>
        </div>`).join("")}</div>` : `<p class="muted small">لا توجد قواعد نقاط تلقائية مضافة بعد.</p>`}
      <div class="section-title"><span>آخر الأنشطة (السجل الكامل)</span><a class="small" href="#/activity">عرض الكل</a></div>
      ${activityRows(act, true)}`;
  }
};

function requestsHtml() {
  const tab = S.q.reqTab;
  const list = (S.data.users || []).filter((u) => u.status === tab).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  return list.length ? `<div class="list">${list.map((u) => `
    <div class="row">
      ${avatar(u.photo, u.fullName, 44)}
      <div class="grow"><div class="title">${esc(u.fullName)}</div><div class="sub"><span dir="ltr">@${esc(u.username)}</span> · ${gradeLabel(u.gradeKey)} · ${fmtDate(u.createdAt)}</div></div>
      <div class="actions">
        <button class="btn success sm" data-act="approve-user" data-id="${u.id}">${icon("check")} Approve</button>
        ${tab === "pending" ? `<button class="btn danger-soft sm" data-act="reject-user" data-id="${u.id}">${icon("x")} Reject</button>` : ""}
      </div>
    </div>`).join("")}</div>` : emptyBox("user-plus", tab === "pending" ? "مفيش طلبات تسجيل جديدة" : "مفيش طلبات مرفوضة");
}

VIEWS.admin.requests = {
  needs: ["users"],
  render() {
    const c = (s) => (S.data.users || []).filter((u) => u.status === s).length;
    return `${pageHead("طلبات التسجيل", "وافق على الحسابات الجديدة أو ارفضها")}
      <div class="chips">
        <button class="chip ${S.q.reqTab === "pending" ? "active" : ""}" data-act="chip" data-key="reqTab" data-val="pending">بانتظار الموافقة<span class="n">${c("pending")}</span></button>
        <button class="chip ${S.q.reqTab === "rejected" ? "active" : ""}" data-act="chip" data-key="reqTab" data-val="rejected">مرفوضة<span class="n">${c("rejected")}</span></button>
      </div>
      <div id="list">${requestsHtml()}</div>`;
  },
  update() { $("#list").innerHTML = requestsHtml(); }
};

function studentsHtml() {
  const q = S.q.stuSearch.trim().toLowerCase(), g = S.q.stuGrade;
  const all = (S.data.users || []).filter((u) => u.status === "approved");
  let html = "", shown = 0;
  for (const key of GRADE_KEYS) {
    if (g && g !== key) continue;
    const list = all.filter((u) => u.gradeKey === key && (!q || u.fullName.toLowerCase().includes(q) || u.username.includes(q)))
      .sort((a, b) => (b.points || 0) - (a.points || 0) || a.fullName.localeCompare(b.fullName, "ar"));
    if (q && !list.length) continue;
    shown += list.length;
    html += `<section class="grade-sec"><h3>${gradeLabel(key)} <span class="count">${list.length}</span></h3>${list.length ? `<div class="stu-grid">${list.map((u) => `
      <div class="row">
        ${avatar(u.photo, u.fullName, 44)}
        <div class="grow"><div class="title">${esc(u.fullName)}</div><div class="sub" dir="ltr" style="text-align:right">@${esc(u.username)}</div><span class="badge ok" style="margin-top:4px">${icon("check")} معتمد</span></div>
        <div style="text-align:center"><div class="pts-num">${u.points || 0}</div><button class="btn ghost sm" style="margin-top:4px" data-act="note-to" data-id="${u.id}" title="اكتب ملاحظة للطالب">${icon("file")}</button></div>
      </div>`).join("")}</div>` : `<p class="muted small">لا يوجد طلاب في هذا الصف بعد.</p>`}</section>`;
  }
  return (q && !shown) ? emptyBox("search", "مفيش نتائج", "جرّب كلمة بحث تانية.") : html;
}

VIEWS.admin.students = {
  needs: ["users"],
  render() {
    return `${pageHead("الطلاب", "الطلاب المعتمدين مقسّمين حسب الصف من أولى ابتدائي لتالتة ثانوي")}
      <div class="toolbar">
        <div class="search">${icon("search")}<input data-filter="stuSearch" value="${esc(S.q.stuSearch)}" placeholder="ابحث بالاسم أو اسم المستخدم…"></div>
        <select data-filter="stuGrade"><option value="">كل الصفوف</option>${GRADE_KEYS.map((k) => `<option value="${k}" ${S.q.stuGrade === k ? "selected" : ""}>${gradeLabel(k)}</option>`).join("")}</select>
      </div>
      <div id="list">${studentsHtml()}</div>`;
  },
  update() { $("#list").innerHTML = studentsHtml(); }
};

VIEWS.admin.notes = {
  needs: ["notes"],
  render() {
    const list = S.data.notes || [];
    return `${pageHead("ملاحظات الأدمن", "الملاحظات بتظهر للطلاب الموجّهة ليهم", `<button class="btn primary" data-act="note-new">${icon("plus")} ملاحظة جديدة</button>`)}
      ${list.length ? `<div class="list">${list.map((n) => noteCard(n, true)).join("")}</div>` : emptyBox("file", "مفيش ملاحظات", "اكتب ملاحظة وهتظهر للطلاب المستهدفين.")}`;
  }
};

VIEWS.admin.leaderboard = {
  needs: ["leaderboard"],
  render() { return leaderboardHtml(); }
};

function adminActivityHtml() {
  const q = S.q.actSearch.trim().toLowerCase();
  let list = [...(S.data.activity || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  if (q) list = list.filter((a) => (a.userName || "").toLowerCase().includes(q) || (a.text || "").toLowerCase().includes(q));
  return activityRows(list, true);
}

VIEWS.admin.activity = {
  needs: ["activity"],
  render() {
    return `${pageHead("سجل النشاط", "السجل الكامل لكل الأنشطة في الموقع")}
      <div class="toolbar"><div class="search">${icon("search")}<input data-filter="actSearch" value="${esc(S.q.actSearch)}" placeholder="ابحث في السجل…"></div></div>
      <div id="list">${adminActivityHtml()}</div>`;
  },
  update() { $("#list").innerHTML = adminActivityHtml(); }
};

/* ============================================================
   رسم الصفحات
   ============================================================ */
function currentDef() { return VIEWS[S.mode][S.view]; }

function mountView(force) {
  const def = currentDef();
  if (!def) return;
  const loading = (def.needs || []).some((k) => !S.loaded[k]);
  const key = `${S.mode}:${S.view}:${loading ? "L" : "R"}`;
  const view = $("#view");
  if (!view) return;
  if (force || S.mounted !== key) {
    const y = window.scrollY;
    const navEntry = NAV[S.mode].find((n) => n[0] === S.view);
    view.innerHTML = loading ? pageHead(navEntry ? navEntry[1] : "") + loadingBox() : errorBanner(def) + def.render();
    S.mounted = key;
    if (!force) window.scrollTo({ top: y });
  } else if (!loading) {
    const ae = document.activeElement;
    const typing = ae && view.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (typing && def.update) def.update();
    else if (!typing) { const y = window.scrollY; view.innerHTML = errorBanner(def) + def.render(); window.scrollTo({ top: y }); }
  }
}

function errorBanner(def) {
  const bad = (def.needs || []).filter((k) => S.errors[k]);
  return bad.length ? `<div class="banner">${icon("alert")} تعذّر تحميل بعض البيانات (${esc(bad.join("، "))}). راجع قواعد الأمان في Firestore.</div>` : "";
}

let rq = false;
function scheduleRender() {
  if (rq) return;
  rq = true;
  requestAnimationFrame(() => {
    rq = false;
    if (!S.appStarted) return;
    renderChrome();
    mountView(false);
  });
}

/* ============================================================
   معالجة الأحداث
   ============================================================ */
const ACT = {
  "auth-tab": (el, e) => { e.preventDefault(); setAuthTab(el.dataset.tab); },
  theme: () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("sb_theme", t); } catch (e) { /* ignore */ }
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === "dark" ? "#14122a" : "#6d55e8";
    syncThemeIcons();
  },
  menu: () => $("#app").classList.toggle("nav-open"),
  "menu-close": () => closeMenu(),
  brand: (el, e) => {
    closePopovers(); closeMenu();
    if (location.hash === "#/home" || !location.hash) { e.preventDefault(); location.hash = "#/home"; route(); }
  },
  bell: () => toggleBell(),
  "bell-go": () => { closePopovers(); closeMenu(); },
  "profile-menu": () => toggleProfile(),
  "switch-mode": () => setMode(S.mode === "admin" ? "student" : "admin"),
  "edit-profile": () => { closePopovers(); editProfileModal(); },
  install: async () => {
    closePopovers();
    if (!deferredInstall) return;
    const ev = deferredInstall;
    ev.prompt();
    const choice = await ev.userChoice.catch(() => null);
    if (choice && choice.outcome === "accepted") { deferredInstall = null; updateInstallBar(); }
  },
  "install-dismiss": () => {
    try { sessionStorage.setItem("sb_install_dismissed", "1"); } catch (e) { /* ignore */ }
    updateInstallBar();
  },
  logout: async () => { closePopovers(); try { await signOut(auth); } catch (e) { toast(friendly(e), "bad"); } },
  pick: (el) => { const t = document.getElementById(el.dataset.target); if (t) t.click(); },
  chip: (el) => { S.q[el.dataset.key] = el.dataset.val; mountView(true); },

  "approve-user": (el) => run(el, () => approveUser(el.dataset.id), "تمت الموافقة على الحساب"),
  "reject-user": async (el) => { if (await confirmBox({ title: "رفض الحساب؟", text: "الطالب مش هيقدر يدخل الموقع.", ok: "رفض", danger: true })) run(el, () => rejectUser(el.dataset.id), "تم رفض الحساب"); },
  "note-to": (el) => noteModal(el.dataset.id),
  "note-new": () => noteModal(),
  "note-delete": async (el) => {
    if (!(await confirmBox({ title: "حذف الملاحظة؟", text: "الملاحظة هتختفي من عند الطلاب.", ok: "حذف", danger: true }))) return;
    run(el, async () => {
      const b = writeBatch(db);
      b.delete(doc(db, "notes", el.dataset.id));
      logActivity(b, S.user.uid, S.me.fullName, "item_deleted", "حذف ملاحظة");
      await b.commit();
    }, "تم حذف الملاحظة");
  },
  "bonus-rule-new": () => bonusRuleModal(),
  "bonus-rule-del": async (el) => {
    if (!(await confirmBox({ title: "حذف القاعدة؟", text: "هتتحذف قاعدة النقاط التلقائية.", ok: "حذف", danger: true }))) return;
    run(el, () => deleteBonusRule(el.dataset.id), "تم حذف القاعدة");
  }
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el) {
    const fn = ACT[el.dataset.act];
    if (fn) { fn(el, e); return; }
  }
  const nav = e.target.closest("a[data-nav], a.pop-item");
  if (nav) { closePopovers(); closeMenu(); return; }
  if (!e.target.closest(".pop-wrap")) {
    if (($("#pop-bell") && !$("#pop-bell").hidden) || ($("#pop-profile") && !$("#pop-profile").hidden)) {
      closePopovers();
      renderChrome();
    }
  }
});

document.addEventListener("input", (e) => {
  const key = e.target.dataset && e.target.dataset.filter;
  if (!key) return;
  S.q[key] = e.target.value;
  const def = currentDef();
  if (def && def.update) def.update();
});
document.addEventListener("change", (e) => {
  if (e.target.matches("select[data-filter]")) {
    S.q[e.target.dataset.filter] = e.target.value;
    const def = currentDef(); if (def && def.update) def.update();
  }
});

function syncThemeIcons() {
  const dark = document.documentElement.dataset.theme === "dark";
  $$(".theme-ic use").forEach((u) => u.setAttribute("href", dark ? "#i-sun" : "#i-moon"));
}

/* ============================================================
   التشغيل
   ============================================================ */
function init() {
  registerFeatures({
    S, VIEWS, ACT, $, $$, esc, icon, ms, toast, openModal, confirmBox, run, avatar, badge, emptyBox, pageHead,
    firstName, gradeLabel, gradeKeys: GRADE_KEYS, fmtDate, db, scheduleRender, mountView, noteCard, logActivity, notify,
    fb: { doc, collection, writeBatch, serverTimestamp, increment }
  });
  syncThemeIcons();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("SW:", e));
  }
  if (!isConfigured) { showScreen("setup"); return; }
  initAuthForms();
  onAuthStateChanged(auth, (u) => {
    if (S.signingUp) return;
    handleAuth(u).catch((e) => { console.error(e); showScreen("auth"); });
  });
}
init();
