import { countryName, nationalityLabel } from "./lib/countries.js";
import {
  SAMPLE_MRZ,
  defaultTitle,
  formatAmadeus,
  formatCsv,
  formatDetails,
  formatExcel,
  formatSabre,
  parseMrzText,
} from "./lib/mrz.js";
import { likelyCodeText, readPassportFile } from "./lib/ocr.js";

const $ = (id) => document.getElementById(id);

const fields = {
  surname: $("surname"),
  givenNames: $("given"),
  passportNumber: $("number"),
  nationality: $("nationality"),
  birthDate: $("birth"),
  sex: $("sex"),
  expiryDate: $("expiry"),
  issueDate: $("issue"),
  issuingCountry: $("issuer"),
  personalNumber: $("personal"),
  phone: $("phone"),
  title: $("title"),
  airline: $("airline"),
  nameNumber: $("name-number"),
};

let passengers = [];
let currentId = null;
let currentChecks = null;

function setStatus(message, tone = "") {
  const status = $("status");
  status.textContent = message;
  status.className = `status ${tone}`;
}

function personFromForm() {
  return {
    id: currentId,
    surname: fields.surname.value.trim(),
    givenNames: fields.givenNames.value.trim(),
    passportNumber: fields.passportNumber.value.trim().toUpperCase(),
    nationality: fields.nationality.value.trim().toUpperCase(),
    birthDate: fields.birthDate.value,
    sex: fields.sex.value,
    expiryDate: fields.expiryDate.value,
    issueDate: fields.issueDate.value,
    issuingCountry: fields.issuingCountry.value.trim().toUpperCase(),
    personalNumber: fields.personalNumber.value.trim(),
    phone: fields.phone.value.trim(),
    title: fields.title.value,
    airline: fields.airline.value.trim().toUpperCase() || "YY",
    nameNumber: fields.nameNumber.value.trim() || "1.1",
    checks: currentChecks,
  };
}

function showPerson(person, previewUrl) {
  currentId = person.id || crypto.randomUUID();
  currentChecks = person.checks || null;
  fields.surname.value = person.surname || "";
  fields.givenNames.value = person.givenNames || "";
  fields.passportNumber.value = person.passportNumber || "";
  fields.nationality.value = person.nationality || "";
  fields.birthDate.value = person.birthDate || "";
  fields.sex.value = person.sex || "X";
  fields.expiryDate.value = person.expiryDate || "";
  fields.issueDate.value = person.issueDate || "";
  fields.issuingCountry.value = person.issuingCountry || "";
  fields.personalNumber.value = person.personalNumber || "";
  fields.phone.value = person.phone || "";
  fields.title.value = person.title || defaultTitle(person.sex);
  fields.nameNumber.value = person.nameNumber || "1.1";
  $("nationality-label").textContent = nationalityLabel(person.nationality);
  const summary = $("check-summary");
  if (!currentChecks) {
    summary.textContent = "These fields were typed, so there is no check-digit result.";
    summary.className = "";
  } else if (Object.values(currentChecks).every(Boolean)) {
    summary.textContent = "The check digits in the code lines match.";
    summary.className = "good";
  } else {
    const failed = Object.entries(currentChecks)
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    summary.textContent = `Check these against the passport: ${failed.join(", ")}.`;
    summary.className = "bad";
  }
  const preview = $("preview");
  if (previewUrl) {
    preview.src = previewUrl;
    preview.classList.add("show");
  } else if (!preview.src) {
    preview.classList.remove("show");
  }
  $("result").hidden = false;
  refreshOutputs();
}

function refreshOutputs() {
  const person = personFromForm();
  $("nationality-label").textContent = nationalityLabel(person.nationality);
  $("out-details").value = formatDetails(person, countryName);
  $("out-amadeus").value = formatAmadeus(person);
  $("out-sabre").value = formatSabre(person);
}

function renderSession() {
  const list = $("people");
  list.replaceChildren();
  if (!passengers.length) {
    const empty = document.createElement("li");
    empty.textContent = "No passengers yet.";
    list.append(empty);
    return;
  }
  passengers.forEach((person, index) => {
    const item = document.createElement("li");
    const who = document.createElement("div");
    who.className = "who";
    const name = document.createElement("strong");
    name.textContent = `${person.surname || "Unknown"} / ${person.givenNames || ""}`.trim();
    const meta = document.createElement("span");
    const checks = person.checks && Object.values(person.checks).every(Boolean) ? "checks match" : "review the fields";
    meta.textContent = `${person.passportNumber || "no number"} · ${checks}`;
    who.append(name, meta);
    const open = document.createElement("button");
    open.type = "button";
    open.className = "ghost";
    open.textContent = "Open";
    open.addEventListener("click", () => showPerson({ ...person, nameNumber: person.nameNumber || `${index + 1}.1` }));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "ghost";
    remove.textContent = "Remove";
    remove.addEventListener("click", async () => {
      passengers = passengers.filter((item) => item.id !== person.id);
      await persist();
      renderSession();
    });
    const actions = document.createElement("div");
    actions.className = "row";
    actions.append(open, remove);
    item.append(who, actions);
    list.append(item);
  });
}

