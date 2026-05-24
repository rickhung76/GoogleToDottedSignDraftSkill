#!/usr/bin/env node

const fs = require("fs");
const https = require("https");
const path = require("path");

const DEFAULT_SIGNATURE_COORD = [
  82.63705658164763,
  440.0421797126943,
  182.63705658164764,
  467.81995749047206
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

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
}

function emit(result, exitCode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCode);
}

function usage() {
  return [
    "Usage: node scripts/create_sign_task.js <request.json> [--dry-run] [--send] [--token-file <token.json>] [--out <result.json>]",
    "",
    "Creates a DottedSign draft through POST /v1/sign_tasks.",
    "By default this script runs as dry-run. Add --send to call the API.",
    "Requires DOTTEDSIGN_ACCESS_TOKEN or --token-file when --send is used."
  ].join("\n");
}

function compactText(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

function compactCcInfos(ccInfos, warnings) {
  const compacted = [];
  for (const entry of ccInfos || []) {
    const name = compactText(entry.name);
    const email = compactText(entry.email);
    if (!name && !email) continue;
    if (!name || !email) {
      warnings.push(`Skipped incomplete CC entry: ${JSON.stringify(entry)}`);
      continue;
    }
    compacted.push({ email, name });
  }
  return compacted;
}

function resolveBase64(input) {
  let fileName = input.file_name || input.fileName || "";
  let base64File = input.base64_file || input.base64Content || "";
  const base64JsonPath = input.base64_json_path || input.base64JsonPath;

  if (base64JsonPath) {
    const base64Json = readJson(base64JsonPath);
    fileName = fileName || base64Json.fileName;
    base64File = base64File || base64Json.base64Content || base64Json.base64_file;
  }

  return {
    fileName: compactText(fileName),
    base64File: compactText(base64File)
  };
}

function resolveDeadline(input) {
  const taskSetting = input.task_setting || {};
  if (input.deadline !== undefined) return input.deadline;
  if (taskSetting.deadline !== undefined) return taskSetting.deadline;

  const days = Number(input.deadline_days ?? input.deadlineDays ?? 7);
  if (!Number.isFinite(days) || days <= 0) {
    throw new Error("deadline_days must be a positive number");
  }

  return Math.floor(Date.now() / 1000) + Math.round(days * 24 * 60 * 60);
}

function resolveFieldSettings(input) {
  if (Array.isArray(input.field_settings)) return input.field_settings;

  const signature = input.signature_field || input.signatureField || {};
  const coord = signature.coord || DEFAULT_SIGNATURE_COORD;
  if (!Array.isArray(coord) || coord.length !== 4 || coord.some((item) => !Number.isFinite(Number(item)))) {
    throw new Error("signature_field.coord must be an array of four numbers");
  }

  return [
    {
      field_type: signature.field_type || signature.fieldType || "signature",
      coord: coord.map(Number),
      page: Number(signature.page ?? 3)
    }
  ];
}

function buildPayload(input) {
  const warnings = [];
  const errors = [];
  const { fileName, base64File } = resolveBase64(input);
  const signer = input.signer || {};
  const signerName = compactText(signer.name || input.signer_name || input.signerName);
  const signerEmail = compactText(signer.email || input.signer_email || input.signerEmail);
  const taskSettingInput = input.task_setting || {};
  const ccInfos = compactCcInfos(input.cc_infos || taskSettingInput.cc_infos || [], warnings);

  if (!fileName) errors.push("Missing file_name or fileName");
  if (!base64File) errors.push("Missing base64_file, base64Content, or base64_json_path");
  if (!signerName) errors.push("Missing signer.name");
  if (!signerEmail) errors.push("Missing signer.email");

  const deadline = resolveDeadline(input);
  const fieldSettings = resolveFieldSettings(input);
  const taskSetting = {
    ...taskSettingInput,
    message: input.message ?? taskSettingInput.message,
    receiver_lang: input.receiver_lang ?? taskSettingInput.receiver_lang ?? "en",
    owner_informable: input.owner_informable ?? taskSettingInput.owner_informable ?? false,
    deadline,
    cc_infos: ccInfos
  };

  const payload = {
    has_order: input.has_order ?? false,
    start: input.start ?? false,
    task_setting: taskSetting,
    base64_file: base64File,
    file_name: fileName,
    stages: [
      {
        stage_setting: {
          informable: false,
          reviewed_skip_confirm: true,
          ...(input.stage_setting || {})
        },
        name: signerName,
        email: signerEmail,
        field_settings: fieldSettings
      }
    ]
  };

  return { payload, warnings, errors };
}

function redactedPayload(payload) {
  return {
    ...payload,
    base64_file: `<redacted base64, ${payload.base64_file.length} chars>`
  };
}

function accessTokenFromData(data) {
  if (!data || typeof data !== "object") return "";
  return data.access_token || data.data?.access_token || data.token?.access_token || "";
}

function resolveAccessToken(args) {
  if (process.env.DOTTEDSIGN_ACCESS_TOKEN) return process.env.DOTTEDSIGN_ACCESS_TOKEN;

  const tokenFile = args["token-file"] || process.env.DOTTEDSIGN_ACCESS_TOKEN_FILE;
  if (!tokenFile) return "";

  const data = readJson(tokenFile);
  return accessTokenFromData(data);
}

function postJson(urlString, token, payload) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        method: "POST",
        hostname: url.hostname,
        path: `${url.pathname}${url.search}`,
        headers: {
          Authorization: `Bearer ${token}`,
          accept: "application/json",
          "content-type": "application/json",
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length < 1) {
    emit({ ok: Boolean(args.help), usage: usage() }, args.help ? 0 : 2);
  }

  const input = readJson(args._[0]);
  const { payload, warnings, errors } = buildPayload(input);
  if (errors.length) {
    emit({ ok: false, errors, warnings, payload: redactedPayload(payload) }, 1);
  }

  const shouldSend = Boolean(args.send);
  if (!shouldSend) {
    emit(
      {
        ok: true,
        dry_run: true,
        warnings,
        endpoint: input.endpoint || "https://api.dottedsign.com/v1/sign_tasks",
        payload: redactedPayload(payload),
        next: "Review the payload, then run again with --send --token-file /tmp/dottedsign-token.json."
      },
      0
    );
  }

  const token = resolveAccessToken(args);
  if (!token) {
    emit(
      {
        ok: false,
        errors: ["Missing DOTTEDSIGN_ACCESS_TOKEN or --token-file"],
        warnings
      },
      2
    );
  }

  const endpoint = input.endpoint || "https://api.dottedsign.com/v1/sign_tasks";
  const response = await postJson(endpoint, token, payload);
  const ok = response.statusCode >= 200 && response.statusCode < 300;
  const result = {
    ok,
    statusCode: response.statusCode,
    warnings,
    data: response.data
  };

  if (args.out) {
    fs.writeFileSync(path.resolve(args.out), `${JSON.stringify(result, null, 2)}\n`);
  }

  emit(result, ok ? 0 : 1);
}

main().catch((error) => {
  emit({ ok: false, errors: [error.message] }, 1);
});
