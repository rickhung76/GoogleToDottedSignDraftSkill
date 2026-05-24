#!/usr/bin/env node

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      args._.push(arg);
      continue;
    }

    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[key] = true;
      continue;
    }

    args[key] = next;
    i += 1;
  }
  return args;
}

function emit(result, exitCode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCode);
}

function usage() {
  return [
    "Usage: node scripts/drive_fetch_to_base64.js <drive-fetch.json> [--file-name <name>] [--out <output.json>]",
    "",
    "Converts a Google Drive connector _fetch(download_raw_file=true) response into the",
    "base64 JSON shape expected by create_sign_task.js.",
    "",
    "Use this when the Google Drive connector returns b64_string but the Codex runtime",
    "cannot download drive.google.com or temporary oaiusercontent.com URLs."
  ].join("\n");
}

function readJson(filePath) {
  const text = fs.readFileSync(path.resolve(filePath), "utf8");
  return JSON.parse(text);
}

function parseJsonMaybe(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    return JSON.parse(trimmed);
  } catch (_error) {
    return value;
  }
}

function collectObjects(value, objects = []) {
  const parsed = parseJsonMaybe(value);
  if (!parsed || typeof parsed !== "object") return objects;

  if (Array.isArray(parsed)) {
    for (const item of parsed) collectObjects(item, objects);
    return objects;
  }

  objects.push(parsed);
  if (typeof parsed.text === "string") collectObjects(parsed.text, objects);
  if (parsed.structuredContent) collectObjects(parsed.structuredContent, objects);
  if (parsed.file_uri) collectObjects(parsed.file_uri, objects);
  if (parsed.data) collectObjects(parsed.data, objects);
  if (parsed.result) collectObjects(parsed.result, objects);
  return objects;
}

function firstValue(objects, keys) {
  for (const object of objects) {
    for (const key of keys) {
      const value = object[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return "";
}

function normalizeBase64(value) {
  return String(value || "").replace(/^data:application\/pdf;base64,/i, "").replace(/\s+/g, "");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length < 1) {
    emit({ ok: Boolean(args.help), usage: usage() }, args.help ? 0 : 2);
  }

  const inputPath = path.resolve(args._[0]);
  const input = readJson(inputPath);
  const objects = collectObjects(input);
  const warnings = [];
  const rawBase64 = firstValue(objects, ["b64_string", "base64Content", "base64_file"]);
  const base64Content = normalizeBase64(rawBase64);
  const fileName =
    args["file-name"] ||
    firstValue(objects, ["file_name", "fileName", "display_title", "title"]) ||
    "contract.pdf";
  const mimeType = firstValue(objects, ["mime_type", "mimeType"]) || "application/pdf";

  if (!base64Content) {
    emit(
      {
        ok: false,
        errors: [
          "No b64_string/base64Content/base64_file found in the Drive fetch response.",
          "Use the Google Drive connector with download_raw_file=true and save the full connector response JSON."
        ],
        inputPath
      },
      1
    );
  }

  let buffer;
  try {
    buffer = Buffer.from(base64Content, "base64");
  } catch (error) {
    emit({ ok: false, errors: [`Invalid base64 content: ${error.message}`], inputPath }, 1);
  }

  if (!buffer.length) {
    emit({ ok: false, errors: ["Decoded base64 content is empty"], inputPath }, 1);
  }
  if (mimeType !== "application/pdf") {
    warnings.push(`Drive fetch mime_type is ${mimeType}; DottedSign contract upload expects PDF.`);
  }
  if (!buffer.subarray(0, 4).equals(Buffer.from("%PDF"))) {
    warnings.push("Decoded content does not start with a PDF header.");
  }

  const result = {
    ok: true,
    fileName,
    sourcePath: inputPath,
    mimeType,
    byteLength: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
    base64Content
  };

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
    emit(
      {
        ok: true,
        outPath,
        fileName,
        mimeType,
        byteLength: result.byteLength,
        sha256: result.sha256,
        warnings
      },
      0
    );
  }

  emit({ ...result, warnings }, 0);
}

main();