async function persist() {
  if (globalThis.chrome?.storage?.session) {
    await chrome.storage.session.set({ passengers });
  }
  if (globalThis.chrome?.storage?.local) {
    await chrome.storage.local.set({ airline: fields.airline.value.trim().toUpperCase() || "YY" });
  }
}

async function restore() {
  if (globalThis.chrome?.storage?.local) {
    const prefs = await chrome.storage.local.get("airline");
    if (prefs.airline) fields.airline.value = prefs.airline;
  }
  if (globalThis.chrome?.storage?.session) {
    const stored = await chrome.storage.session.get("passengers");
    passengers = stored.passengers || [];
  }
  renderSession();
}

function acceptParsed(parsed, previewUrl, sourceName) {
  const person = {
    ...parsed.document,
    id: crypto.randomUUID(),
    title: defaultTitle(parsed.document.sex),
    airline: fields.airline.value.trim().toUpperCase() || "YY",
    nameNumber: `${passengers.length + 1}.1`,
    sourceName: sourceName || "",
  };
  passengers = [...passengers.filter((item) => item.passportNumber !== person.passportNumber || item.surname !== person.surname), person];
  showPerson(person, previewUrl);
  return person;
}

async function readFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  let read = 0;
  let failed = 0;
  for (const file of files) {
    setStatus(`Reading ${file.name}…`);
    try {
      const outcome = await readPassportFile(file);
      if (!outcome.parsed) {
        failed += 1;
        $("mrz").value = likelyCodeText(outcome.rawText);
        $("preview").src = outcome.previewUrl;
        $("preview").classList.add("show");
        continue;
      }
      await acceptParsed(outcome.parsed, outcome.previewUrl, file.name);
      read += 1;
      await persist();
      renderSession();
    } catch (error) {
      failed += 1;
      console.error(error);
      setStatus(`Could not read ${file.name}. ${error.message || "Try a JPG or PNG."}`, "bad");
    }
  }
  if (read && !failed) {
    setStatus(read === 1 ? "Passport read. Compare every field with the photo." : `Read ${read} passports. Compare every field.`, "good");
  } else if (read && failed) {
    setStatus(`Read ${read}. ${failed} file${failed === 1 ? "" : "s"} need a clearer photo, or paste the code lines below.`, "bad");
  } else if (failed) {
    setStatus("No code lines could be verified. Correct them in the box below, then choose Read pasted lines.", "bad");
  }
}

function readPasted(text) {
  const parsed = parseMrzText(text);
  if (!parsed) {
    setStatus("Those lines do not contain a verifiable passport code.", "bad");
    return;
  }
  acceptParsed(parsed);
  persist();
  renderSession();
  const tone = Object.values(parsed.document.checks).every(Boolean) ? "good" : "bad";
  setStatus("Code lines read. Compare every field with the passport.", tone);
}

async function copyText(text, button) {
  await navigator.clipboard.writeText(text);
  const original = button.textContent;
  button.textContent = "Copied";
  setTimeout(() => {
    button.textContent = original;
  }, 1200);
}

$("browse").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", (event) => {
  readFiles(event.target.files);
  event.target.value = "";
});

const drop = $("drop");
drop.addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("hot");
});
drop.addEventListener("dragleave", () => drop.classList.remove("hot"));
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("hot");
  readFiles(event.dataTransfer.files);
});

$("read-mrz").addEventListener("click", () => readPasted($("mrz").value));
$("sample").addEventListener("click", () => {
  $("mrz").value = SAMPLE_MRZ;
  readPasted(SAMPLE_MRZ);
});

for (const input of Object.values(fields)) {
  input.addEventListener("input", refreshOutputs);
}
fields.sex.addEventListener("change", () => {
  if (!fields.title.value || fields.title.value === "MR" || fields.title.value === "MS") {
    fields.title.value = defaultTitle(fields.sex.value);
  }
  refreshOutputs();
});

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.addEventListener("click", () => copyText($(`out-${button.dataset.copy}`).value, button));
});

$("save-current").addEventListener("click", async () => {
  const person = { ...personFromForm(), id: currentId || crypto.randomUUID() };
  currentId = person.id;
  const index = passengers.findIndex((item) => item.id === person.id);
  if (index === -1) passengers = [...passengers, person];
  else passengers[index] = person;
  await persist();
  renderSession();
  setStatus("Saved in this session.", "good");
});

$("copy-row").addEventListener("click", (event) => {
  const table = formatExcel([personFromForm()]);
  copyText(table.split("\n")[1], event.currentTarget);
});

$("copy-table").addEventListener("click", (event) => {
  if (!passengers.length) {
    setStatus("Add a passenger before copying the table.", "bad");
    return;
  }
  copyText(formatExcel(passengers), event.currentTarget);
});

$("download-csv").addEventListener("click", () => {
  if (!passengers.length) {
    setStatus("Add a passenger before downloading.", "bad");
    return;
  }
  const blob = new Blob([formatCsv(passengers)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "passengers.csv";
  link.click();
  URL.revokeObjectURL(url);
});

$("clear-session").addEventListener("click", async () => {
  passengers = [];
  await persist();
  renderSession();
});

fields.airline.addEventListener("change", persist);
restore();
