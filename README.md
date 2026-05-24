# DottedSign Contract Draft Skill

This repo contains a Codex skill for creating DottedSign contract drafts from a Google Sheet row.

The workflow is started from a Codex conversation:

```text
請用 $dottedsign-contract-draft 根據 row 106 建立點點簽草稿並驗證
```

## Quick Start

### 1. Install The Skill

Ask Codex to install this skill from the GitHub repo URL:

```text
請從這個 GitHub repo 安裝 Codex skill：
https://github.com/<ORG>/<REPO>/tree/main/skills/dottedsign-contract-draft
```

After installation, restart Codex so the new skill is loaded.

### 2. Complete First-Time Setup

In Codex, run:

```text
請用 $dottedsign-contract-draft 完成首次設定
```

Codex will create a local credentials template at:

```text
~/.config/dottedsign-contract-draft/credentials.json
```

Fill in the real DottedSign REST API credentials:

```json
{
  "client_id": "YOUR_DOTTEDSIGN_CLIENT_ID",
  "client_secret": "YOUR_DOTTEDSIGN_CLIENT_SECRET",
  "refresh_token": "86400"
}
```

Do not commit this credentials file.

## What The User Still Needs

- A Google account that can access the target Sheet and Drive folder.
- The Codex Google Drive connector installed and authorized.
- DottedSign REST API client credentials.

Codex should guide these checks during first-time setup.

## Drive PDF Handling

The skill does not require Codex to download Drive PDFs through `drive.google.com` or temporary download URLs. It uses the Google Drive connector's raw fetch response and converts the returned `b64_string` into the base64 JSON required by DottedSign.

## Included Skill

```text
skills/dottedsign-contract-draft/
```

Detailed installation notes are in:

```text
安裝教學.md
```
