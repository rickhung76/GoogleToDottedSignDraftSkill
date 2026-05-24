---
name: dottedsign-contract-draft
description: Use when the user asks Codex to create or upload a DottedSign contract draft from a Google Sheet row, such as "點點簽合約草稿 row11", "啟動點點簽 action: row11", or "create DottedSign draft from row 11".
---

# DottedSign Contract Draft

Use this skill to run a conversation-started workflow that turns one Google Sheet row into a DottedSign contract draft.

Do not treat this as an automatic Google Sheet event trigger. The user starts the workflow from the Codex conversation.

## Required Inputs

- Target row reference, such as `row11`, `row 11`, or `action: row11`.
- Workflow configuration. Use `references/workflow-config.default.json` for the Aiworks production flow unless the user explicitly provides a local override.
- Access to Google Sheet and Google Drive tools.
- DottedSign REST API credentials available in `~/.config/dottedsign-contract-draft/credentials.json` or environment variables.

If any required ID, mapping, Google connector, or REST credential is missing, stop and ask for the missing setup item before calling DottedSign.

## References

Read these only when needed:

- `references/sheet-schema.md`: Sheet columns and validation rules.
- `references/workflow-config.default.json`: Default Aiworks Sheet, Drive folder, column mapping, CC mapping, signature field, and DottedSign draft settings.
- `references/workflow-config.example.json`: Machine-readable mapping template.
- `references/dottedsign-rest-api.md`: DottedSign REST script sequence and verification rules.
- `references/credentials.example.json`: Local credentials file template.
- `references/sign-task-request.example.json`: Request shape for the REST script path.

## First-Time Setup

When the user asks to install, initialize, configure, or complete first-time setup for this skill:

1. Run `scripts/setup_credentials.js`.
   - This creates `~/.config/dottedsign-contract-draft/credentials.json` from `references/credentials.example.json`.
   - If the file already exists, preserve it.
   - Ask the user to fill `client_id` and `client_secret` in that local file.

2. Run `scripts/check_setup.js`.
   - If checks fail, report the missing item and stop.
   - Never print credential values.

3. Verify Google Drive connector access.
   - Read the header row from the configured spreadsheet in `references/workflow-config.default.json`.
   - List the configured Drive folder.
   - If the Google Drive connector is unavailable, tell the user to install/authorize the Codex Google Drive connector.

After these checks pass, tell the user they can run prompts like `請用 $dottedsign-contract-draft 根據 row 106 建立點點簽草稿並驗證`.

## Workflow

1. Parse the row reference.
   - Accept `row11`, `row 11`, `第 11 列`, and `action: row11`.
   - Confirm the row number if the prompt contains more than one candidate.

2. Load the workflow configuration.
   - Prefer `references/workflow-config.default.json`.
   - If `references/workflow-config.local.json` exists and the user explicitly wants an override, use it instead.
   - Use the configured spreadsheet, worksheet, header row, Drive folder, filename template, signer mapping, CC mapping, and DottedSign draft settings.
   - Use `references/workflow-config.example.json` only as a schema for creating a new workflow variant.

3. Read the target Google Sheet row.
   - Read the header row and the target row.
   - Build a key/value row object using the header names exactly.
   - Do not infer renamed columns silently; if a configured column is missing, report it.

4. Validate and normalize the row.
   - Required fields must be present.
   - Compose the party name from configured `party_name_parts`.
   - Build signer records from configured signer column groups.
   - If a `contract_status` or equivalent status column already indicates a completed DottedSign draft/task, stop and ask before creating another one.
   - For deterministic validation, use `scripts/build_contract_payload.js` when a row JSON and config JSON are available locally.

5. Locate the Drive document.
   - Prefer a configured `drive_file_id` column.
   - If no file ID is available, build the filename from `drive.file_name_template` when configured.
   - Search inside the configured Drive folder using the exact filename first, then `document_key` or the composed party name.
   - If search returns zero results, stop with a clear error.
   - If search returns more than one plausible result, ask the user to choose.
   - Confirm whether DottedSign requires a PDF. If the source is Google Docs or DOCX and DottedSign requires PDF, export or convert before uploading.

6. Prepare a confirmation summary before calling DottedSign.
   - Show row number, party name, document name or ID, signer list, DottedSign action, and whether the action is draft-only or send.
   - Default to draft-only mode.
   - Do not send signing invitations unless the user explicitly asks for send mode and confirms.

7. Create the DottedSign draft through the REST runner.
   - Use the Google Drive connector to fetch/export the Drive document with `download_raw_file=true`.
   - Prefer the connector response's `b64_string`; save the connector response JSON to `/tmp`, then convert it with `scripts/drive_fetch_to_base64.js`.
   - If and only if a real local PDF path is already available, convert it with `scripts/pdf_to_base64.js`.
   - Do not use `curl`, browser automation, `drive.google.com`, or temporary `oaiusercontent.com` URLs to download Drive files; Codex runtimes often cannot resolve those hosts.
   - Build a request JSON using `references/sign-task-request.example.json`.
   - Include CC recipients from `cc_recipients`; skip blank optional CC rows, but stop if a required CC is incomplete.
   - Dry-run `scripts/run_dottedsign_draft.js <request.json>` first.
   - Only run `scripts/run_dottedsign_draft.js <request.json> --send` after explicit user confirmation.
   - The runner automatically calls `scripts/create_access_token.js`, `scripts/create_sign_task.js`, and `scripts/verify_sign_task.js`.
   - By default, `create_access_token.js` reads `~/.config/dottedsign-contract-draft/credentials.json`.
   - The request must keep `start: false` unless the user explicitly asks to send signing invitations.
   - Never write access tokens, client secrets, or long-lived base64 payloads into the repo.

8. Verify the created task.
   - Prefer the verification result produced by `scripts/run_dottedsign_draft.js <request.json> --send`.
   - If debugging a specific existing task, run `scripts/verify_sign_task.js <task_id> --token-file /tmp/dottedsign-token.json`.
   - When possible, pass an expected JSON file to verify status, signer, CCs, filename, and signature field coordinates.
   - Confirm `status: draft` before reporting success for draft creation.

9. Return the result.
   - Include DottedSign task or draft ID, draft URL if available, document name, and signer summary.
   - If Sheet write access is available and enabled, update status columns such as `contract_status`, `dottedsign_task_id`, `dottedsign_draft_url`, `last_error`, and `updated_at`.
   - If Sheet write access is unavailable, provide the values that should be written back.

## Safety Rules

- Always confirm before calling DottedSign.
- Never expose credentials, API keys, client secrets, REST access tokens, or token file contents in the response.
- Never create credentials files inside `.agents`, `skills`, or the repo.
- Prefer exact file IDs over fuzzy filename matching.
- Stop on ambiguous Drive matches.
- Stop if required signer email fields are missing.
- Stop if a row appears already processed, unless the user explicitly requests a duplicate draft.

## Common Prompts

- `請用 $dottedsign-contract-draft 啟動點點簽合約草稿 action: row11`
- `用 row 11 幫我建立 DottedSign 草稿`
- `幫我檢查 row11 是否可以送到點點簽建立草稿`
