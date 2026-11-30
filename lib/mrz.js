const WEIGHTS = [7, 3, 1];

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export const SAMPLE_MRZ = [
  "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
  "L898902C36UTO7408122F1204159ZE184226B<<<<<10",
].join("\n");

export const EXCEL_HEADERS = [
  "Surname",
  "Given names",
  "Passport no.",
  "Nationality",
  "Date of birth",
  "Gender",
  "Date of issue",
  "Expiry date",
  "Personal ID",
  "Phone",
];

export function characterValue(char) {
  if (char === "<") return 0;
  if (char >= "0" && char <= "9") return char.charCodeAt(0) - 48;
  if (char >= "A" && char <= "Z") return char.charCodeAt(0) - 55;
  return 0;
}

export function checkDigit(value) {
  let sum = 0;
  for (let index = 0; index < value.length; index += 1) {
    sum += characterValue(value[index]) * WEIGHTS[index % 3];
  }
  return String(sum % 10);
}

function cleanName(value) {
  return value.replace(/</g, " ").replace(/\s+/g, " ").trim();
}

function splitNames(field) {
  const marker = field.indexOf("<<");
  const surnameField = marker === -1 ? field : field.slice(0, marker);
  const givenField = marker === -1 ? "" : field.slice(marker + 2);
  return {
    surname: cleanName(surnameField),
    givenNames: cleanName(givenField),
  };
}

function visible(value) {
  return value.replace(/</g, "").trim();
}

function optionalCheckOk(field, digit) {
  if (/^<*$/.test(field) && (digit === "<" || digit === "0")) return true;
  return checkDigit(field) === digit;
}

export function parseMachineDate(value, kind) {
  if (!/^\d{6}$/.test(value)) return "";
  const yearPart = Number(value.slice(0, 2));
  const month = Number(value.slice(2, 4));
  const day = Number(value.slice(4, 6));
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const thisYear = new Date().getFullYear();
  let year = 2000 + yearPart;
  if (kind === "birth" ? year > thisYear : year > thisYear + 15) {
    year = 1900 + yearPart;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function sexCode(value) {
  if (value === "M" || value === "F" || value === "X") return value;
  return "X";
}

export function defaultTitle(sex) {
  if (sex === "M") return "MR";
  if (sex === "F") return "MS";
  return "";
}

export function parseTd3(line1, line2) {
  const names = splitNames(line1.slice(5));
  const birthRaw = line2.slice(13, 19);
  const expiryRaw = line2.slice(21, 27);
  const personalField = line2.slice(28, 42);
  const checks = {
    number: checkDigit(line2.slice(0, 9)) === line2[9],
    birth: checkDigit(birthRaw) === line2[19],
    expiry: checkDigit(expiryRaw) === line2[27],
    personal: optionalCheckOk(personalField, line2[42]),
    composite: checkDigit(line2.slice(0, 10) + line2.slice(13, 20) + line2.slice(21, 43)) === line2[43],
  };
  return {
    document: {
      format: "TD3",
      documentCode: visible(line1.slice(0, 2)),
      issuingCountry: visible(line1.slice(2, 5)),
      surname: names.surname,
      givenNames: names.givenNames,
      passportNumber: visible(line2.slice(0, 9)),
      nationality: visible(line2.slice(10, 13)),
      birthDate: parseMachineDate(birthRaw, "birth"),
      sex: sexCode(line2[20]),
      expiryDate: parseMachineDate(expiryRaw, "expiry"),
      personalNumber: visible(personalField),
      issueDate: "",
      phone: "",
      checks,
    },
    rawLines: [line1, line2],
    score: Object.values(checks).filter(Boolean).length + (checks.composite ? 5 : 0),
  };
}

export function parseTd1(line1, line2, line3) {
  const names = splitNames(line3);
  const birthRaw = line2.slice(0, 6);
  const expiryRaw = line2.slice(8, 14);
  const compositeInput = line1.slice(5) + line2.slice(0, 7) + line2.slice(8, 15) + line2.slice(18, 29);
  const checks = {
    number: checkDigit(line1.slice(5, 14)) === line1[14],
    birth: checkDigit(birthRaw) === line2[6],
    expiry: checkDigit(expiryRaw) === line2[14],
    personal: true,
    composite: checkDigit(compositeInput) === line2[29],
  };
  return {
    document: {
      format: "TD1",
      documentCode: visible(line1.slice(0, 2)),
      issuingCountry: visible(line1.slice(2, 5)),
      surname: names.surname,
      givenNames: names.givenNames,
      passportNumber: visible(line1.slice(5, 14)),
      nationality: visible(line2.slice(15, 18)),
      birthDate: parseMachineDate(birthRaw, "birth"),
      sex: sexCode(line2[7]),
      expiryDate: parseMachineDate(expiryRaw, "expiry"),
      personalNumber: visible(line2.slice(18, 29)),
      issueDate: "",
      phone: "",
      checks,
    },
    rawLines: [line1, line2, line3],
    score: Object.values(checks).filter(Boolean).length + (checks.composite ? 5 : 0),
  };
}

function machineLines(text) {
  return String(text || "")
    .toUpperCase()
    .replace(/[«‹⟨＜]/g, "<")
    .split(/\r?\n/)
    .map((line) => line.replace(/[^A-Z0-9<]/g, ""))
    .filter((line) => line.length >= 28);
}

function sized(line, size) {
  if (!line) return [];
  if (line.length === size) return [line];
  const options = [];
  if (line.length > size && line.length <= size + 3) {
    for (let index = 0; index <= line.length - size; index += 1) {
      options.push(line.slice(index, index + size));
    }
  }
  if (line.includes("<<") && line.length >= size - 2 && line.length < size) {
    options.push(line.padEnd(size, "<"));
  }
  return options;
}

function usable(parsed) {
  const { document, score } = parsed;
  if (!document.surname || !document.passportNumber) return false;
  return score >= 3;
}

export function parseMrzText(text) {
  const lines = machineLines(text);
  const found = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.length >= 88 && line.length <= 92) {
      found.push(parseTd3(line.slice(0, 44), line.slice(-44)));
    }
    for (const first of sized(line, 44)) {
      if (!first.includes("<<") && !first.startsWith("P")) continue;
      for (const second of sized(lines[index + 1] || "", 44)) {
        found.push(parseTd3(first, second));
      }
    }
    for (const first of sized(line, 30)) {
      for (const second of sized(lines[index + 1] || "", 30)) {
        for (const third of sized(lines[index + 2] || "", 30)) {
          if (third.includes("<<")) found.push(parseTd1(first, second, third));
        }
      }
    }
  }

  found.sort((left, right) => right.score - left.score);
  return found.find(usable) || null;
}

