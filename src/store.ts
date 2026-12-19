import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rename, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { classifications, risks, stages, type PassportFields, type PassportRecord } from "./types.js";

const MAX_BYTES = 16 * 1024 * 1024;
const MAX_RECORDS = 10_000;
const VERSION = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const INVALID_TEXT = /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u;

/** Only these messages may be shown directly to the operator. */
export class InputError extends Error {}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validId(id: unknown): id is string {
  return (
    typeof id === "string" && id.length > 0 && id.length <= 512 && id === id.trim() && !INVALID_TEXT.test(id)
  );
}

function text(value: unknown, label: string, max: number): string {
  if (typeof value !== "string" || value.length > max) {
    throw new InputError(`${label} must be text with at most ${max} characters.`);
  }
  const normalized = value.trim().replace(/\s+/gu, " ");
  if (INVALID_TEXT.test(normalized)) throw new InputError(`${label} contains unsupported characters.`);
  return normalized;
}

function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const match = options.find((option) => value === option);
  if (!match) throw new InputError(`Choose a valid ${label}.`);
  return match;
}

function day(value: unknown): string {
  if (value === "") return "";
  if (typeof value === "string" && /^(?!0000)\d{4}-\d{2}-\d{2}$/u.test(value)) {
    const time = Date.parse(value);
    if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value) return value;
  }
  throw new InputError("Use a valid calendar date in YYYY-MM-DD format or leave it blank.");
}

function validate(input: unknown): PassportFields {
  if (!object(input)) throw new InputError("Supply passport details.");
  const fields: PassportFields = {
    owner: text(input.owner, "Business owner", 120),
    technicalOwner: text(input.technicalOwner, "Technical owner", 120),
    purpose: text(input.purpose, "Purpose", 500),
    systems: text(input.systems, "Systems", 500),
    approval: text(input.approval, "Approval", 500),
    risk: choice(input.risk, risks, "risk level"),
    classification: choice(input.classification, classifications, "classification"),
    lifecycle: choice(input.lifecycle, stages, "lifecycle stage"),
    lastReview: day(input.lastReview),
    nextReview: day(input.nextReview),
  };
  const keys = Object.keys(fields);
  if (Object.keys(input).length !== keys.length || keys.some((key) => !Object.hasOwn(input, key))) {
    throw new InputError("The passport fields changed. Refresh the page and try again.");
  }
  if (fields.lastReview > new Date().toISOString().slice(0, 10)) {
    throw new InputError("Last review cannot be in the future (UTC).");
  }
  if (fields.lastReview && fields.nextReview && fields.lastReview >= fields.nextReview) {
    throw new InputError("Next review must be later than the last review.");
  }
  return fields;
}

function parse(data: unknown): Map<string, PassportRecord> {
  const records = new Map<string, PassportRecord>();
  if (
    !object(data) ||
    data.schema !== 1 ||
    Object.keys(data).length !== 2 ||
    !Array.isArray(data.records) ||
    data.records.length > MAX_RECORDS
  )
    throw new Error();
  for (const row of data.records) {
    if (!object(row)) throw new Error();
    const { id, version, updatedAt, ...input } = row;
    if (
      !validId(id) ||
      records.has(id) ||
      typeof version !== "string" ||
      !VERSION.test(version) ||
      typeof updatedAt !== "string" ||
      new Date(updatedAt).toISOString() !== updatedAt
    )
      throw new Error();
    const fields = validate(input);
    if (Object.entries(fields).some(([key, value]) => input[key] !== value)) throw new Error();
    records.set(id, { ...fields, version, updatedAt });
  }
  return records;
}

export async function readRecords(path: string): Promise<Map<string, PassportRecord>> {
  // Check both the directory entry and opened file, even on hosts without O_NOFOLLOW.
  const entry = await lstat(path).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!entry) return new Map();
  if (!entry.isFile()) throw new Error("Expected a regular passport file.");
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error("Invalid passport file.");
    const buffer = Buffer.alloc(stat.size + 1);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await file.read(buffer, total, buffer.length - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
    }
    if (total !== stat.size) throw new Error("Passport file size changed during read.");
    try {
      const json = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, total));
      return parse(JSON.parse(json));
    } catch {
      // Keep JSON error excerpts and validation details from existing records private.
      throw new Error("Invalid passport file contents.");
    }
  } finally {
    await file.close();
  }
}

// The exclusively created staging file is also the lock. Rename commits the
// update and releases the lock in one operation, including across processes.
async function acquire(lock: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await open(lock, "wx", 0o600);
    } catch (error) {
      if (!object(error) || error.code !== "EEXIST") throw error;
      if (attempt >= 5) throw new InputError("Passport storage is busy. Refresh and retry.");
      await delay(15 * 2 ** attempt);
    }
  }
}

export async function saveRecord(
  path: string,
  id: string,
  previousVersion: unknown,
  fields: unknown,
  authorized: () => boolean,
): Promise<PassportRecord> {
  if (!validId(id)) throw new InputError("Choose a valid agent.");
  const validated = validate(fields);
  const checkAccess = () => {
    if (!authorized()) throw new InputError("Gateway access changed. Refresh and try again.");
  };
  checkAccess();
  const lock = `${path}.lock`;
  const file = await acquire(lock);
  try {
    let saved: PassportRecord;
    try {
      const records = await readRecords(path);
      if ((records.get(id)?.version ?? null) !== previousVersion) {
        throw new InputError("This passport changed. Refresh and review it before saving.");
      }
      saved = { ...validated, version: randomUUID(), updatedAt: new Date().toISOString() };
      records.set(id, saved);
      const json = JSON.stringify({
        schema: 1,
        records: Array.from(records, ([key, record]) => ({ id: key, ...record })),
      });
      if (records.size > MAX_RECORDS || Buffer.byteLength(json) > MAX_BYTES) {
        throw new InputError("Passport storage is full. Ask a Gateway administrator to review it.");
      }
      await file.writeFile(json);
      await file.sync();
    } finally {
      await file.close();
    }
    checkAccess();
    await rename(lock, path);
    return saved;
  } catch (error) {
    await unlink(lock).catch(() => {});
    throw error;
  }
}
