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
    "Usage: node scripts/pdf_to_base64.js <pdf-path> [--file-name <name>] [--out <output.json>]",
    "",
    "Reads a PDF and emits JSON containing fileName, byteLength, sha256, and base64Content.",
    "Use --out to avoid printing large base64 content to the terminal."
  ].join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length < 1) {
    emit({ ok: Boolean(args.help), usage: usage() }, args.help ? 0 : 2);
  }

  const pdfPath = path.resolve(args._[0]);
  if (!fs.existsSync(pdfPath)) {
    emit({ ok: false, errors: [`PDF not found: ${pdfPath}`] }, 1);
  }

  const stat = fs.statSync(pdfPath);
  if (!stat.isFile()) {
    emit({ ok: false, errors: [`Path is not a file: ${pdfPath}`] }, 1);
  }

  const buffer = fs.readFileSync(pdfPath);
  const fileName = args["file-name"] || path.basename(pdfPath);
  const result = {
    ok: true,
    fileName,
    sourcePath: pdfPath,
    mimeType: "application/pdf",
    byteLength: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
    base64Content: buffer.toString("base64")
  };

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
    emit(
      {
        ok: true,
        outPath,
        fileName,
        byteLength: result.byteLength,
        sha256: result.sha256
      },
      0
    );
  }

  emit(result, 0);
}

main();