export function excelDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return "";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function gdsDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return "";
  return `${match[3]}${MONTHS[Number(match[2]) - 1]}${match[1].slice(2)}`;
}

function gdsSurname(value) {
  return String(value || "").trim().replace(/\s+/g, "").toUpperCase();
}

function gdsGiven(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toUpperCase();
}

export function formatDetails(person, placeName = () => "") {
  const nationality = placeName(person.nationality);
  const issuing = placeName(person.issuingCountry);
  const rows = [
    ["Surname", person.surname],
    ["Given names", person.givenNames],
    ["Passport number", person.passportNumber],
    ["Nationality", nationality ? `${nationality} (${person.nationality})` : person.nationality],
    ["Date of birth", excelDate(person.birthDate)],
    ["Gender", person.sex],
    ["Date of issue", excelDate(person.issueDate)],
    ["Expiry date", excelDate(person.expiryDate)],
    ["Issuing country", issuing ? `${issuing} (${person.issuingCountry})` : person.issuingCountry],
    ["Personal ID", person.personalNumber],
    ["Phone", person.phone],
  ];
  return rows.map(([label, value]) => `${label}: ${value || "—"}`).join("\n");
}

export function formatAmadeus(person) {
  const surname = gdsSurname(person.surname);
  const given = gdsGiven(person.givenNames);
  const title = person.title ? ` ${String(person.title).toUpperCase()}` : "";
  const airline = String(person.airline || "YY").trim().toUpperCase() || "YY";
  const name = `NM1${surname}/${given}${title}`;
  const docs = [
    "SR DOCS",
    airline,
    `HK1-P-${gdsSurname(person.issuingCountry)}-${String(person.passportNumber || "").toUpperCase()}-${gdsSurname(person.nationality)}-${gdsDate(person.birthDate)}-${person.sex}-${gdsDate(person.expiryDate)}-${surname}-${given.replace(/ /g, "-")}`,
  ].join(" ");
  return `${name}\n${docs}`;
}

export function formatSabre(person) {
  const surname = gdsSurname(person.surname);
  const given = gdsGiven(person.givenNames);
  const title = person.title ? ` ${String(person.title).toUpperCase()}` : "";
  const nameNumber = person.nameNumber || "1.1";
  const name = `-${surname}/${given}${title}`;
  const docs = `3DOCS/P/${gdsSurname(person.issuingCountry)}/${String(person.passportNumber || "").toUpperCase()}/${gdsSurname(person.nationality)}/${gdsDate(person.birthDate)}/${person.sex}/${gdsDate(person.expiryDate)}/${surname}/${given.replace(/ /g, "-")}-${nameNumber}`;
  return `${name}\n${docs}`;
}

function excelCells(person) {
  return [
    person.surname || "",
    person.givenNames || "",
    person.passportNumber || "",
    person.nationality || "",
    excelDate(person.birthDate),
    person.sex || "",
    excelDate(person.issueDate),
    excelDate(person.expiryDate),
    person.personalNumber || "",
    person.phone || "",
  ];
}

export function formatExcel(people) {
  const lines = [EXCEL_HEADERS.join("\t")];
  for (const person of people) lines.push(excelCells(person).join("\t"));
  return lines.join("\n");
}

function csvCell(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function formatCsv(people) {
  const lines = [EXCEL_HEADERS.map(csvCell).join(",")];
  for (const person of people) lines.push(excelCells(person).map(csvCell).join(","));
  return lines.join("\n");
}

export function buildTd3({
  issuingCountry = "UTO",
  surname,
  givenNames,
  passportNumber,
  nationality,
  birth,
  sex,
  expiry,
  personalNumber = "",
}) {
  const nameField = `${surname.replace(/ /g, "<")}<<${givenNames.replace(/ /g, "<")}`
    .padEnd(39, "<")
    .slice(0, 39);
  const line1 = `P<${issuingCountry.padEnd(3, "<").slice(0, 3)}${nameField}`;
  const number = passportNumber.padEnd(9, "<").slice(0, 9);
  const nation = nationality.padEnd(3, "<").slice(0, 3);
  const personal = personalNumber.padEnd(14, "<").slice(0, 14);
  const personalCheck = personalNumber ? checkDigit(personal) : "<";
  let line2 = `${number}${checkDigit(number)}${nation}${birth}${checkDigit(birth)}${sex}${expiry}${checkDigit(expiry)}${personal}${personalCheck}`;
  line2 += checkDigit(line2.slice(0, 10) + line2.slice(13, 20) + line2.slice(21, 43));
  return `${line1}\n${line2}`;
}
