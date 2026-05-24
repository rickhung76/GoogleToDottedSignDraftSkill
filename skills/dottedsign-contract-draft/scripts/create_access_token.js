#!/usr/bin/env node

const fs = require("fs");
const https = require("https");
const os = require("os");
const path = require("path");

const DEFAULT_CREDENTIALS_FILE = path.join(
  os.homedir(),
  ".config",
  "dottedsign-contract-draft",
  "credentials.json"
);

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
    "Usage: node scripts/create_access_token.js [--dry-run] [--send] [--credentials-file <credentials.json>] [--out <token.json>]",
    "",
    "Creates a DottedSign REST API access token through POST /v1/oauth/token.",
    "By default this script runs as dry-run. Add --send to call the API.",
    `Reads credentials from --credentials-file, DOTTEDSIGN_CREDENTIALS_FILE, ${DEFAULT_CREDENTIALS_FILE}, or env vars.`,
    "Requires client_id and client_secret when --send is used.",
    "Optional: --refresh-token <value> overrides file/env/default refresh_token."
  ].join("\n");
}

function redact(value) {
  if (value === undefined || value === null || value === "") return "<missing>";
  return `<redacted, ${String(value).length} chars>`;
}

function redactResponse(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => redactResponse(item));
  if (!value || typeof value !== "object") {
    if (/token|secret/i.test(key)) return redact(value);
    return value;
  }

  const result = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    result[childKey] = redactResponse(childValue, childKey);
  }
  return result;
}

function readJsonIfExists(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function credentialsFilePath(args) {
  if (args["credentials-file"]) return path.resolve(args["credentials-file"]);
  if (process.env.DOTTEDSIGN_CREDENTIALS_FILE) {
    return path.resolve(process.env.DOTTEDSIGN_CREDENTIALS_FILE);
  }
  if (fs.existsSync(DEFAULT_CREDENTIALS_FILE)) return DEFAULT_CREDENTIALS_FILE;
  return "";
}

function credentialsPermissionWarning(filePath) {
  if (!filePath || process.platform === "win32") return "";
  try {
    const mode = fs.statSync(filePath).mode & 0o777;
    if ((mode & 0o077) !== 0) {
      return `Credentials file permissions should be 600 or stricter: ${filePath}`;
    }
  } catch (_error) {
    return "";
  }
  return "";
}

function buildForm(args) {
  const filePath = credentialsFilePath(args);
  const credentials = readJsonIfExists(filePath) || {};
  return {
    grant_type: args["grant-type"] || credentials.grant_type || "client_credentials",
    client_id: credentials.client_id || process.env.DOTTEDSIGN_CLIENT_ID || "",
    client_secret: credentials.client_secret || process.env.DOTTEDSIGN_CLIENT_SECRET || "",
    refresh_token:
      args["refresh-token"] ||
      credentials.refresh_token ||
      process.env.DOTTEDSIGN_REFRESH_TOKEN ||
      "86400",
    credentials_file: filePath
  };
}

function postForm(urlString, form) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const body = new URLSearchParams(form).toString();
    const req = https.request(
      {
        method: "POST",
        hostname: url.hostname,
        path: `${url.pathname}${url.search}`,
        headers: {
          accept: "application/json",
          "content-type": "application/x-www-form-urlencoded",
          "content-length": Buffer.byteLength(body)
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = text;
          try {
            data = text ? JSON.parse(text) : null;
          } catch (_error) {
            data = text;
          }
          resolve({ statusCode: res.statusCode, headers: res.headers, data });
        });
      }
    );

    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function writePrivateJson(filePath, data) {
  const outPath = path.resolve(filePath);
  fs.writeFileSync(outPath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  try {
    fs.chmodSync(outPath, 0o600);
  } catch (_error) {
    // Best effort only; some filesystems may not allow chmod.
  }
  return outPath;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    emit({ ok: true, usage: usage() }, 0);
  }

  const endpoint = args.endpoint || "https://api.dottedsign.com/v1/oauth/token";
  const form = buildForm(args);
  const dryRun = !args.send;
  const warnings = [];
  const permissionWarning = credentialsPermissionWarning(form.credentials_file);
  if (permissionWarning) warnings.push(permissionWarning);
  const missing = [];
  if (!form.client_id) missing.push("client_id");
  if (!form.client_secret) missing.push("client_secret");

  if (dryRun) {
    emit(
      {
        ok: true,
        dry_run: true,
        endpoint,
        credentials_file: form.credentials_file || null,
        warnings,
        form: {
          grant_type: form.grant_type,
          client_id: redact(form.client_id),
          client_secret: redact(form.client_secret),
          refresh_token: form.refresh_token
        },
        missing,
        next: "Create the credentials file or set env vars, then run again with --send --out /tmp/dottedsign-token.json."
      },
      0
    );
  }

  if (missing.length) {
    emit({ ok: false, errors: missing.map((name) => `Missing ${name}`), warnings }, 2);
  }

  const response = await postForm(endpoint, {
    grant_type: form.grant_type,
    client_id: form.client_id,
    client_secret: form.client_secret,
    refresh_token: form.refresh_token
  });
  const ok = response.statusCode >= 200 && response.statusCode < 300;
  let outPath = null;
  if (args.out) {
    outPath = writePrivateJson(args.out, response.data);
  }

  emit(
    {
      ok,
      statusCode: response.statusCode,
      outPath,
      credentials_file: form.credentials_file || null,
      warnings,
      data: redactResponse(response.data),
      next: outPath
        ? `Use --token-file ${outPath} with create_sign_task.js.`
        : "Token response was redacted and not saved; rerun with --out /tmp/dottedsign-token.json."
    },
    ok ? 0 : 1
  );
}

main().catch((error) => {
  emit({ ok: false, errors: [error.message] }, 1);
});
