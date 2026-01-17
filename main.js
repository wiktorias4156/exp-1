/* main.js (client) + Google Apps Script (server)
   =================================================
   You need TWO separate files:

   1) main.js  -> your website JavaScript (client)
   2) Code.gs  -> Google Apps Script (server web app)

   Notes:
   - SAVE_URL must end with /exec (NOT /execE)
   - SHEET_ID must be ONLY the id, not "spreadsheets/d/..."
*/

/* =========================
   (A) CLIENT: main.js
   ========================= */

window.addEventListener("error", (e) => console.error("JS error:", e.message));

/* ===== CONFIG ===== */
const SAVE_URL =
  "https://script.google.com/macros/s/AKfycbxscgIL2ufVlSRnSSF1QP4oDFJMtHgn4DCpAu9GA0XX1EsmahrWTzTKGnVbwcfJcH7E/exec"; // ✅ must end with /exec

const SAMPLE =
  (String(window.SAMPLE || "PL")).toUpperCase() === "MT" ? "MT" : "PL";

/* ===== MAP CONSTANTS ===== */
const EUROPE = [
  "FRA","BEL","LUX","DEU","CHE","ITA","ESP","GBR","IRL","NLD",
  "DNK","NOR","SWE","FIN","ISL",
  "AUT","CZE","SVK","POL","HUN","SVN","HRV",
  "BIH","SRB","MNE","MKD","ALB","GRC","BGR","ROU",
  "LTU","LVA","EST","BLR","UKR","MDA",
  "PRT","CYP","MLT",
  "RKS"
];

const COUNTRY_NAME = {
  FRA:"France", BEL:"Belgium", LUX:"Luxembourg", DEU:"Germany", CHE:"Switzerland",
  ITA:"Italy", ESP:"Spain", GBR:"United Kingdom", IRL:"Ireland", NLD:"Netherlands",
  DNK:"Denmark", NOR:"Norway", SWE:"Sweden", FIN:"Finland", ISL:"Iceland",
  AUT:"Austria", CZE:"Czechia", SVK:"Slovakia", POL:"Poland", HUN:"Hungary",
  SVN:"Slovenia", HRV:"Croatia", BIH:"Bosnia and Herzegovina", SRB:"Serbia",
  MNE:"Montenegro", MKD:"North Macedonia", ALB:"Albania", GRC:"Greece",
  BGR:"Bulgaria", ROU:"Romania", LTU:"Lithuania", LVA:"Latvia", EST:"Estonia",
  BLR:"Belarus", UKR:"Ukraine", MDA:"Moldova", PRT:"Portugal",
  CYP:"Cyprus", MLT:"Malta", RKS:"Kosovo"
};

const REGION_COLOR = { N:"#1039c1", S:"#d01212", E:"#eded35", W:"#35d40d", U:"#999" };
const DEFAULT_COLOR = "#c9c9c9";

/* ===== DOM ===== */
const slideConsent = document.getElementById("slideConsent");
const slidePos = document.getElementById("slidePos");
const slideNeg = document.getElementById("slideNeg");
const slideMapTop = document.getElementById("slideMapTop");
const allSlides = [slideConsent, slidePos, slideNeg, slideMapTop];

const progressBar = document.getElementById("progressBar");
const progressText = document.getElementById("progressText");

const ageEl = document.getElementById("age");
const genderEl = document.getElementById("gender");
const nationalityEl = document.getElementById("nationality");
const residenceEl = document.getElementById("residence");
const consentEl = document.getElementById("consent");
const consentNextBtn = document.getElementById("consentNext");
const consentError = document.getElementById("consentError");

const posTraitsGrid = document.getElementById("posTraitsGrid");
const negTraitsGrid = document.getElementById("negTraitsGrid");
const posBackBtn = document.getElementById("posBack");
const posNextBtn = document.getElementById("posNext");
const negBackBtn = document.getElementById("negBack");
const negNextBtn = document.getElementById("negNext");
const posError = document.getElementById("posError");
const negError = document.getElementById("negError");

