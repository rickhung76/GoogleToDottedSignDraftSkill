#!/usr/bin/env node

const fs = require("fs");

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, "utf8"));
}

function value(row, key) {
  const raw = row[key];
  if (raw === undefined || raw === null) return "";
  return String(raw).trim();
}

function compactJoin(parts) {
  return parts.map((part) => String(part || "").trim()).filter(Boolean).join(" ");
}

function emit(result, exitCode) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(exitCode);
}

function main() {
  const [, , rowPath, configPath] = process.argv;
  if (!rowPath || !configPath) {
    emit(
      {
        ok: false,
        errors: [
          "Usage: node scripts/build_contract_payload.js <row.json> <workflow-config.json>"
        ]
      },
      2
    );
  }

  const row = readJson(rowPath);
  const config = readJson(configPath);
  const errors = [];
  const warnings = [];

  const requiredColumns = config.row_mapping?.required_columns || [];
  for (const column of requiredColumns) {
    if (!value(row, column)) {
      errors.push(`Missing required column value: ${column}`);
    }
  }

  const statusColumn = config.sheet?.status_column;
  const status = statusColumn ? value(row, statusColumn).toUpperCase() : "";
  const blockedStatuses = new Set(
    (config.row_mapping?.already_processed_statuses || []).map((item) =>
      String(item).toUpperCase()
    )
  );
  if (status && blockedStatuses.has(status)) {
    errors.push(`Row already appears processed: ${statusColumn}=${status}`);
  }

  const partyParts = config.row_mapping?.party_name_parts || [];
  const partyName = compactJoin(partyParts.map((column) => value(row, column)));
  if (!partyName) {
    errors.push("Could not compose party name from row_mapping.party_name_parts");
  }

  const signers = [];
  for (const signerConfig of config.signers || []) {
    const name = value(row, signerConfig.name_column);
    const email = value(row, signerConfig.email_column);
    const role = value(row, signerConfig.role_column);

    if (signerConfig.required && (!name || !email)) {
      errors.push(
        `Missing required signer fields: ${signerConfig.name_column}, ${signerConfig.email_column}`
      );
    }

    if (name || email || role) {
      if (!email) {
        errors.push(`Signer "${name || role || "unknown"}" is missing email`);
      }
      signers.push({ name, email, role });
    }
  }

  const fileId = value(row, config.drive?.file_id_column);
  const documentKey = value(row, config.drive?.document_key_column);
  const fileName = value(row, config.drive?.file_name_column);
  if (!fileId && !documentKey && !fileName) {
    errors.push("No Drive lookup value found: need file ID, document key, or file name");
  }
  if (!fileId) {
    warnings.push("No drive_file_id found; Drive search fallback will be needed");
  }

  const titleParts = config.dottedsign?.title_parts || ["party_name"];
  const title = compactJoin(
    titleParts.map((part) => {
      if (part === "party_name") return partyName;
      return value(row, part);
    })
  );

  const payload = {
    sheet: {
      spreadsheet_id: config.sheet?.spreadsheet_id,
      worksheet: config.sheet?.worksheet,
      row_id: value(row, config.row_mapping?.row_id_column)
    },
    contract: {
      action: value(row, config.row_mapping?.action_column) || "create_draft",
      mode: config.dottedsign?.mode || "draft",
      title,
      party_name: partyName,
      status
    },
    document: {
      drive_folder_id: config.drive?.folder_id,
      drive_file_id: fileId,
      document_key: documentKey,
      file_name: fileName,
      preferred_export_mime_type: config.drive?.preferred_export_mime_type
    },
    signers
  };

  if (errors.length) {
    emit({ ok: false, errors, warnings, payload }, 1);
  }

  emit(
    {
      ok: true,
      warnings,
      summary: {
        party_name: partyName,
        title,
        document: fileName || documentKey || fileId,
        signer_count: signers.length,
        mode: payload.contract.mode
      },
      payload
    },
    0
  );
}

main();
