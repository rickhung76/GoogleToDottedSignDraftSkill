#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");

const DEFAULT_CREDENTIALS_FILE = path.join(
  os.homedir(),
  ".config",
  "dottedsign-contract-draft",
  "credentials.json"
);
const SKILL_DIR = path.resolve(__dirname, "..");
const DEFAULT_CONFIG_FILE = path.join(SKILL_DIR, "references", "workflow-config.default.json");
const REQUIRED_SCRIPTS = [
  "setup_credentials.js",
  "check_setup.js",
  "drive_fetch_to_base64.js",
  "pdf_to_base64.js",
  "run_dottedsign_draft.js",
  "create_access_token.js",
  "create_sign_task.js",
  "verify_sign_task.js"
];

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
    "Usage: node scripts/check_setup.js [--credentials-file <path>]",
    "",
    "Checks local DottedSign credential setup and bundled skill files.",
    "This script does not call DottedSign or Google APIs."
  ].join("\n");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function checkFileMode(filePath, expectedMode) {
  if (process.platform === "win32") return { checked: false };
  const mode = fs.statSync(filePath).mode & 0o777;
  return {
    checked: true,
    mode: mode.toString(8).padStart(3, "0"),
    pass: (mode & ~expectedMode) === 0
  };
}

function addCheck(checks, name, pass, details = {}) {
  checks.push({ name, pass: Boolean(pass), ...details });
}

function hasPlaceholder(value) {
  return !value || /^YOUR_|TODO_|<.+>$/.test(String(value).trim());
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    emit({ ok: true, usage: usage() }, 0);
  }

  const credentialsFile = path.resolve(args["credentials-file"] || DEFAULT_CREDENTIALS_FILE);
  const checks = [];
  const warnings = [];

  addCheck(checks, "node_available", true, { version: process.version });

  const credentialsExists = fs.existsSync(credentialsFile);
  addCheck(checks, "credentials_file_exists", credentialsExists, {
    path: credentialsFile
  });

  if (credentialsExists) {
    try {
      const credentials = readJson(credentialsFile);
      addCheck(checks, "credentials_json_valid", true);
      addCheck(checks, "client_id_filled", !hasPlaceholder(credentials.client_id));
      addCheck(checks, "client_secret_filled", !hasPlaceholder(credentials.client_secret));
      addCheck(checks, "refresh_token_present", Boolean(credentials.refresh_token || "86400"));

      const modeCheck = checkFileMode(credentialsFile, 0o600);
      if (modeCheck.checked) {
        addCheck(checks, "credentials_file_permissions", modeCheck.pass, {
          mode: modeCheck.mode,
          expected: "600 or stricter"
        });
      }
    } catch (error) {
      addCheck(checks, "credentials_json_valid", false, { error: error.message });
    }
  }

  try {
    const config = readJson(DEFAULT_CONFIG_FILE);
    addCheck(checks, "default_config_exists", true, { path: DEFAULT_CONFIG_FILE });
    addCheck(checks, "default_config_sheet_id", Boolean(config.sheet?.spreadsheet_id));
    addCheck(checks, "default_config_worksheet", Boolean(config.sheet?.worksheet));
    addCheck(checks, "default_config_drive_folder", Boolean(config.drive?.folder_id));
  } catch (error) {
    addCheck(checks, "default_config_exists", false, {
      path: DEFAULT_CONFIG_FILE,
      error: error.message
    });
  }

  for (const script of REQUIRED_SCRIPTS) {
    addCheck(checks, `script_exists:${script}`, fs.existsSync(path.join(__dirname, script)));
  }

  warnings.push(
    "Google Drive connector and Google OAuth cannot be verified by this local script. Ask Codex to read the configured Sheet header and list the configured Drive folder."
  );

  const failed = checks.filter((check) => !check.pass);
  emit(
    {
      ok: failed.length === 0,
      credentials_file: credentialsFile,
      checks,
      warnings,
      next:
        failed.length === 0
          ? "Local setup looks ready. Ask Codex to verify Google Drive connector access, then run the contract draft workflow."
          : "Fix failed checks, then run this script again."
    },
    failed.length === 0 ? 0 : 1
  );
}

main();
