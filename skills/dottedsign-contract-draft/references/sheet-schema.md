# Sheet Schema

The workflow expects one header row and one contract request per data row.

## Recommended Columns

| Column | Required | Purpose |
| --- | --- | --- |
| `row_id` | Optional | Stable business row ID if different from the Sheet row number. |
| `contract_status` | Recommended | Processing status such as `READY`, `DRAFT_CREATED`, or `FAILED`. |
| `contract_action` | Recommended | Requested action, usually `create_draft`. |
| `party_type` | Optional | Category or role for the signing party. |
| `party_name_primary` | Required | Main party/company/person name. |
| `party_name_secondary` | Optional | Secondary name or department. |
| `party_tax_id` | Optional | Tax ID or registration number. |
| `document_key` | Recommended | Stable key used to find the Drive document. |
| `drive_file_id` | Recommended | Exact Google Drive file ID. Prefer this over filename search. |
| `drive_file_name` | Optional | Expected document filename for user-facing confirmation. |
| `signer_1_name` | Required | First signer name. |
| `signer_1_email` | Required | First signer email. |
| `signer_1_role` | Optional | First signer role. |
| `signer_2_name` | Optional | Second signer name. |
| `signer_2_email` | Optional | Second signer email. |
| `signer_2_role` | Optional | Second signer role. |
| `dottedsign_task_id` | Optional | DottedSign draft/task ID after creation. |
| `dottedsign_draft_url` | Optional | DottedSign draft URL after creation. |
| `last_error` | Optional | Last processing error. |
| `updated_at` | Optional | Last workflow update timestamp. |

## Status Rules

- `READY`: Safe to process.
- `DRAFT_CREATED`: A DottedSign draft already exists. Stop before duplicating.
- `SENT`: Signing request has already been sent. Stop before duplicating.
- `FAILED`: Safe to retry after checking `last_error`.

## Party Name Rules

The default party name is built by joining non-empty configured `party_name_parts`.

Example:

```text
party_type + party_name_primary + party_tax_id
```

If business naming rules are stricter, update `row_mapping.party_name_parts` in the workflow config.

## Drive Matching Rules

Use this priority:

1. `drive_file_id`
2. `document_key` inside the configured Drive folder
3. composed party name inside the configured Drive folder
4. `drive_file_name` inside the configured Drive folder

Stop and ask the user if more than one plausible file is found.