const promptEl = document.getElementById("prompt");
const undoBtn = document.getElementById("undoBtn");
const mapWrap = document.getElementById("mapWrap");
const markerEl = document.getElementById("marker");
const mapDataEl = document.getElementById("mapData");
const contentEl = document.getElementById("content");

/* ===== PARTICIPANT ID ===== */
const startedAtISO = new Date().toISOString();
const participantId = getOrCreateParticipantId();

function getOrCreateParticipantId() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("pid");
  if (fromUrl) return fromUrl;

  const key = "euro_region_pid";
  const stored = localStorage.getItem(key);
  if (stored) return stored;

  const pid = (crypto.randomUUID ? crypto.randomUUID() : ("p_" + Math.random().toString(16).slice(2)));
  localStorage.setItem(key, pid);
  return pid;
}

/* ===== STUDY STATE ===== */
let currentSlideIndex = 0;
let traitPosStartMs = null;
let traitNegStartMs = null;

const study = {
  sample: SAMPLE,
  participantId,
  startedAt: startedAtISO,
  consent: { given: false, rtMs: null },
  demographics: { age: null, gender: "", nationality: "", residence: "" },
  traits: {
    target: (SAMPLE === "MT") ? "typical_maltese" : "typical_pole",
    positive: { items: [], rtMs: null },
    negative: { items: [], rtMs: null }
  },
  map: { order: EUROPE, responses: {}, rtMs: {} }
};

/* ===== SLIDES ===== */
function setSlide(i) {
  currentSlideIndex = i;
  allSlides.forEach((s, idx) => s?.classList.toggle("active", idx === i));
  if (contentEl) contentEl.style.display = (i === 3) ? "block" : "none";
  updateOverallProgress();
}

function updateOverallProgress() {
  let pct = 0;
  if (currentSlideIndex === 0) pct = 5;
  if (currentSlideIndex === 1) pct = 15;
  if (currentSlideIndex === 2) pct = 25;

  if (currentSlideIndex === 3) {
    const assigned = Object.keys(study.map.responses).length;
    const mapPct = Math.round(assigned / EUROPE.length * 75);
    pct = 25 + mapPct;
  }

  if (progressBar) progressBar.value = pct;
  if (progressText) progressText.textContent = `${pct}%`;
}

/* ===== TRAITS ===== */
function makeTraitInputs(container, prefix) {
  if (!container) return;
  container.innerHTML = "";
  for (let i = 1; i <= 8; i++) {
    const row = document.createElement("div");
    row.className = "traitRow";

    const n = document.createElement("div");
    n.className = "traitNum";
    n.textContent = `${i}.`;

    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Trait…";
    input.id = `${prefix}_${i}`;

    row.appendChild(n);
    row.appendChild(input);
    container.appendChild(row);
  }
}

function readTraits(prefix) {
  const items = [];
  for (let i = 1; i <= 8; i++) items.push((document.getElementById(`${prefix}_${i}`)?.value || "").trim());
  return items;
}

function allFilled(items) {
  return items.every(v => v.length > 0);
}

/* ===== CONSENT (age optional) ===== */
let consentStartMs = performance.now();

function validateConsent() {
  if (!consentEl?.checked) {
    consentError.textContent = "Please tick the consent box to continue.";
    consentError.style.display = "block";
    return false;
  }

  const rawAge = (ageEl?.value || "").trim();
  let age = null;

  if (rawAge !== "") {
    const n = Number(rawAge);
    if (!Number.isFinite(n) || n < 18 || n > 120) {
      consentError.textContent = "If you enter age, it must be 18–120.";
      consentError.style.display = "block";
      return false;
    }
    age = n;
  }

  consentError.style.display = "none";

  study.consent.given = true;
  study.consent.rtMs = Math.round(performance.now() - consentStartMs);

  study.demographics.age = age;
  study.demographics.gender = genderEl?.value || "";
  study.demographics.nationality = (nationalityEl?.value || "").trim();
  study.demographics.residence = (residenceEl?.value || "").trim();
  return true;
}

/* ===== MAP TASK ===== */
let svg = null;
let currentISO3 = null;
let trialStartMs = null;
const historyStack = [];

