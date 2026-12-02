# LMSprint on any site — design

## Why
LMSprint only worked on the IIIT Kottayam LMS. Many sites list lots of files
(e.g. pw.live question-paper pages) and the scanner found nothing there because
the files are Google Drive viewer links on another domain, all labelled
"Download PDF".

## Goals
- Work on any http(s) page the popup is opened on.
- Detect direct file links on any host (CDN, S3, …), plus embedded files.
- Turn Google Drive file links and Docs/Slides/Sheets links into direct downloads.
- Name files from surrounding context (table row, list item, heading) when the
  link text is generic.
- Keep the Moodle `view.php` resolution for LMS pages.

## Non-goals
- Google Drive folders (need Google auth API) — skipped and counted.
- Private Drive files / files above Drive's virus-scan limit (~100 MB): Google
  serves a warning page instead; not worked around.
- Images, video, audio.

## Approaches
1. Site-specific adapters (pw.live, Moodle, …) — doesn't scale to "any site".
2. **Generic scanner + Google link rewriting + context naming (chosen)** — one
   path for every site, with a Moodle branch that only fires on Moodle pages.
3. Background network sniffing (webRequest) — catches files only after they are
   requested; needs broad permissions. Rejected.

## Decisions
- Permissions: drop `host_permissions`; `activeTab` + `scripting` + `downloads`.
- File types (Claude's call): PDF; Slides (ppt, pptx, odp, key); Docs (doc,
  docx, odt, rtf, txt, md, epub); Other (xls, xlsx, ods, csv, zip, rar, 7z, tar,
  gz, tgz, bz2, and Drive files of unknown type). Tabs: All / PDF / Slides /
  Docs / Other.
- Drive file → `drive.google.com/uc?export=download&id=<id>`. Document → PDF
  export, Presentation → PPTX export, Spreadsheet → XLSX export.
- When the type isn't known up front (Drive), the popup's
  `downloads.onDeterminingFilename` listener takes the real extension from
  Google's filename and applies our clean name and folder.
- Save to `Downloads/LMSprint/<site host>/<Page_Title>_<YYYYMMDD>/` (title+date folder from upstream PR #1).
- Rebrand to "LMSprint — Bulk File Downloader".
