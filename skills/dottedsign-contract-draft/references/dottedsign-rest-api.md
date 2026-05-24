# DottedSign REST API Flow

Use REST scripts for all DottedSign work in this workflow.

Google Sheet and Google Drive access still use the Google Drive connector.

## Scripts

| Step | Script | Purpose |
| --- | --- | --- |
| Setup | `scripts/setup_credentials.js` | Creates the local credentials template at `~/.config/dottedsign-contract-draft/credentials.json`. |
| Setup | `scripts/check_setup.js` | Checks local credentials, default config, and bundled scripts without calling external APIs. |
| 1 | `scripts/drive_fetch_to_base64.js` | Preferred path. Converts a Google Drive connector raw fetch response containing `b64_string` into base64 JSON. |
| Fallback | `scripts/pdf_to_base64.js` | Converts a local PDF file to base64 JSON when a real local PDF path already exists. |
| 2 | `scripts/run_dottedsign_draft.js` | Primary entrypoint. Gets an access token, creates the draft sign task, and verifies it. |
| Helper | `scripts/create_access_token.js` | Low-level token helper used by the runner. |
| Helper | `scripts/create_sign_task.js` | Low-level `POST /v1/sign_tasks` helper used by the runner. |
| Helper | `scripts/verify_sign_task.js` | Low-level verification helper used by the runner. |

## Local Credentials File

Default path:

```text
~/.config/dottedsign-contract-draft/credentials.json
```

Format:

```json
{
  "client_id": "YOUR_DOTTEDSIGN_CLIENT_ID",
  "client_secret": "YOUR_DOTTEDSIGN_CLIENT_SECRET",
  "refresh_token": "86400"
}
```

Set permissions:

```bash
chmod 700 ~/.config/dottedsign-contract-draft
chmod 600 ~/.config/dottedsign-contract-draft/credentials.json
```

`create_access_token.js` reads credentials in this order:

1. `--credentials-file <path>`
2. `DOTTEDSIGN_CREDENTIALS_FILE`
3. `~/.config/dottedsign-contract-draft/credentials.json`
4. `DOTTEDSIGN_CLIENT_ID` / `DOTTEDSIGN_CLIENT_SECRET`

Do not store real credentials in the repo, request JSON, workflow config, or docs.

Create the local template:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/setup_credentials.js
```

After filling `client_id` and `client_secret`, check the local setup:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/check_setup.js
```

## Prepare Request

Prefer preparing PDF base64 from the Google Drive connector response.

1. Use the Google Drive connector to fetch the target PDF with `download_raw_file=true`.
2. Save the full connector response JSON to `/tmp/drive-fetch.json`.
3. Convert the connector response:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/drive_fetch_to_base64.js /tmp/drive-fetch.json --out /tmp/contract-base64.json
```

Do not use `curl`, browser automation, `drive.google.com`, or temporary `oaiusercontent.com` download URLs. Many Codex runtimes do not have outbound DNS/network access for those hosts, while the Google Drive connector can return `b64_string` directly.

If a real local PDF path already exists, this fallback is also supported:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/pdf_to_base64.js /path/to/contract.pdf --out /tmp/contract-base64.json
```

Prepare a request JSON from `references/sign-task-request.example.json`.

Dry-run:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/run_dottedsign_draft.js /tmp/request.json
```

Create and verify a real draft:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/run_dottedsign_draft.js /tmp/request.json --send
```

`run_dottedsign_draft.js` reads the local credentials file through `create_access_token.js`, writes the temporary token to `/tmp/dottedsign-token.json`, calls `create_sign_task.js`, then calls `verify_sign_task.js`.

The request must use `start: false` for draft-only creation. The runner rejects non-draft requests.

Optional flags:

- `--credentials-file <path>`: override the default local credentials file.
- `--token-file <path>`: override the temporary token output path.
- `--expect <path>`: provide explicit verification expectations.
- `--skip-verify`: create the draft without verification, only for debugging.

## Manual Debug Commands

The runner is the normal entrypoint. Use the low-level scripts only when debugging a specific stage.

Create a token file:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/create_access_token.js --send --out /tmp/dottedsign-token.json
```

The token file is a temporary secret. Keep it in `/tmp` and do not commit it.

Send a prepared request directly:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/create_sign_task.js /tmp/request.json --send --token-file /tmp/dottedsign-token.json --out /tmp/dottedsign-create-result.json
```

Verify an existing task:

Create an expected JSON when known:

```json
{
  "status": "draft",
  "file_name": "Aiworks 服務合約_丁小資_2026-05-10.pdf",
  "has_order": false,
  "signer": {
    "name": "丁小資",
    "email": "caridee@aiworks.tw"
  },
  "cc_infos": [
    {
      "name": "Caridee",
      "email": "raya03072003@gmail.com"
    },
    {
      "name": "Caridee",
      "email": "caridee@aiworks.tw"
    }
  ],
  "signature_field": {
    "field_type": "signature",
    "page": 3,
    "coord": [
      82.63705658164763,
      440.0421797126943,
      182.63705658164764,
      467.81995749047206
    ]
  }
}
```

Run:

```bash
node .agents/skills/dottedsign-contract-draft/scripts/verify_sign_task.js 4807486 --token-file /tmp/dottedsign-token.json --expect /tmp/dottedsign-row106-expected.json --out /tmp/dottedsign-row106-verify.json
```

The script calls:

```text
GET https://api.dottedsign.com/v1/sign_tasks?task_id=<task_id>
GET https://api.dottedsign.com/v1/sign_tasks/read?task_id=<task_id>
```

Success requires both HTTP responses to be 2xx and every expected-value check to pass.

## Page Indexing

DottedSign API page numbers are 0-based. `page: 3` means the fourth page of the PDF.
