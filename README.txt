LMSprint — Bulk File Downloader (Chrome Extension)

VERSION 3.1.0

WHAT IT DOES
- Scans the page you are on — any website — and lists every downloadable file:
  * PDF
  * Slides: PPT, PPTX, ODP, KEY
  * Docs: DOC, DOCX, ODT, RTF, TXT, MD, EPUB
  * Other: XLS, XLSX, ODS, CSV, ZIP, RAR, 7Z, TAR, GZ, TGZ, BZ2
- Finds files wherever they are hosted (same site, CDNs, S3, …), including
  embedded viewers (iframe/embed/object) and PDF viewers like ?file=….pdf.
- Google Drive & Docs:
  * Drive file links (drive.google.com/file/d/…, open?id=…) become direct downloads
  * Google Docs → PDF, Slides → PPTX, Sheets → XLSX
  * Drive folders are skipped (shown as "N Drive folders skipped")
  * Private Drive files, or files too large for Google's virus scan (~100 MB+),
    download as Google's warning page instead of the file
- Smart file names: when a link just says "Download" / "Download PDF" / "Click here",
  the name is taken from the table row, list item, or nearest heading.
- Moodle LMS: resolves /mod/resource/view.php pages using your logged-in session
  (redirects, Content-Disposition headers, embedded viewers).
- Select files individually, filter by All / PDF / Slides / Docs / Other,
  Select All / Deselect All per filter.
- Saves into Downloads/LMSprint/<site>/<Page_Title>_<YYYYMMDD>/. Downloads keep running in the background
  if the popup closes; reopen it to see progress.

INSTALL / UPDATE
1. Open Chrome and go to chrome://extensions.
2. Enable "Developer mode" in the top-right corner.
3. Click "Load unpacked" and select the folder containing manifest.json.
   (If updating, click the "Reload" icon on the LMSprint card.)
4. Open any page that lists files and click the LMSprint toolbar icon.
5. Pick a filter, adjust selections, and click "Download N Files".
   Downloads run in the background — you can close or minimize the popup.
   Reopen it any time to see progress.
6. If Chrome asks, allow multiple downloads for the site.

PERMISSIONS
- activeTab + scripting: read links only on the tab where you open the popup.
- downloads: save the files.
- storage: remember download progress while the popup is closed.
- No access to any site until you click the extension.

SECURITY & PRIVACY
- Runs entirely in your local browser.
- Does not collect, log, or transmit credentials, tokens, or cookies.
- Downloads use the browser's existing session.
