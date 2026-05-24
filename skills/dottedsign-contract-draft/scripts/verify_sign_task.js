#!/usr/bin/env node

const fs = require("fs");
const https = require("https");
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

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
}

function emit(result, exitCode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCode);
}

function usage() {
  return [
    "Usage: node scripts/verify_sign_task.js <task-id> --token-file <token.json> [--expect <expected.json>] [--out <result.json>]",
    "",
    "Verifies a DottedSign sign task through REST APIs:",
    "- GET /v1/sign_tasks?task_id=<task-id>",
    "- GET /v1/sign_tasks/read?task_id=<task-id>",
    "",
    "Expected JSON can include: status, file_name, has_order, signer, cc_infos, signature_field."
  ].join("\n");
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

function getJson(pathname, token) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: "GET",
        hostname: "api.dottedsign.com",
        path: pathname,
        headers: {
          Authorization: `Bearer ${token}`,
          accept: "application/json"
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
          resolve({ statusCode: res.statusCode, data });
        });
      }
    );

    req.on("error", reject);
    req.end();
  });
}

function taskData(response) {
  return response?.data?.data || {};
}

function signStage(task) {
  return (task.details || []).find((detail) => detail.stage_type === "sign") || {};
}

function signatureField(stage) {
  return (stage.field_settings || []).find((field) => field.field_type === "signature") || {};
}

function sameNumber(a, b, tolerance = 0.000001) {
  return Math.abs(Number(a) - Number(b)) <= tolerance;
}

function sameCoord(actual, expected) {
  if (!Array.isArray(actual) || !Array.isArray(expected)) return false;
  if (actual.length !== expected.length) return false;
  return actual.every((value, index) => sameNumber(value, expected[index]));
}

function includeCcInfos(actualCcInfos, expectedCcInfos) {
  const actual = (actualCcInfos || []).map((item) => `${item.name || ""}<${item.email || ""}>`);
  return (expectedCcInfos || []).every((item) =>
    actual.includes(`${item.name || ""}<${item.email || ""}>`)
  );
}

function addCheck(checks, name, pass, actual, expected) {
  checks.push({ name, pass: Boolean(pass), actual, expected });
}

function verify(task, readTask, expected) {
  const checks = [];
  const stage = signStage(readTask);
  const field = signatureField(stage);

  if (expected.status !== undefined) {
    addCheck(checks, "status", task.status === expected.status, task.status, expected.status);
  }
  if (expected.file_name !== undefined) {
    addCheck(checks, "file_name", task.file_name === expected.file_name, task.file_name, expected.file_name);
  }
  if (expected.has_order !== undefined) {
    addCheck(checks, "has_order", task.has_order === expected.has_order, task.has_order, expected.has_order);
  }
  if (expected.signer) {
    if (expected.signer.name !== undefined) {
      addCheck(checks, "signer.name", stage.name === expected.signer.name, stage.name, expected.signer.name);
    }
    if (expected.signer.email !== undefined) {
      addCheck(checks, "signer.email", stage.email === expected.signer.email, stage.email, expected.signer.email);
    }
  }
  if (expected.cc_infos) {
    addCheck(
      checks,
      "cc_infos",
      includeCcInfos(task.task_setting?.cc_infos, expected.cc_infos),
      task.task_setting?.cc_infos || [],
      expected.cc_infos
    );
  }
  if (expected.signature_field) {
    if (expected.signature_field.field_type !== undefined) {
      addCheck(
        checks,
        "signature_field.field_type",
        field.field_type === expected.signature_field.field_type,
        field.field_type,
        expected.signature_field.field_type
      );
    }
    if (expected.signature_field.page !== undefined) {
      addCheck(
        checks,
        "signature_field.page",
        field.page === expected.signature_field.page,
        field.page,
        expected.signature_field.page
      );
    }
    if (expected.signature_field.coord !== undefined) {
      addCheck(
        checks,
        "signature_field.coord",
        sameCoord(field.coord, expected.signature_field.coord),
        field.coord,
        expected.signature_field.coord
      );
    }
  }

  return checks;
}

function summary(task, readTask) {
  const stage = signStage(readTask);
  const field = signatureField(stage);
  return {
    task_id: task.task_id,
    file_name: task.file_name,
    status: task.status,
    has_order: task.has_order,
    signer: {
      name: stage.name,
      email: stage.email,
      status: stage.status
    },
    cc_infos: task.task_setting?.cc_infos || [],
    deadline: task.task_setting?.deadline,
    signature_field: {
      field_type: field.field_type,
      page: field.page,
      coord: field.coord
    }
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args._.length < 1) {
    emit({ ok: Boolean(args.help), usage: usage() }, args.help ? 0 : 2);
  }

  const taskId = args._[0];
  const token = resolveAccessToken(args);
  if (!token) {
    emit({ ok: false, errors: ["Missing DOTTEDSIGN_ACCESS_TOKEN or --token-file"] }, 2);
  }

  const getTaskResponse = await getJson(`/v1/sign_tasks?task_id=${encodeURIComponent(taskId)}`, token);
  const readTaskResponse = await getJson(`/v1/sign_tasks/read?task_id=${encodeURIComponent(taskId)}`, token);
  const task = taskData(getTaskResponse);
  const readTask = taskData(readTaskResponse);
  const expected = args.expect ? readJson(args.expect) : {};
  const checks = verify(task, readTask, expected);
  const httpOk =
    getTaskResponse.statusCode >= 200 &&
    getTaskResponse.statusCode < 300 &&
    readTaskResponse.statusCode >= 200 &&
    readTaskResponse.statusCode < 300;
  const checksOk = checks.every((check) => check.pass);
  const result = {
    ok: httpOk && checksOk,
    task_id: Number(taskId),
    http: {
      get_task_status: getTaskResponse.statusCode,
      read_task_status: readTaskResponse.statusCode
    },
    summary: summary(task, readTask),
    checks
  };

  if (args.out) {
    fs.writeFileSync(path.resolve(args.out), `${JSON.stringify(result, null, 2)}\n`);
  }

  emit(result, result.ok ? 0 : 1);
}

main().catch((error) => {
  emit({ ok: false, errors: [error.message] }, 1);
});