async function loadSVG() {
  const res = await fetch("./Blank_map_of_Europe_cropped.svg");
  if (!res.ok) throw new Error(`SVG fetch failed: ${res.status} ${res.statusText}`);
  const text = await res.text();
  mapWrap.insertAdjacentHTML("afterbegin", text);

  const svgEl = mapWrap.querySelector("svg");
  if (!svgEl) throw new Error("SVG inserted but <svg> not found.");
  svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return svgEl;
}

function paintCountry(code, region) {
  const g = svg.querySelector(`#g${code}`);
  if (!g) return;
  const color = region ? (REGION_COLOR[region] || DEFAULT_COLOR) : DEFAULT_COLOR;
  g.querySelectorAll("path").forEach(p => p.style.fill = color);
}

function pickNextUnassigned() {
  return EUROPE.find(c => !(c in study.map.responses)) || null;
}

function setPrompt() {
  if (!currentISO3) return;
  promptEl.innerHTML = `Where does <strong>${COUNTRY_NAME[currentISO3]}</strong> belong?`;
}

function positionMarkerOnCountry(code) {
  const g = svg.querySelector(`#g${code}`);
  if (!g) { markerEl.style.display = "none"; return; }

  const paths = [...g.querySelectorAll("path")];
  let bestRect = null, bestArea = -1;

  for (const p of paths) {
    const r = p.getBoundingClientRect();
    const area = r.width * r.height;
    if (area > bestArea) { bestArea = area; bestRect = r; }
  }
  if (!bestRect) return;

  const wrap = mapWrap.getBoundingClientRect();
  markerEl.style.left = `${bestRect.left + bestRect.width/2 - wrap.left}px`;
  markerEl.style.top  = `${bestRect.top  + bestRect.height/2 - wrap.top}px`;
  markerEl.style.display = "block";
}

function goNext() {
  currentISO3 = pickNextUnassigned();
  if (!currentISO3) { finishTask(); return; }

  setPrompt();
  updateOverallProgress();

  trialStartMs = performance.now();
  requestAnimationFrame(() => positionMarkerOnCountry(currentISO3));
}

function assign(region) {
  const rt = trialStartMs == null ? null : Math.round(performance.now() - trialStartMs);

  historyStack.push({
    code: currentISO3,
    prev: study.map.responses[currentISO3] ?? null,
    prevRt: study.map.rtMs[currentISO3] ?? null
  });

  study.map.responses[currentISO3] = region;
  study.map.rtMs[currentISO3] = rt;

  paintCountry(currentISO3, region);
  goNext();
}

function undo() {
  const last = historyStack.pop();
  if (!last) return;

  if (last.prev === null) {
    delete study.map.responses[last.code];
    delete study.map.rtMs[last.code];
    paintCountry(last.code, null);
  } else {
    study.map.responses[last.code] = last.prev;
    study.map.rtMs[last.code] = last.prevRt;
    paintCountry(last.code, last.prev);
  }

  currentISO3 = last.code;
  setPrompt();
  updateOverallProgress();

  trialStartMs = performance.now();
  requestAnimationFrame(() => positionMarkerOnCountry(currentISO3));
}

/* ===== SAVE (beacon + fetch fallback) ===== */
/* ===== SAVE (beacon + fetch) ===== */
function sendPayload(payload) {
  try {
    const body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
      return navigator.sendBeacon(SAVE_URL, blob); // true means queued
    }
  } catch (e) {}
  return false;
}

async function saveAutomatically() {
  const payload = { ...study, finishedAt: new Date().toISOString() };
  if (mapDataEl) mapDataEl.value = JSON.stringify(payload);

  // 1) queue beacon (nice-to-have)
  const beaconQueued = sendPayload(payload);

  // 2) always do a real POST too (most reliable)
  const res = await fetch(SAVE_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  });

  const text = await res.text().catch(() => "");
  console.log("SAVE RESPONSE:", text);

  if (!String(text).startsWith("OK")) {
    throw new Error("Server returned: " + text);
  }

  return { ok: true, beaconQueued, text };
}


