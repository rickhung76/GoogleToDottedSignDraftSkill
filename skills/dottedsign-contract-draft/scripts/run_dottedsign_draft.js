#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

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

function emit(result, exitCode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCode);
}

function usage() {
  return [
    "Usage: node scripts/run_dottedsign_draft.js <request.json> [--send] [--credentials-file <credentials.json>] [--token-file <token.json>] [--expect <expected.json>] [--skip-verify]",
    "",
    "Runs the DottedSign REST draft flow:",
    "1. create_access_token.js",
    "2. create_sign_task.js",
    "3. verify_sign_task.js",
    "",
    "By default this is a dry-run. Add --send to create a real draft sign task."
  ].join("\n");
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
}

function writeJson(filePath, data) {
  const outPath = path.resolve(filePath);
  fs.writeFileSync(outPath, `${JSON.stringify(data, null, 2)}\n`);
  return outPath;
}

function parseJsonMaybe(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch (_error) {
    return text;
  }
}

function runNode(scriptPath, args) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: process.env
  });
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: parseJsonMaybe((result.stdout || "").trim()),
    stderr: (result.stderr || "").trim()
  };
}

function compactText(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

function compactCcInfos(ccInfos) {
  const compacted = [];
  for (const entry of ccInfos || []) {
    const name = compactText(entry.name);
    const email = compactText(entry.email);
    if (!name || !email) continue;
    compacted.push({ name, email });
  }
  return compacted;
}

function resolveFileName(request) {
  if (request.file_name || request.fileName) return request.file_name || request.fileName;
  const base64JsonPath = request.base64_json_path || request.base64JsonPath;
  if (!base64JsonPath) return "";
  const base64Json = readJson(base64JsonPath);
  return base64Json.fileName || "";
}

function resolveSigner(request) {
  const signer = request.signer || {};
  return {
    name: compactText(signer.name || request.signer_name || request.signerName),
    email: compactText(signer.email || request.signer_email || request.signerEmail)
  };
}

function resolveSignatureField(request) {
  const fieldSettings = Array.isArray(request.field_settings) ? request.field_settings : [];
  const existing = fieldSettings.find((field) => field.field_type === "signature");
  if (existing) {
    return {
      field_type: existing.field_type,
      page: existing.page,
      coord: existing.coord
    };
  }

  const signature = request.signature_field || request.signatureField || {};
  return {
    field_type: signature.field_type || signature.fieldType || "signature",
    page: Number(signature.page ?? 3),
    coord: signature.coord || DEFAULT_SIGNATURE_COORD
  };
}

function buildExpected(request) {
  const start = request.start ?? false;
  if (start !== false) {
    throw new Error("run_dottedsign_draft.js only supports draft mode with start=false");
  }

  return {
    status: "draft",
    file_name: resolveFileName(request),
    has_order: request.has_order ?? false,
    signer: resolveSigner(request),
    cc_infos: compactCcInfos(request.cc_infos || request.task_setting?.cc_infos || []),
    signature_field: resolveSignatureField(request)
  };
}

function taskIdFromCreateResult(result) {
  const data = result?.data;
  return data?.data?.task_id || data?.task_id || result?.task_id || null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length < 1) {
    emit({ ok: Boolean(args.help), usage: usage() }, args.help ? 0 : 2);
  }

  const scriptDir = __dirname;
  const requestPath = path.resolve(args._[0]);
  const request = readJson(requestPath);
  const send = Boolean(args.send);
  const tokenFile = path.resolve(args["token-file"] || "/tmp/dottedsign-token.json");
  const createOut = path.resolve(args["create-out"] || "/tmp/dottedsign-create-result.json");
  const verifyOut = path.resolve(args["verify-out"] || "/tmp/dottedsign-verify-result.json");
  const expectedOut = path.resolve(args["expect-out"] || "/tmp/dottedsign-expected.json");
  const result = {
    ok: false,
    dry_run: !send,
    request: requestPath,
    token_file: tokenFile,
    steps: {}
  };

  const accessArgs = [];
  if (args["credentials-file"]) {
    accessArgs.push("--credentials-file", path.resolve(args["credentials-file"]));
  }
  if (send) accessArgs.push("--send");
  accessArgs.push("--out", tokenFile);
  result.steps.create_access_token = runNode(
    path.join(scriptDir, "create_access_token.js"),
    accessArgs
  );
  if (!result.steps.create_access_token.ok) {
    emit(result, 1);
  }

  const createArgs = [requestPath];
  if (send) {
    createArgs.push("--send", "--token-file", tokenFile, "--out", createOut);
  }
  result.steps.create_sign_task = runNode(
    path.join(scriptDir, "create_sign_task.js"),
    createArgs
  );
  if (!result.steps.create_sign_task.ok) {
    emit(result, 1);
  }

  if (!send) {
    result.ok = true;
    result.next = "Review dry-run output, then run again with --send to create and verify a draft.";
    emit(result, 0);
  }

  const taskId = taskIdFromCreateResult(result.steps.create_sign_task.stdout);
  result.task_id = taskId;
  if (!taskId) {
    result.error = "Could not find task_id in create_sign_task.js output";
    emit(result, 1);
  }

  if (args["skip-verify"]) {
    result.ok = true;
    result.next = "Verification skipped by --skip-verify.";
    emit(result, 0);
  }

  let expectPath = args.expect ? path.resolve(args.expect) : "";
  if (!expectPath) {
    expectPath = writeJson(expectedOut, buildExpected(request));
  }
  result.expect_file = expectPath;

  result.steps.verify_sign_task = runNode(path.join(scriptDir, "verify_sign_task.js"), [
    String(taskId),
    "--token-file",
    tokenFile,
    "--expect",
    expectPath,
    "--out",
    verifyOut
  ]);
  result.verify_out = verifyOut;
  result.ok = result.steps.verify_sign_task.ok;
  emit(result, result.ok ? 0 : 1);
}

main().catch((error) => {
  emit({ ok: false, errors: [error.message] }, 1);
});
