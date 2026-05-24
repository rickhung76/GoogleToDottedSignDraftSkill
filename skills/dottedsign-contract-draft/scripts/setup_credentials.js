#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");

const CONFIG_DIR = path.join(os.homedir(), ".config", "dottedsign-contract-draft");
const CREDENTIALS_FILE = path.join(CONFIG_DIR, "credentials.json");
const EXAMPLE_FILE = path.resolve(__dirname, "..", "references", "credentials.example.json");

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
    "Usage: node scripts/setup_credentials.js [--force] [--credentials-file <path>]",
    "",
    "Creates a local DottedSign credentials template for this skill.",
    "The default output is ~/.config/dottedsign-contract-draft/credentials.json.",
    "Existing credentials are preserved unless --force is provided."
  ].join("\n");
}

function chmodBestEffort(targetPath, mode) {
  try {
    fs.chmodSync(targetPath, mode);
  } catch (_error) {
    // Some filesystems do not support chmod. This is only a hardening step.
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    emit({ ok: true, usage: usage() }, 0);
  }

  const credentialsFile = path.resolve(args["credentials-file"] || CREDENTIALS_FILE);
  const configDir = path.dirname(credentialsFile);
  const force = Boolean(args.force);

  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  chmodBestEffort(configDir, 0o700);

  if (fs.existsSync(credentialsFile) && !force) {
    chmodBestEffort(credentialsFile, 0o600);
    emit(
      {
        ok: true,
        created: false,
        credentials_file: credentialsFile,
        next: "Credentials file already exists. Fill it if needed, then run scripts/check_setup.js."
      },
      0
    );
  }

  const template = fs.readFileSync(EXAMPLE_FILE, "utf8");
  fs.writeFileSync(credentialsFile, template.endsWith("\n") ? template : `${template}\n`, {
    mode: 0o600
  });
  chmodBestEffort(credentialsFile, 0o600);

  emit(
    {
      ok: true,
      created: true,
      credentials_file: credentialsFile,
      next: "Fill client_id and client_secret, keep refresh_token as 86400 unless your DottedSign app requires another value, then run scripts/check_setup.js."
    },
    0
  );
}

main();