async function finishTask() {
  document.querySelectorAll("#regionButtons button").forEach(b => b.disabled = true);
  if (undoBtn) undoBtn.disabled = true;
  if (markerEl) markerEl.style.display = "none";

  if (promptEl) promptEl.textContent = "Saving your responses…";

  try {
    const r = await saveAutomatically();
    if (promptEl) promptEl.textContent = "Saved. Thank you for your participation!";
  } catch (e) {
    console.error("SAVE FAILED:", e);
    if (promptEl) promptEl.textContent = "Saving failed. Please contact the researcher.";
  }
}

/* ===== TEXT: MT swap ===== */
function applySampleText() {
  if (SAMPLE === "MT") {
    document.querySelectorAll("#slidePos .h1, #slideNeg .h1").forEach(el => {
      el.textContent = "Describe a typical Maltese person";
    });
  }
}

/* ===== INIT ===== */
(async () => {
  applySampleText();

  makeTraitInputs(posTraitsGrid, "pos");
  makeTraitInputs(negTraitsGrid, "neg");

  setSlide(0);
  if (contentEl) contentEl.style.display = "none";

  consentNextBtn.onclick = () => {
    if (!validateConsent()) return;
    traitPosStartMs = performance.now();
    if (posError) posError.style.display = "none";
    setSlide(1);
    document.getElementById("pos_1")?.focus();
  };

  posBackBtn.onclick = () => setSlide(0);
  posNextBtn.onclick = () => {
    const items = readTraits("pos");
    if (!allFilled(items)) { if (posError) posError.style.display = "block"; return; }
    if (posError) posError.style.display = "none";

    study.traits.positive.items = items;
    study.traits.positive.rtMs = Math.round(performance.now() - traitPosStartMs);

    traitNegStartMs = performance.now();
    setSlide(2);
    document.getElementById("neg_1")?.focus();
  };

  negBackBtn.onclick = () => setSlide(1);
  negNextBtn.onclick = async () => {
    const items = readTraits("neg");
    if (!allFilled(items)) { if (negError) negError.style.display = "block"; return; }
    if (negError) negError.style.display = "none";

    study.traits.negative.items = items;
    study.traits.negative.rtMs = Math.round(performance.now() - traitNegStartMs);

    setSlide(3);

    svg = await loadSVG();
    EUROPE.forEach(c => paintCountry(c, null));

    document.querySelectorAll("#regionButtons button").forEach(btn => {
      btn.onclick = () => assign(btn.dataset.region);
    });
    if (undoBtn) undoBtn.onclick = undo;

    window.addEventListener("resize", () => {
      if (currentISO3) requestAnimationFrame(() => positionMarkerOnCountry(currentISO3));
    });

    goNext();
  };
})();


/* =========================
   (B) SERVER: Google Apps Script (Code.gs)
   =========================
   Paste this into script.google.com (Apps Script),
   then Deploy -> New deployment -> Web app:
   - Execute as: Me
   - Who has access: Anyone
*/

const SHEET_ID = "1oBWJcY0QxLaZmBztbJFMeYr25UZRW9Rr8Qu29DQRRww"; // ✅ ONLY the ID
const TAB_NAME = "data";

function doGet() {
  return ContentService
    .createTextOutput("OK GET")
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sheet = ss.getSheetByName(TAB_NAME);
    if (!sheet) throw new Error('Tab "' + TAB_NAME + '" not found');

    const bodyText = e && e.postData && e.postData.contents ? e.postData.contents : "";
    if (!bodyText) throw new Error("Empty body");

    const body = JSON.parse(bodyText);

    // ✅ write a REAL date value (not ISO string)
    sheet.appendRow([
      new Date(),                 // timestamp as Date type
      body.sample || "",
      body.participantId || "",
      JSON.stringify(body)
    ]);

    // optional formatting for the timestamp column
    const row = sheet.getLastRow();
    sheet.getRange(row, 1).setNumberFormat("yyyy-mm-dd hh:mm:ss");

    return ContentService
      .createTextOutput("OK")
      .setMimeType(ContentService.MimeType.TEXT);

  } catch (err) {
    return ContentService
      .createTextOutput("ERROR: " + err.toString())
      .setMimeType(ContentService.MimeType.TEXT);
  }
}
