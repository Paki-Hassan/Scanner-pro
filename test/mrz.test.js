import assert from "node:assert/strict";
import test from "node:test";
import {
  SAMPLE_MRZ,
  buildTd3,
  formatAmadeus,
  formatCsv,
  formatExcel,
  formatSabre,
  parseMrzText,
} from "../lib/mrz.js";

const cohen = {
  surname: "COHEN",
  givenNames: "DANIEL",
  title: "MR",
  airline: "YY",
  issuingCountry: "ISR",
  passportNumber: "12345678",
  nationality: "ISR",
  birthDate: "1990-05-14",
  sex: "M",
  expiryDate: "2032-01-09",
  personalNumber: "398765431",
  issueDate: "2022-01-10",
  phone: "",
  nameNumber: "1.1",
};

test("reads the published passport specimen", () => {
  const result = parseMrzText(SAMPLE_MRZ);
  assert.ok(result);
  assert.equal(result.document.surname, "ERIKSSON");
  assert.equal(result.document.givenNames, "ANNA MARIA");
  assert.equal(result.document.passportNumber, "L898902C3");
  assert.equal(result.document.nationality, "UTO");
  assert.equal(result.document.issuingCountry, "UTO");
  assert.equal(result.document.birthDate, "1974-08-12");
  assert.equal(result.document.sex, "F");
  assert.equal(result.document.expiryDate, "2012-04-15");
  assert.equal(result.document.personalNumber, "ZE184226B");
  assert.deepEqual(result.document.checks, {
    number: true,
    birth: true,
    expiry: true,
    personal: true,
    composite: true,
  });
});

test("reads code lines that still contain spaces", () => {
  const noisy = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C3 6UTO7408122F1204159ZE184226B<<<<<10";
  const result = parseMrzText(noisy);
  assert.equal(result.document.passportNumber, "L898902C3");
  assert.equal(result.document.checks.composite, true);
});

test("builds a passport with an empty personal number", () => {
  const text = buildTd3({
    surname: "COHEN",
    givenNames: "DANIEL",
    passportNumber: "12345678",
    nationality: "ISR",
    issuingCountry: "ISR",
    birth: "900514",
    sex: "M",
    expiry: "320109",
  });
  const result = parseMrzText(text);
  assert.equal(result.document.surname, "COHEN");
  assert.equal(result.document.givenNames, "DANIEL");
  assert.equal(result.document.personalNumber, "");
  assert.equal(result.document.birthDate, "1990-05-14");
  assert.equal(result.document.expiryDate, "2032-01-09");
  assert.equal(result.document.checks.composite, true);
  assert.equal(result.document.checks.personal, true);
});

test("formats Amadeus, Sabre, and Excel", () => {
  assert.equal(
    formatAmadeus(cohen),
    "NM1COHEN/DANIEL MR\nSR DOCS YY HK1-P-ISR-12345678-ISR-14MAY90-M-09JAN32-COHEN-DANIEL",
  );
  assert.equal(
    formatSabre(cohen),
    "-COHEN/DANIEL MR\n3DOCS/P/ISR/12345678/ISR/14MAY90/M/09JAN32/COHEN/DANIEL-1.1",
  );
  const table = formatExcel([cohen]);
  assert.match(table, /^Surname\tGiven names\t/);
  assert.match(table, /COHEN\tDANIEL\t12345678\tISR\t14\/05\/1990\tM\t10\/01\/2022\t09\/01\/2032\t398765431\t$/);
  assert.match(formatCsv([cohen]), /Passport no\./);
  assert.match(formatCsv([{ ...cohen, surname: "COHEN, JR" }]), /"COHEN, JR"/);
});

test("ignores text that is not a passport code", () => {
  assert.equal(parseMrzText("hello\nthis is not a passport"), null);
});
