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

const GRADE_NAMES = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر", "الحادي عشر", "الثاني عشر"];
const GRADE_KEYS = GRADE_NAMES.map((_, i) => `g${i + 1}`);
const gradeLabel = (k) => { const n = parseInt(String(k).slice(1), 10); return GRADE_NAMES[n - 1] ? `الصف ${GRADE_NAMES[n - 1]}` : "—"; };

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
  data: {}, loaded: {}, errors: {}, unsubsData: [], unsubMe: null,
  mounted: null, bellOpen: false, bellSeenAtOpen: 0,
  q: { stuSearch: "", stuGrade: "", reqTab: "pending", taskFilter: "all", taskSearch: "", proofTab: "pending", proofSearch: "", actSearch: "" }
};
const imgCache = new Map();

/* ============================================================
   واجهة: Toasts / Modals
   ============================================================ */
function toast(msg, type = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  $("#toast-root").appendChild(el);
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

function reasonBox() {
  return new Promise((resolve) => {
    let result = null;
    openModal(`
      <h2>رفض الإثبات</h2>
      <p class="muted">اكتب سبب الرفض عشان الطالب يعرف يصلّح ويعيد الإرسال (اختياري).</p>
      <textarea id="rs-text" maxlength="200" placeholder="مثال: الصورة مش واضحة، صوّر الصفحة كاملة"></textarea>
      <div class="modal-actions">
        <button class="btn ghost" data-close>إلغاء</button>
        <button class="btn danger" id="rs-ok">رفض الإثبات</button>
      </div>`, {
      onMount: (el, close) => { $("#rs-ok", el).addEventListener("click", () => { result = $("#rs-text", el).value.trim(); close(); }); },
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
    "auth/operation-not-allowed": "تسجيل الدخول بالإيميل/الباسورد مش مفعّل في Firebase (Authentication ← Sign-in method).",
    "permission-denied": "الصلاحيات مرفوضة. غالباً قواعد الأمان لسه ما اتلصقتش أو الحساب مش معتمد.",
    "unavailable": "الاتصال بالخادم ضعيف. جرّب تاني.",
    "failed-precondition": "العملية ما اتنفذتش. حدّث الصفحة وجرّب تاني."
  };
  return map[c] || "حصلت مشكلة غير متوقعة. جرّب تاني.";
}

/* ============================================================
   الصور: ضغط في المتصفح (بدون Firebase Storage وبدون بطاقة دفع)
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

async function compressImage(file, { maxDim = 1280, quality = 0.72, maxChars = 600000, square = false } = {}) {
  if (!file || !/^image\//.test(file.type)) throw new AppError("اختار صورة من فضلك.");
  const img = await loadImage(file);
  let scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  let q = quality;
  for (let i = 0; i < 10; i++) {
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    if (square) {
      const side = Math.min(img.width, img.height);
      const out = Math.round(Math.min(maxDim, side));
      c.width = c.height = out;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out, out);
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
    } else {
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
    const out = c.toDataURL("image/jpeg", q);
    if (out.length <= maxChars) return out;
    if (q > 0.5) q -= 0.1; else { scale *= 0.8; maxDim = Math.round(maxDim * 0.8); }
  }
  throw new AppError("الصورة كبيرة قوي. جرّب صورة أصغر.");
}
const compressProof = (f) => compressImage(f, { maxDim: 1280, quality: 0.72, maxChars: 600000 });
const compressAvatar = (f) => compressImage(f, { maxDim: 160, quality: 0.82, maxChars: 40000, square: true });

async function getProofImage(id) {
  if (imgCache.has(id)) return imgCache.get(id);
  const s = await getDoc(doc(db, "proofImages", id));
  const data = s.exists() ? s.data().data : "";
  if (data) imgCache.set(id, data);
  return data;
}

function hydrateImages(root = document) {
  $$("img[data-pimg]", root).forEach(async (img) => {
    if (img.getAttribute("src") || img._loading) return;
    img._loading = true;
    try {
      const d = await getProofImage(img.dataset.pimg);
      if (d) img.src = d;
      else img.replaceWith(Object.assign(document.createElement("div"), { className: "proof-ph", innerHTML: icon("image") + " لا توجد صورة" }));
    } catch (e) {
      console.error(e);
      img.replaceWith(Object.assign(document.createElement("div"), { className: "proof-ph", textContent: "تعذّر تحميل الصورة" }));
    }
  });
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
const BADGES = {
  pending: ["بانتظار المراجعة", "warn", "clock"], approved: ["مقبول", "ok", "check"], rejected: ["مرفوض", "bad", "x"],
  open: ["متاحة", "info", "zap"], closed: ["مغلقة", "muted", "x"]
};
const badge = (k) => { const b = BADGES[k]; return b ? `<span class="badge ${b[1]}">${icon(b[2])} ${b[0]}</span>` : ""; };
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
    toast("تعذّر تحميل بعض البيانات. اتأكد إن قواعد الأمان اتلصقت صح في Firebase.", "bad");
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
  S.unsubsData = []; S.data = {}; S.loaded = {}; S.errors = {}; S._errToasted = false; S.mounted = null;
}

function startData() {
  stopData();
  const uid = S.user.uid;
  const col = (n) => collection(db, n);
  if (S.mode === "admin") {
    sub("users", [col("users")]);
    sub("notes", [query(col("notes"), orderBy("createdAt", "desc"))]);
    sub("activity", [query(col("activity"), orderBy("createdAt", "desc"), limit(200))]);
    sub("leaderboard", [col("leaderboard")]);
    sub("curriculum", [col("curriculum")]);
    sub("challenges", [col("challenges")]);
  } else {
    const tokens = ["all", S.me.gradeKey, `u:${uid}`];
    sub("notes", tokens.map((t) => query(col("notes"), where("audience", "array-contains", t))));
    sub("notifications", [query(col("notifications"), where("uid", "==", uid))]);
    sub("activity", [query(col("activity"), where("uid", "==", uid))]);
    sub("leaderboard", [col("leaderboard")]);
    sub("curriculum", [query(col("curriculum"), where("grade", "==", S.me.gradeKey))]);
    sub("challenges", [col("challenges")]);
    // بيانات الطالب الخاصة (المرحلة 1)
    ["quizResults", "studyTasks", "lessonSchedules", "timetables", "exams", "calendarEvents", "studySessions", "pointsHistory", "pointsDaily"]
      .forEach((c) => sub(c, [query(col(c), where("uid", "==", uid))]));
    getDoc(doc(db, "settings", "points")).then((s) => { S.settings = s.exists() ? s.data() : {}; scheduleRender(); }).catch(() => { S.settings = {}; });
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
    ["home", "الرئيسية", "home"], ["subjects", "موادي ودروسي", "file"], ["planner", "المهام اليومية", "check-circle"], ["focus", "وضع التركيز", "clock"],
    ["schedule", "مواعيد الدروس", "calendar"], ["timetable", "جدول المذاكرة", "list"], ["calendar", "تقويمي", "calendar"],
    ["exams", "الامتحانات", "file"], ["stats", "الإحصائيات", "activity"], ["achievements", "الإنجازات", "star"],
    ["challenges", "التحديات والمكافآت", "award"], ["leaderboard", "المتصدرين", "award"], ["notes", "ملاحظات الأدمن", "file"], ["activity", "سجل نشاطي", "activity"],
    ["settings", "الإعدادات", "user"]
  ],
  admin: [
    ["home", "لوحة التحكم", "grid"], ["requests", "طلبات التسجيل", "user-plus"], ["students", "الطلاب", "users"], ["curriculum", "المناهج والكتب", "file"], ["challenges", "التحديات", "award"],
    ["notes", "ملاحظات الأدمن", "file"], ["leaderboard", "المتصدرين", "award"], ["activity", "سجل النشاط", "activity"]
  ]
};

function startApp() {
  S.appStarted = true;
  const saved = localStorage.getItem(`sb_mode_${S.user.uid}`);
  S.mode = S.isAdmin ? (saved === "student" ? "student" : "admin") : "student";
  S.q = { stuSearch: "", stuGrade: "", reqTab: "pending", taskFilter: "all", taskSearch: "", proofTab: "pending", proofSearch: "", actSearch: "" };
  showScreen("app");
  startData();
  renderChrome();
  route();
}

function setMode(m) {
  if (!S.isAdmin || S.mode === m) return;
  S.mode = m;
  localStorage.setItem(`sb_mode_${S.user.uid}`, m);
  S.q = { stuSearch: "", stuGrade: "", reqTab: "pending", taskFilter: "all", taskSearch: "", proofTab: "pending", proofSearch: "", actSearch: "" };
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
function pendingProofs() { return (S.data.proofs || []).filter((p) => p.status === "pending"); }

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

  const badges = admin ? { requests: pendingUsers().length, proofs: pendingProofs().length } : {};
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

/* ---------- الإشعارات ---------- */
const NOTIF_ICON = { account_approved: "check-circle", proof_approved: "check-circle", proof_rejected: "x", points_added: "star", note: "file", task: "list" };

function bellItems() {
  if (S.mode === "admin") {
    const items = [];
    const pu = pendingUsers().length, pp = pendingProofs().length;
    if (pu) items.push({ ic: "user-plus", text: `${pu} طلب تسجيل جديد بانتظار الموافقة`, go: "requests", unread: true });
    if (pp) items.push({ ic: "upload", text: `${pp} إثبات بانتظار المراجعة`, go: "proofs", unread: true });
    return items;
  }
  const base = Math.max(ms(S.me.approvedAt), ms(S.me.createdAt));
  const seen = S.bellOpen ? S.bellSeenAtOpen : ms(S.me.notifSeenAt);
  const items = [];
  (S.data.notifications || []).forEach((n) => items.push({ ic: NOTIF_ICON[n.type] || "bell", text: n.text, t: ms(n.createdAt), go: "home" }));
  (S.data.notes || []).filter((n) => ms(n.createdAt) > base)
    .forEach((n) => items.push({ ic: "file", text: "ملاحظة جديدة من الأدمن", t: ms(n.createdAt), go: "notes" }));
  items.sort((a, b) => b.t - a.t);
  const list = items.slice(0, 30).map((i) => ({ ...i, unread: i.t > seen }));
  // تذكيرات (امتحانات قريبة، مهام متأخرة، مذاكرة اليوم) من features.js
  let extra = [];
  try { extra = S.extraBell ? S.extraBell() : []; } catch (e) { console.error(e); }
  return [...extra, ...list];
}
function safeBellItems() { try { return bellItems(); } catch (e) { console.error(e); return []; } }

function renderBellBadge() {
  const n = S.bellOpen ? 0 : safeBellItems().filter((i) => i.unread).length;
  const b = $("#bell-badge");
  b.hidden = !n; b.textContent = n > 9 ? "9+" : n;
}

function renderBellPop() {
  const items = safeBellItems();
  $("#pop-bell").innerHTML = `
    <div class="pop-head">الإشعارات</div>
    ${items.length ? `<div class="pop-list">${items.map((i) => `
      <a class="pop-item ${i.unread ? "unread" : ""}" href="#/${i.go}">
        <span class="act-ic">${icon(i.ic)}</span>
        <span>${esc(i.text)}${i.t ? `<span class="when">${fmtDate(i.t)}</span>` : ""}</span>
      </a>`).join("")}</div>`
    : `<div class="caught-up">${icon("check-circle")}<b>You're all caught up!</b><span>لا توجد إشعارات جديدة</span></div>`}`;
}

function toggleBell() {
  const pop = $("#pop-bell");
  if (!pop.hidden) { closePopovers(); renderChrome(); return; }
  closePopovers();
  S.bellOpen = true;
  S.bellSeenAtOpen = ms(S.me.notifSeenAt);
  pop.hidden = false;
  try { renderBellPop(); } catch (e) { console.error(e); pop.innerHTML = '<div class="pop-head">الإشعارات</div><div class="caught-up"><span>لا توجد إشعارات</span></div>'; }
  if (S.mode === "student" && safeBellItems().some((i) => i.unread)) {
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
  const wasHidden = pop.hidden;
  closePopovers();
  if (wasHidden) { pop.hidden = false; try { renderProfilePop(); } catch (e) { console.error(e); } }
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
    const hasLb = (S.data.leaderboard || []).some((x) => x.id === uid);
    if (hasLb) b.update(doc(db, "leaderboard", uid), lb);
    else if (S.isAdmin) b.set(doc(db, "leaderboard", uid), { uid, name: upd.fullName || S.me.fullName, gradeKey: S.me.gradeKey || "g1", points: S.me.points || 0, photo: upd.photo !== undefined ? upd.photo : (S.me.photo || "") });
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
   سجل النشاط والإشعارات (كتابة)
   ============================================================ */
function logActivity(b, uid, userName, type, text) {
  b.set(doc(collection(db, "activity")), { uid, userName, type, text, createdAt: serverTimestamp() });
}
function notify(b, uid, type, text) {
  b.set(doc(collection(db, "notifications")), { uid, type, text, createdAt: serverTimestamp() });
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

async function approveProof(pid) {
  await runTransaction(db, async (tx) => {
    const pref = doc(db, "proofs", pid);
    const ps = await tx.get(pref);
    if (!ps.exists()) throw new AppError("الإثبات ده مش موجود.");
    const p = ps.data();
    if (p.status === "approved") throw new AppError("الإثبات ده اتقبل قبل كده، والنقاط ما بتتحسبش مرتين.");
    const uref = doc(db, "users", p.uid), lref = doc(db, "leaderboard", p.uid);
    const us = await tx.get(uref), ls = await tx.get(lref);
    if (!us.exists()) throw new AppError("حساب الطالب مش موجود.");
    const u = us.data();
    const pts = Number(p.points) || 0;
    tx.update(pref, { status: "approved", reviewedAt: serverTimestamp(), reviewedBy: S.user.uid, adminComment: "" });
    tx.update(uref, { points: increment(pts) });
    if (ls.exists()) tx.update(lref, { points: increment(pts) });
    else tx.set(lref, { uid: p.uid, name: u.fullName, gradeKey: u.gradeKey, points: (u.points || 0) + pts, photo: u.photo || "" });
    tx.set(doc(collection(db, "activity")), { uid: p.uid, userName: u.fullName, type: "proof_approved", text: `تمت الموافقة على إثبات "${p.taskTitle}"`, createdAt: serverTimestamp() });
    tx.set(doc(collection(db, "activity")), { uid: p.uid, userName: u.fullName, type: "points_added", text: `أُضيفت ${pts} نقطة (مهمة: ${p.taskTitle})`, createdAt: serverTimestamp() });
    tx.set(doc(collection(db, "notifications")), { uid: p.uid, type: "proof_approved", text: `تم قبول إثبات "${p.taskTitle}" وأُضيفت لك ${pts} نقطة 🎉`, createdAt: serverTimestamp() });
  });
}

async function rejectProof(pid, reason) {
  await runTransaction(db, async (tx) => {
    const pref = doc(db, "proofs", pid);
    const ps = await tx.get(pref);
    if (!ps.exists()) throw new AppError("الإثبات ده مش موجود.");
    const p = ps.data();
    if (p.status === "approved") throw new AppError("الإثبات ده اتقبل قبل كده وما ينفعش يتّرفض.");
    tx.update(pref, { status: "rejected", reviewedAt: serverTimestamp(), reviewedBy: S.user.uid, adminComment: reason || "" });
    tx.set(doc(collection(db, "activity")), { uid: p.uid, userName: p.studentName, type: "proof_rejected", text: `تم رفض إثبات "${p.taskTitle}"${reason ? ` — ${reason}` : ""}`, createdAt: serverTimestamp() });
    tx.set(doc(collection(db, "notifications")), { uid: p.uid, type: "proof_rejected", text: `تم رفض إثبات "${p.taskTitle}"${reason ? `: ${reason}` : ""}. تقدر تعيد الإرسال.`, createdAt: serverTimestamp() });
  });
}

/* ============================================================
   عمليات الطالب
   ============================================================ */
async function submitProof(task, dataUrl) {
  const uid = S.user.uid, pid = `${task.id}_${uid}`;
  const existing = (S.data.proofs || []).find((p) => p.id === pid);
  if (existing && existing.status !== "rejected") throw new AppError("أنت بعتّ إثبات للمهمة دي قبل كده.");
  const b = writeBatch(db);
  b.set(doc(db, "proofImages", pid), { uid, data: dataUrl });
  if (existing) b.update(doc(db, "proofs", pid), { status: "pending", submittedAt: serverTimestamp() });
  else b.set(doc(db, "proofs", pid), {
    uid, studentName: S.me.fullName, gradeKey: S.me.gradeKey, taskId: task.id, taskTitle: task.title,
    points: task.points, status: "pending", submittedAt: serverTimestamp()
  });
  b.set(doc(collection(db, "activity")), { uid, userName: S.me.fullName, type: "proof_submitted", text: `أرسل إثبات مهمة "${task.title}"`, createdAt: serverTimestamp() });
  await b.commit();
  imgCache.set(pid, dataUrl);
}

function submitProofModal(taskId) {
  const task = (S.data.tasks || []).find((t) => t.id === taskId);
  if (!task) return;
  let dataUrl = null;
  openModal(`
    <h2>إرسال إثبات</h2>
    <p><b>${esc(task.title)}</b> <span class="pts">+${task.points}</span></p>
    <p class="muted small">صوّر شغلك أو اختار صورة من المعرض. لازم الصورة تكون واضحة عشان الأدمن يقدر يراجعها.</p>
    <div class="pick-row">
      <button class="btn soft" data-act="pick" data-target="pf-camera">${icon("camera")} الكاميرا</button>
      <button class="btn soft" data-act="pick" data-target="pf-gallery">${icon("image")} المعرض</button>
    </div>
    <input type="file" id="pf-camera" accept="image/*" capture="environment" hidden>
    <input type="file" id="pf-gallery" accept="image/*" hidden>
    <div class="preview" id="pf-preview"></div>
    <div class="modal-actions">
      <button class="btn ghost" data-close>إلغاء</button>
      <button class="btn primary" id="pf-send" disabled>${icon("upload")} إرسال الإثبات</button>
    </div>`, {
    noFocus: true,
    onMount: (el, close) => {
      const onFile = async (ev) => {
        const f = ev.target.files[0]; ev.target.value = "";
        if (!f) return;
        const prev = $("#pf-preview", el);
        prev.innerHTML = `<div class="loading" style="padding:20px"><div class="spinner"></div><span>بنجهّز الصورة…</span></div>`;
        $("#pf-send", el).disabled = true;
        try {
          dataUrl = await compressProof(f);
          prev.innerHTML = `<img src="${dataUrl}" alt="معاينة الصورة">`;
          $("#pf-send", el).disabled = false;
        } catch (e) { dataUrl = null; prev.innerHTML = ""; toast(friendly(e), "bad"); }
      };
      $("#pf-camera", el).addEventListener("change", onFile);
      $("#pf-gallery", el).addEventListener("change", onFile);
      $("#pf-send", el).addEventListener("click", (ev) => run(ev.currentTarget, async () => {
        if (!dataUrl) throw new AppError("اختار صورة الأول.");
        await submitProof(task, dataUrl);
        close();
      }, "اتبعت الإثبات وبانتظار مراجعة الأدمن"));
    }
  });
}

/* ============================================================
   نماذج الأدمن: المهام والملاحظات
   ============================================================ */
function approvedStudents() { return (S.data.users || []).filter((u) => u.status === "approved").sort((a, b) => a.fullName.localeCompare(b.fullName, "ar")); }

function taskModal(taskId) {
  const t = taskId ? (S.data.tasks || []).find((x) => x.id === taskId) : null;
  const students = approvedStudents();
  const selected = new Set(t && t.audienceType === "selected" ? t.audience.filter((a) => a.startsWith("u:")).map((a) => a.slice(2)) : []);
  const type = t ? t.audienceType : "all";
  openModal(`
    <h2>${t ? "تعديل المهمة" : "مهمة جديدة"}</h2>
    <label class="field"><span>عنوان المهمة</span><input id="tk-title" maxlength="100" value="${esc(t ? t.title : "")}" placeholder="مثال: حل تمارين الوحدة الثالثة"></label>
    <label class="field"><span>وصف المهمة</span><textarea id="tk-desc" maxlength="1000" placeholder="اكتب تفاصيل المطلوب…">${esc(t ? t.description : "")}</textarea></label>
    <div class="two-col">
      <label class="field"><span>عدد النقاط</span><input id="tk-points" type="number" min="1" max="1000" step="1" value="${t ? t.points : 10}"></label>
      <label class="field"><span>موعد التسليم (اختياري)</span><input id="tk-due" type="date" value="${esc(t ? t.dueDate || "" : "")}"></label>
    </div>
    <div class="field"><span>تظهر المهمة لـ</span>
      <div class="radio-row">
        <label><input type="radio" name="tk-aud" value="all" ${type === "all" ? "checked" : ""}> كل الطلاب</label>
        <label><input type="radio" name="tk-aud" value="grade" ${type === "grade" ? "checked" : ""}> صف معيّن</label>
        <label><input type="radio" name="tk-aud" value="selected" ${type === "selected" ? "checked" : ""}> طلاب محددين</label>
      </div>
    </div>
    <div id="tk-grade-box" ${type === "grade" ? "" : "hidden"}>
      <label class="field"><span>الصف</span><select id="tk-grade">${GRADE_KEYS.map((k) => `<option value="${k}" ${t && t.grade === k ? "selected" : ""}>${gradeLabel(k)}</option>`).join("")}</select></label>
    </div>
    <div id="tk-sel-box" ${type === "selected" ? "" : "hidden"}>
      <div class="search" style="margin-bottom:8px">${icon("search")}<input id="tk-find" placeholder="ابحث عن طالب…"></div>
      <div class="picker" id="tk-picker"></div>
      <p class="muted small" id="tk-count"></p>
    </div>
    ${t ? `<label class="field"><span>حالة المهمة</span><select id="tk-status"><option value="active" ${t.status === "active" ? "selected" : ""}>نشطة (الطلاب يقدروا يرسلوا إثبات)</option><option value="closed" ${t.status === "closed" ? "selected" : ""}>مغلقة</option></select></label>` : ""}
    <p class="form-error" id="tk-error"></p>
    <div class="modal-actions">
      <button class="btn ghost" data-close>إلغاء</button>
      <button class="btn primary" id="tk-save">${t ? "حفظ التعديلات" : "إنشاء المهمة"}</button>
    </div>`, {
    cls: "wide",
    onMount: (el, close) => {
      const drawPicker = () => {
        const f = $("#tk-find", el).value.trim().toLowerCase();
        const list = students.filter((s) => !f || s.fullName.toLowerCase().includes(f) || s.username.includes(f));
        $("#tk-picker", el).innerHTML = list.length ? list.map((s) => `
          <label><input type="checkbox" value="${s.id}" ${selected.has(s.id) ? "checked" : ""}> ${esc(s.fullName)} <span class="muted small" dir="ltr">@${esc(s.username)} · ${gradeLabel(s.gradeKey)}</span></label>`).join("")
          : `<p class="muted small" style="padding:8px">لا يوجد طلاب.</p>`;
        $("#tk-count", el).textContent = `تم اختيار ${selected.size} طالب`;
      };
      drawPicker();
      $("#tk-find", el).addEventListener("input", drawPicker);
      $("#tk-picker", el).addEventListener("change", (e) => {
        if (e.target.type !== "checkbox") return;
        e.target.checked ? selected.add(e.target.value) : selected.delete(e.target.value);
        $("#tk-count", el).textContent = `تم اختيار ${selected.size} طالب`;
      });
      $$("input[name=tk-aud]", el).forEach((r) => r.addEventListener("change", () => {
        const v = $("input[name=tk-aud]:checked", el).value;
        $("#tk-grade-box", el).hidden = v !== "grade"; $("#tk-sel-box", el).hidden = v !== "selected";
      }));
      $("#tk-save", el).addEventListener("click", (ev) => {
        const err = $("#tk-error", el); err.textContent = "";
        const title = $("#tk-title", el).value.trim(), desc = $("#tk-desc", el).value.trim();
        const points = parseInt($("#tk-points", el).value, 10), due = $("#tk-due", el).value;
        const aud = $("input[name=tk-aud]:checked", el).value;
        if (title.length < 2) { err.textContent = "اكتب عنوان للمهمة."; return; }
        if (!(points >= 1 && points <= 1000)) { err.textContent = "النقاط لازم تكون من 1 إلى 1000."; return; }
        let audience, label, grade = "", usernames = [];
        if (aud === "all") { audience = ["all"]; label = "كل الطلاب"; }
        else if (aud === "grade") { grade = $("#tk-grade", el).value; audience = [grade]; label = gradeLabel(grade); }
        else {
          if (!selected.size) { err.textContent = "اختار طالب واحد على الأقل."; return; }
          const picked = students.filter((s) => selected.has(s.id));
          audience = picked.map((s) => `u:${s.id}`); usernames = picked.map((s) => s.username);
          label = picked.length <= 3 ? picked.map((s) => s.fullName).join("، ") : `${picked.length} طلاب محددين`;
        }
        const status = t ? $("#tk-status", el).value : "active";
        run(ev.currentTarget, async () => {
          const b = writeBatch(db);
          const fields = { title, description: desc, points, audienceType: aud, audience, audienceLabel: label, grade, usernames, dueDate: due || "", status, updatedAt: serverTimestamp() };
          if (t) {
            b.update(doc(db, "tasks", t.id), fields);
            logActivity(b, S.user.uid, S.me.fullName, "task_updated", `عدّل المهمة "${title}"`);
          } else {
            const ref = doc(collection(db, "tasks"));
            b.set(ref, { ...fields, createdAt: serverTimestamp(), createdBy: S.user.uid });
            logActivity(b, S.user.uid, S.me.fullName, "task_created", `أنشأ مهمة جديدة "${title}" (${points} نقطة)`);
          }
          await b.commit();
          close();
        }, t ? "تم حفظ التعديلات" : "تم إنشاء المهمة");
      });
    }
  });
}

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
   صفحات الطالب
   ============================================================ */
const VIEWS = { student: {}, admin: {} };

function proofsByTask() { const m = {}; (S.data.proofs || []).forEach((p) => { m[p.taskId] = p; }); return m; }
function taskState(t, p) { return p ? p.status : t.status === "closed" ? "closed" : "open"; }
function leaderboardSorted() { return [...(S.data.leaderboard || [])].sort((a, b) => (b.points || 0) - (a.points || 0) || String(a.name).localeCompare(String(b.name), "ar")); }

function taskCard(t) {
  const p = t.proof, st = t.state;
  const due = t.dueDate ? `<span class="${t.dueDate < todayStr() && st === "open" ? "late" : ""}">${icon("calendar")} التسليم: ${fmtDay(t.dueDate)}${t.dueDate < todayStr() && st === "open" ? " (متأخرة)" : ""}</span>` : "";
  let action = "";
  if (st === "open") action = `<button class="btn primary sm" data-act="submit-proof" data-id="${t.id}">${icon("camera")} إرسال الإثبات</button>`;
  else if (st === "rejected") action = `<button class="btn primary sm" data-act="submit-proof" data-id="${t.id}">${icon("repeat")} إعادة الإرسال</button>`;
  else if (st === "approved") action = `<span class="badge ok">${icon("star")} حصلت على ${p.points} نقطة</span>`;
  return `
    <article class="card task">
      <div class="task-head"><h3>${esc(t.title)}</h3><span class="pts">+${t.points}</span></div>
      ${t.description ? `<p class="desc">${esc(t.description)}</p>` : ""}
      <div class="meta">${due}<span>${icon("users")} ${esc(t.audienceLabel || "")}</span></div>
      ${st === "rejected" && p.adminComment ? `<div class="reason">سبب الرفض: ${esc(p.adminComment)}</div>` : ""}
      <div class="task-foot">${badge(st)}${action}</div>
    </article>`;
}

function studentTaskList() {
  const pm = proofsByTask();
  return (S.data.tasks || []).map((t) => ({ ...t, proof: pm[t.id] || null, state: taskState(t, pm[t.id]) }));
}

VIEWS.student.home = {
  needs: ["tasks", "proofs", "leaderboard"],
  render() {
    const tasks = studentTaskList();
    const open = tasks.filter((t) => t.state === "open" || t.state === "rejected");
    const lb = leaderboardSorted();
    const rank = lb.findIndex((x) => x.id === S.user.uid) + 1;
    const pending = (S.data.proofs || []).filter((p) => p.status === "pending").length;
    const notes = [...(S.data.notes || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, 2);
    open.sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || ms(b.createdAt) - ms(a.createdAt));
    return `
      <div class="card hero-card">
        ${avatar(S.me.photo, S.me.fullName, 64)}
        <div><h2>أهلاً يا ${esc(firstName(S.me.fullName))} 👋</h2><p>${gradeLabel(S.me.gradeKey)} — خلّينا نكسب نقاط النهارده!</p></div>
        <div class="big-pts"><b>${S.me.points || 0}</b>نقطة</div>
      </div>
      <div class="grid stats">
        ${statBox("award", rank ? `#${rank}` : "—", "ترتيبك في المتصدرين")}
        ${statBox("list", open.length, "مهام متاحة", "warn")}
        ${statBox("clock", pending, "بانتظار المراجعة")}
        ${statBox("check-circle", (S.data.proofs || []).filter((p) => p.status === "approved").length, "إثباتات مقبولة", "ok")}
      </div>
      <div class="section-title"><span>مهام محتاجة تنفيذ</span><a href="#/tasks" class="small">عرض الكل</a></div>
      ${open.length ? `<div class="grid cards">${open.slice(0, 4).map(taskCard).join("")}</div>` : emptyBox("check-circle", "مفيش مهام متاحة دلوقتي", "كل حاجة خلصت. استنى مهام جديدة من الأدمن.")}
      ${notes.length ? `<div class="section-title"><span>آخر ملاحظات الأدمن</span><a href="#/notes" class="small">عرض الكل</a></div><div class="list">${notes.map(noteCard).join("")}</div>` : ""}`;
  }
};

function taskFilterList() {
  let list = studentTaskList();
  const f = S.q.taskFilter, q = S.q.taskSearch.trim().toLowerCase();
  if (f === "todo") list = list.filter((t) => t.state === "open" || t.state === "rejected");
  else if (f !== "all") list = list.filter((t) => t.state === f);
  if (q) list = list.filter((t) => t.title.toLowerCase().includes(q) || (t.description || "").toLowerCase().includes(q));
  const rank = { open: 0, rejected: 0, pending: 1, approved: 2, closed: 3 };
  return list.sort((a, b) => rank[a.state] - rank[b.state] || ms(b.createdAt) - ms(a.createdAt));
}

VIEWS.student.tasks = {
  needs: ["tasks", "proofs"],
  render() {
    const all = studentTaskList();
    const cnt = (f) => f === "all" ? all.length : f === "todo" ? all.filter((t) => t.state === "open" || t.state === "rejected").length : all.filter((t) => t.state === f).length;
    const chips = [["all", "الكل"], ["todo", "محتاجة تنفيذ"], ["pending", "قيد المراجعة"], ["approved", "مقبولة"], ["closed", "مغلقة"]];
    return `
      ${pageHead("مهامي", "المهام المخصصة ليك فقط")}
      <div class="chips">${chips.map(([k, l]) => `<button class="chip ${S.q.taskFilter === k ? "active" : ""}" data-act="chip" data-key="taskFilter" data-val="${k}">${l}<span class="n">${cnt(k)}</span></button>`).join("")}</div>
      <div class="toolbar"><div class="search">${icon("search")}<input data-filter="taskSearch" value="${esc(S.q.taskSearch)}" placeholder="ابحث في المهام…"></div></div>
      <div id="list">${this.list()}</div>`;
  },
  list() {
    const l = taskFilterList();
    return l.length ? `<div class="grid cards">${l.map(taskCard).join("")}</div>` : emptyBox("list", "مفيش مهام هنا", "جرّب تغيّر الفلتر أو البحث.");
  },
  update() { $("#list").innerHTML = this.list(); }
};

VIEWS.student.proofs = {
  needs: ["proofs"],
  render() {
    const list = [...(S.data.proofs || [])].sort((a, b) => ms(b.submittedAt) - ms(a.submittedAt));
    return `
      ${pageHead("إثباتاتي", "حالة كل إثبات بعتّه")}
      ${list.length ? `<div class="list">${list.map((p) => `
        <div class="row">
          <span class="act-ic ${p.status === "approved" ? "ok" : p.status === "rejected" ? "bad" : "warn"}">${icon(BADGES[p.status][2])}</span>
          <div class="grow"><div class="title">${esc(p.taskTitle)}</div>
            <div class="sub">${fmtDate(p.submittedAt)} · ${p.points} نقطة</div>
            ${p.status === "rejected" && p.adminComment ? `<div class="reason" style="margin:6px 0 0">سبب الرفض: ${esc(p.adminComment)}</div>` : ""}</div>
          ${badge(p.status)}
          <button class="btn ghost sm" data-act="view-proof" data-id="${p.id}">${icon("image")} عرض</button>
        </div>`).join("")}</div>` : emptyBox("upload", "لسه ما بعتّش أي إثبات", "ابدأ من صفحة المهام.")}`;
  }
};

VIEWS.student.leaderboard = {
  needs: ["leaderboard", "proofs"],
  render() { return leaderboardHtml(true); }
};

function leaderboardHtml(showMine) {
  const lb = leaderboardSorted();
  const medals = ["🥇", "🥈", "🥉"];
  const top = lb.slice(0, 3);
  const mine = showMine ? (S.data.proofs || []).filter((p) => p.status === "approved").sort((a, b) => ms(b.reviewedAt) - ms(a.reviewedAt)) : [];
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
      </div>`).join("")}</div>` : emptyBox("award", "اللوحة فاضية لسه", "أول ما الطلاب يكسبوا نقاط هتظهر هنا.")}
    ${showMine ? `
      <div class="section-title"><span>المهام اللي كسبت منها نقاط</span><span class="badge info">${S.me.points || 0} نقطة</span></div>
      ${mine.length ? `<div class="list">${mine.map((p) => `<div class="row"><span class="act-ic ok">${icon("star")}</span><div class="grow"><div class="title">${esc(p.taskTitle)}</div><div class="sub">${fmtDate(p.reviewedAt)}</div></div><span class="pts-num">+${p.points}</span></div>`).join("")}</div>` : `<p class="muted">لسه ما كسبتش نقاط. نفّذ مهمة وابعت إثباتها.</p>`}` : ""}`;
}

function noteCard(n) {
  return `<article class="card note"><div class="row" style="border:0;padding:0;background:none"><div class="grow"><b>${icon("shield")} ${esc(n.authorName || "الأدمن")}</b> <span class="muted small">· ${fmtDate(n.createdAt)}</span></div><span class="badge info">${esc(n.audienceLabel || "")}</span></div><p>${esc(n.text)}</p></article>`;
}

VIEWS.student.notes = {
  needs: ["notes"],
  render() {
    const list = [...(S.data.notes || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
    return `${pageHead("ملاحظات الأدمن", "رسائل موجّهة ليك")}${list.length ? `<div class="list">${list.map(noteCard).join("")}</div>` : emptyBox("file", "مفيش ملاحظات لحد دلوقتي")}`;
  }
};

const ACT_ICONS = {
  signup: ["user-plus", ""], account_approved: ["check-circle", "ok"], account_rejected: ["x", "bad"], task_created: ["plus", ""],
  task_updated: ["edit", ""], task_deleted: ["trash", "bad"], proof_submitted: ["upload", "warn"], proof_approved: ["check-circle", "ok"],
  proof_rejected: ["x", "bad"], points_added: ["star", "ok"], note_created: ["file", ""], note_deleted: ["trash", "bad"]
};
function activityRows(list, withName) {
  return list.length ? `<div class="list">${list.map((a) => {
    const [ic, cls] = ACT_ICONS[a.type] || ["activity", ""];
    return `<div class="row"><span class="act-ic ${cls}">${icon(ic)}</span><div class="grow"><div class="title">${withName && a.userName ? `<b>${esc(a.userName)}</b> — ` : ""}${esc(a.text)}</div><div class="sub">${fmtDate(a.createdAt)}</div></div></div>`;
  }).join("")}</div>` : emptyBox("activity", "مفيش نشاط لسه");
}

// أفعال الأدمن (بتتسجل باسمه) ما تظهرش في "سجل نشاطي" حتى لو دخل بوضع الطالب
const ADMIN_ONLY_TYPES = new Set(["note_created", "note_deleted", "task_created", "task_updated", "task_deleted"]);
VIEWS.student.activity = {
  needs: ["activity"],
  render() { return `${pageHead("سجل نشاطي", "كل اللي حصل في حسابك")}${activityRows([...(S.data.activity || [])].filter((a) => !ADMIN_ONLY_TYPES.has(a.type)).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)), false)}`; }
};

/* ============================================================
   صفحات الأدمن
   ============================================================ */
VIEWS.admin.home = {
  needs: ["users", "activity", "leaderboard"],
  render() {
    const users = S.data.users || [];
    const approved = users.filter((u) => u.status === "approved");
    const totalPts = approved.reduce((s, u) => s + (u.points || 0), 0);
    const act = [...(S.data.activity || [])].sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, 8);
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
      <div class="actions" style="margin-bottom:6px">
        <a class="btn primary" href="#/requests">${icon("user-plus")} طلبات التسجيل</a>
        <a class="btn soft" href="#/students">${icon("users")} الطلاب</a>
        <button class="btn soft" data-act="note-new">${icon("file")} ملاحظة جديدة</button>
      </div>
      <div class="section-title"><span>آخر الأنشطة</span><a class="small" href="#/activity">عرض الكل</a></div>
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
    return `${pageHead("الطلاب", "الطلاب المعتمدين مقسّمين حسب الصف")}
      <div class="toolbar">
        <div class="search">${icon("search")}<input data-filter="stuSearch" value="${esc(S.q.stuSearch)}" placeholder="ابحث بالاسم أو اسم المستخدم…"></div>
        <select data-filter="stuGrade"><option value="">كل الصفوف</option>${GRADE_KEYS.map((k) => `<option value="${k}" ${S.q.stuGrade === k ? "selected" : ""}>${gradeLabel(k)}</option>`).join("")}</select>
      </div>
      <div id="list">${studentsHtml()}</div>`;
  },
  update() { $("#list").innerHTML = studentsHtml(); }
};

VIEWS.admin.tasks = {
  needs: ["tasks", "proofs"],
  render() {
    const pm = {};
    (S.data.proofs || []).forEach((p) => { (pm[p.taskId] = pm[p.taskId] || []).push(p); });
    const tasks = S.data.tasks || [];
    return `${pageHead("المهام", "أنشئ وعدّل وتابع المهام", `<button class="btn primary" data-act="task-new">${icon("plus")} مهمة جديدة</button>`)}
      ${tasks.length ? `<div class="grid cards">${tasks.map((t) => {
        const ps = pm[t.id] || [];
        return `<article class="card task">
          <div class="task-head"><h3>${esc(t.title)}</h3><span class="pts">+${t.points}</span></div>
          ${t.description ? `<p class="desc">${esc(t.description)}</p>` : ""}
          <div class="meta"><span>${icon("users")} ${esc(t.audienceLabel || "")}</span>${t.dueDate ? `<span>${icon("calendar")} ${fmtDay(t.dueDate)}</span>` : ""}${badge(t.status === "active" ? "open" : "closed")}</div>
          <div class="meta"><span>${icon("upload")} ${ps.length} إثبات</span><span>${icon("clock")} ${ps.filter((p) => p.status === "pending").length} قيد المراجعة</span><span>${icon("check")} ${ps.filter((p) => p.status === "approved").length} مقبول</span></div>
          <div class="task-foot"><div class="actions">
            <button class="btn soft sm" data-act="task-edit" data-id="${t.id}">${icon("edit")} تعديل</button>
            <button class="btn ghost sm" data-act="task-toggle" data-id="${t.id}">${t.status === "active" ? "إغلاق" : "إعادة فتح"}</button>
            <button class="btn danger-soft sm" data-act="task-delete" data-id="${t.id}">${icon("trash")} حذف</button>
          </div></div>
        </article>`;
      }).join("")}</div>` : emptyBox("list", "لسه ما فيش مهام", "اضغط «مهمة جديدة» عشان تبدأ.")}`;
  }
};

function proofsHtml() {
  const tab = S.q.proofTab, q = S.q.proofSearch.trim().toLowerCase();
  let list = (S.data.proofs || []).filter((p) => tab === "all" || p.status === tab);
  if (q) list = list.filter((p) => p.studentName.toLowerCase().includes(q) || p.taskTitle.toLowerCase().includes(q));
  list.sort((a, b) => ms(b.submittedAt) - ms(a.submittedAt));
  if (!list.length) return emptyBox("check-circle", tab === "pending" ? "مفيش إثباتات بانتظار المراجعة" : "مفيش إثباتات هنا");
  return `<div class="grid">${list.slice(0, 40).map((p) => `
    <article class="card proof-card">
      <img class="proof-img" data-pimg="${esc(p.id)}" data-act="img-open" data-id="${esc(p.id)}" alt="">
      <div style="display:grid;gap:6px;align-content:start">
        <div class="row" style="border:0;padding:0;background:none"><div class="grow"><div class="title">${esc(p.studentName)}</div><div class="sub">${gradeLabel(p.gradeKey)} · ${fmtDate(p.submittedAt)}</div></div>${badge(p.status)}</div>
        <div><b>${esc(p.taskTitle)}</b> <span class="pts">+${p.points}</span></div>
        ${p.status === "rejected" && p.adminComment ? `<div class="reason">سبب الرفض: ${esc(p.adminComment)}</div>` : ""}
        <div class="actions" style="margin-top:6px">
          ${p.status !== "approved" ? `<button class="btn success sm" data-act="proof-approve" data-id="${esc(p.id)}">${icon("check")} Approve</button>` : ""}
          ${p.status === "pending" ? `<button class="btn danger-soft sm" data-act="proof-reject" data-id="${esc(p.id)}">${icon("x")} Reject</button>` : ""}
        </div>
      </div>
    </article>`).join("")}</div>${list.length > 40 ? `<p class="muted center-text">بيتعرض أحدث 40 إثبات. استخدم البحث للوصول لغيرهم.</p>` : ""}`;
}

VIEWS.admin.proofs = {
  needs: ["proofs"],
  render() {
    const c = (s) => s === "all" ? (S.data.proofs || []).length : (S.data.proofs || []).filter((p) => p.status === s).length;
    const tabs = [["pending", "بانتظار المراجعة"], ["approved", "مقبولة"], ["rejected", "مرفوضة"], ["all", "الكل"]];
    return `${pageHead("مراجعة الإثباتات", "راجع صور إثبات الطلاب واقبلها أو ارفضها")}
      <div class="chips">${tabs.map(([k, l]) => `<button class="chip ${S.q.proofTab === k ? "active" : ""}" data-act="chip" data-key="proofTab" data-val="${k}">${l}<span class="n">${c(k)}</span></button>`).join("")}</div>
      <div class="toolbar"><div class="search">${icon("search")}<input data-filter="proofSearch" value="${esc(S.q.proofSearch)}" placeholder="ابحث باسم الطالب أو المهمة…"></div></div>
      <div id="list">${proofsHtml()}</div>`;
  },
  update() { $("#list").innerHTML = proofsHtml(); }
};

VIEWS.admin.notes = {
  needs: ["notes"],
  render() {
    const list = S.data.notes || [];
    return `${pageHead("ملاحظات الأدمن", "الملاحظات بتظهر للطلاب الموجّهة ليهم", `<button class="btn primary" data-act="note-new">${icon("plus")} ملاحظة جديدة</button>`)}
      ${list.length ? `<div class="list">${list.map((n) => `<article class="card note"><div class="row" style="border:0;padding:0;background:none"><div class="grow"><span class="muted small">${fmtDate(n.createdAt)}</span></div><span class="badge info">${icon("users")} ${esc(n.audienceLabel || "")}</span><button class="btn danger-soft sm" data-act="note-delete" data-id="${n.id}">${icon("trash")}</button></div><p>${esc(n.text)}</p></article>`).join("")}</div>` : emptyBox("file", "مفيش ملاحظات", "اكتب ملاحظة وهتظهر للطلاب المستهدفين.")}`;
  }
};

VIEWS.admin.leaderboard = {
  needs: ["leaderboard"],
  render() { return leaderboardHtml(false); }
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
    return `${pageHead("سجل النشاط", "آخر 200 حدث في الموقع")}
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
  if (force || S.mounted !== key) {
    const y = window.scrollY;
    view.innerHTML = loading ? pageHead(NAV[S.mode].find((n) => n[0] === S.view)[1]) + loadingBox() : errorBanner(def) + def.render();
    S.mounted = key;
    if (!force) window.scrollTo({ top: y });
  } else if (!loading) {
    const ae = document.activeElement;
    const typing = ae && view.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
    if (typing && def.update) def.update();
    else if (!typing) { const y = window.scrollY; view.innerHTML = errorBanner(def) + def.render(); window.scrollTo({ top: y }); }
  }
  hydrateImages(view);
}

function errorBanner(def) {
  const bad = (def.needs || []).filter((k) => S.errors[k]);
  return bad.length ? `<div class="banner">${icon("alert")} تعذّر تحميل بعض البيانات (${esc(bad.join("، "))}). غالباً قواعد الأمان في Firebase محتاجة تتلصق أو تتحدّث.</div>` : "";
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
   معالجة الأحداث (Event delegation)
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

  "submit-proof": (el) => submitProofModal(el.dataset.id),
  "view-proof": (el) => showImage(el.dataset.id),
  "img-open": (el) => showImage(el.dataset.id),

  "approve-user": (el) => run(el, () => approveUser(el.dataset.id), "تمت الموافقة على الحساب"),
  "reject-user": async (el) => { if (await confirmBox({ title: "رفض الحساب؟", text: "الطالب مش هيقدر يدخل الموقع.", ok: "رفض", danger: true })) run(el, () => rejectUser(el.dataset.id), "تم رفض الحساب"); },
  "note-to": (el) => noteModal(el.dataset.id),

  "task-new": () => taskModal(),
  "task-edit": (el) => taskModal(el.dataset.id),
  "task-toggle": (el) => {
    const t = (S.data.tasks || []).find((x) => x.id === el.dataset.id); if (!t) return;
    const next = t.status === "active" ? "closed" : "active";
    run(el, async () => {
      const b = writeBatch(db);
      b.update(doc(db, "tasks", t.id), { status: next, updatedAt: serverTimestamp() });
      logActivity(b, S.user.uid, S.me.fullName, "task_updated", `${next === "closed" ? "أغلق" : "أعاد فتح"} المهمة "${t.title}"`);
      await b.commit();
    }, next === "closed" ? "تم إغلاق المهمة" : "تم فتح المهمة");
  },
  "task-delete": async (el) => {
    const t = (S.data.tasks || []).find((x) => x.id === el.dataset.id); if (!t) return;
    if (!(await confirmBox({ title: "حذف المهمة؟", text: `هتتحذف "${t.title}" ومش هتظهر للطلاب. الإثباتات والنقاط اللي اتسجلت قبل كده هتفضل زي ما هي.`, ok: "حذف", danger: true }))) return;
    run(el, async () => {
      const b = writeBatch(db);
      b.delete(doc(db, "tasks", t.id));
      logActivity(b, S.user.uid, S.me.fullName, "task_deleted", `حذف المهمة "${t.title}"`);
      await b.commit();
    }, "تم حذف المهمة");
  },

  "proof-approve": (el) => run(el, () => approveProof(el.dataset.id), "تم قبول الإثبات وإضافة النقاط"),
  "proof-reject": async (el) => { const r = await reasonBox(); if (r !== null) run(el, () => rejectProof(el.dataset.id, r), "تم رفض الإثبات"); },

  "note-new": () => noteModal(),
  "note-delete": async (el) => {
    if (!(await confirmBox({ title: "حذف الملاحظة؟", text: "الملاحظة هتختفي من عند الطلاب.", ok: "حذف", danger: true }))) return;
    const nt = (S.data.notes || []).find((x) => x.id === el.dataset.id);
    run(el, async () => { const b = writeBatch(db); b.delete(doc(db, "notes", el.dataset.id)); logActivity(b, S.user.uid, S.me.fullName, "note_deleted", `حذف ملاحظة${nt ? ` موجّهة لـ ${nt.audienceLabel || ""}` : ""}`); await b.commit(); }, "تم حذف الملاحظة");
  }
};

async function showImage(id) {
  const { el } = openModal(`<div class="loading"><div class="spinner"></div></div>`, { cls: "lightbox", noFocus: true });
  try {
    const d = await getProofImage(id);
    const box = $(".modal", el);
    box.innerHTML = d ? `<img src="${d}" alt="صورة الإثبات">` : `<p style="color:#fff;text-align:center;padding:30px">لا توجد صورة.</p>`;
  } catch (e) { console.error(e); $(".modal", el).innerHTML = `<p style="color:#fff;text-align:center;padding:30px">تعذّر تحميل الصورة.</p>`; }
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el) {
    const fn = ACT[el.dataset.act];
    if (fn) { fn(el, e); return; }
  }
  const nav = e.target.closest("a[data-nav], a.pop-item");
  if (nav) { closePopovers(); closeMenu(); return; }
  if (!e.target.closest(".pop-wrap")) { if (!$("#pop-bell").hidden || !$("#pop-profile").hidden) { closePopovers(); renderChrome(); } }
});

document.addEventListener("input", (e) => {
  const key = e.target.dataset && e.target.dataset.filter;
  if (!key) return;
  S.q[key] = e.target.value;
  const def = currentDef();
  if (def && def.update) def.update();
  hydrateImages($("#view"));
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
    firstName, gradeLabel, fmtDate, db, scheduleRender, mountView, noteCard,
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
