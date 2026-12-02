// LMSprint - Bulk File Downloader
// Popup Controller & Page Scanner

// ─────────────────────────────────────────────────────────────
// File type registry (shared by popup + documented for scanner)
// ─────────────────────────────────────────────────────────────
const CATEGORY_BY_EXT = {
  pdf: 'pdf',
  ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
  doc: 'docs', docx: 'docs', odt: 'docs', rtf: 'docs', txt: 'docs', md: 'docs', epub: 'docs',
  xls: 'other', xlsx: 'other', ods: 'other', csv: 'other',
  zip: 'other', rar: 'other', '7z': 'other', tar: 'other', gz: 'other', tgz: 'other', bz2: 'other'
};

function categoryOf(type) {
  return CATEGORY_BY_EXT[type] || 'other';
}

// ─────────────────────────────────────────────────────────────
// In-page scanner. Injected via chrome.scripting.executeScript,
// so it must be fully self-contained (no outer references).
// ─────────────────────────────────────────────────────────────
async function scanPageForFiles() {
  const EXTS = ['pdf', 'ppt', 'pptx', 'odp', 'key', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'epub',
    'xls', 'xlsx', 'ods', 'csv', 'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2'];
  const EXT_RE = new RegExp(`\\.(${EXTS.join('|')})$`, 'i');

  const host = location.hostname;
  const site = host.replace(/^www\./, '');
  const h1 = document.querySelector('.page-header-headings h1, #page-header h1, h1');
  let pageTitle = (h1?.innerText || document.title || site).trim();
  pageTitle = pageTitle.replace(/\s*\|\s*.*$/, '').trim();
  pageTitle = pageTitle.replace(/^course\s*:\s*/i, '').trim();

  const isMoodle = !!document.querySelector('a[href*="/mod/resource/view.php"], a[href*="/pluginfile.php/"]') ||
    /moodle/i.test(document.querySelector('meta[name="keywords"]')?.content || '');

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  function extOf(value) {
    const path = (value || '').split(/[?#]/)[0];
    const m = path.match(EXT_RE);
    return m ? m[1].toLowerCase() : null;
  }

  function extFromContentType(ct) {
    ct = (ct || '').toLowerCase();
    if (ct.includes('application/pdf')) return 'pdf';
    if (ct.includes('presentationml.presentation')) return 'pptx';
    if (ct.includes('ms-powerpoint')) return 'ppt';
    if (ct.includes('wordprocessingml.document')) return 'docx';
    if (ct.includes('msword')) return 'doc';
    if (ct.includes('spreadsheetml.sheet')) return 'xlsx';
    if (ct.includes('ms-excel')) return 'xls';
    if (ct.includes('application/zip')) return 'zip';
    return null;
  }

  function lastSegment(u) {
    const segs = u.pathname.split('/').filter(Boolean);
    try { return decodeURIComponent(segs[segs.length - 1] || ''); } catch { return segs[segs.length - 1] || ''; }
  }

  // Google Drive / Docs link → direct download
  // Returns { url, type|null, rawFilename } | { folder: true } | null
  function rewriteGoogle(u) {
    const h = u.hostname;
    if (h === 'drive.google.com' || h === 'drive.usercontent.google.com') {
      if (/\/drive\/(?:u\/\d+\/)?folders\//.test(u.pathname) || /\/folderview/.test(u.pathname)) return { folder: true };
      let id = (u.pathname.match(/\/file\/d\/([\w-]{10,})/) || [])[1] ||
        (/^\/(?:open|uc|download)$/.test(u.pathname) ? u.searchParams.get('id') : null);
      if (!id) return null;
      return { url: `https://drive.google.com/uc?export=download&id=${id}`, type: null, rawFilename: '', key: `gdrive:${id}` };
    }
    if (h === 'docs.google.com') {
      const m = u.pathname.match(/^\/(document|presentation|spreadsheets)\/d\/([\w-]{10,})/);
      if (!m) return null;
      const [, kind, id] = m;
      if (kind === 'document') return { url: `https://docs.google.com/document/d/${id}/export?format=pdf`, type: 'pdf', rawFilename: '', key: `gdoc:${id}` };
      if (kind === 'presentation') return { url: `https://docs.google.com/presentation/d/${id}/export/pptx`, type: 'pptx', rawFilename: '', key: `gdoc:${id}` };
      return { url: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, type: 'xlsx', rawFilename: '', key: `gdoc:${id}` };
    }
    return null;
  }

  // Generic link text → look around the link for a real name
  const GENERIC_RE = /^(?:download(?:\s+(?:now|here|file|link|pdf|ppt|pptx|doc|docx|zip|paper|notes))?|click\s+here|here|view(?:\s+pdf)?|open|link|pdf|ppt|docx?|get\s+(?:it|pdf)|file|attachment|\d+(?:\.\d+)?\s*(?:kb|mb))$/i;

  function textWithout(container, anchor) {
    const clone = container.cloneNode(true);
    // Remove the anchor's own text from the clone (match by href + text)
    clone.querySelectorAll('a, button, script, style').forEach(el => {
      if (el.contains && (el.getAttribute('href') === anchor.getAttribute('href') || el.tagName !== 'A')) el.remove();
    });
    return clean(clone.innerText || clone.textContent);
  }

  function contextLabel(a) {
    const tr = a.closest('tr');
    if (tr) {
      const parts = [...tr.cells].filter(c => !c.contains(a)).map(c => clean(c.innerText)).filter(t => t && !GENERIC_RE.test(t));
      if (parts.length) return parts.join(' - ');
    }
    const li = a.closest('li');
    if (li) {
      const t = textWithout(li, a);
      if (t && t.length <= 140 && !GENERIC_RE.test(t)) return t;
    }
    // Walk up a few levels looking for a short block of nearby text
    let el = a.parentElement;
    for (let i = 0; i < 3 && el && el !== document.body; i++, el = el.parentElement) {
      const t = textWithout(el, a);
      if (t && t.length <= 140 && !GENERIC_RE.test(t)) return t;
      if (t && t.length > 140) break;
    }
    // Nearest previous heading
    el = a;
    while (el && el !== document.body) {
      let p = el.previousElementSibling;
      while (p) {
        if (/^H[1-6]$/.test(p.tagName)) return clean(p.innerText);
        const inner = p.querySelector && [...p.querySelectorAll('h1,h2,h3,h4,h5,h6')].pop();
        if (inner) return clean(inner.innerText);
        p = p.previousElementSibling;
      }
      el = el.parentElement;
    }
    return '';
  }

  function labelFor(a) {
    let label = '';
    const instEl = a.querySelector('.instancename'); // Moodle
    if (instEl) {
      const c = instEl.cloneNode(true);
      c.querySelectorAll('.accesshide').forEach(el => el.remove());
      label = clean(c.innerText);
    }
    if (!label) label = clean(a.innerText || a.getAttribute('aria-label') || a.title || '');
    label = label.replace(/\s+(?:File|Document|Resource)\s*$/i, '').trim();
    if (!label || GENERIC_RE.test(label) || label.length < 3) {
      const ctx = contextLabel(a);
      if (ctx) return { label: ctx, linkText: label };
    }
    return { label, linkText: label };
  }

  // Guess type for Drive files from the link text ("Download PDF")
  function hintType(text) {
    const m = (text || '').match(/\b(pdf|pptx?|docx?|xlsx?|zip)\b/i);
    return m ? m[1].toLowerCase() : null;
  }

  const discovered = [];
  const seen = new Set();
  let skippedFolders = 0;

  function add(key, url, label, rawFilename, type) {
    if (!url || seen.has(key)) return;
    seen.add(key);
    discovered.push({ url, label: label || rawFilename || 'file', rawFilename: rawFilename || '', type: type || null });
  }

  // Collect candidates: anchors + embedded viewers
  const elements = [
    ...document.querySelectorAll('a[href]'),
    ...document.querySelectorAll('iframe[src], embed[src], object[data]')
  ];
  const moodleViews = [];

  for (const el of elements) {
    const raw = el.getAttribute('href') || el.getAttribute('src') || el.getAttribute('data');
    if (!raw || /^(?:javascript|mailto|tel|data):/i.test(raw)) continue;
    let u;
    try { u = new URL(raw, location.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;

    const { label, linkText } = el.tagName === 'A' ? labelFor(el) : { label: clean(el.title || ''), linkText: '' };

    // Google Drive / Docs
    const g = rewriteGoogle(u);
    if (g?.folder) { skippedFolders++; continue; }
    if (g) {
      add(g.key, g.url, label, g.rawFilename, g.type || hintType(linkText) || hintType(label));
      continue;
    }

    // Direct file link (any host)
    const name = lastSegment(u);
    const ext = extOf(name) || extOf(u.pathname);
    if (ext) {
      const cleanHref = u.origin + u.pathname + u.search;
      add(cleanHref, cleanHref, label, name, ext);
      continue;
    }

    // PDF viewers that wrap the real file (?file=…pdf, ?url=…pdf)
    for (const p of ['file', 'url', 'src', 'doc']) {
      const v = u.searchParams.get(p);
      if (v && extOf(v)) {
        try {
          const inner = new URL(v, u.href);
          add(inner.href, inner.href, label, lastSegment(inner), extOf(inner.pathname));
        } catch {}
        break;
      }
    }

    // Moodle resource pages (same origin only)
    if (isMoodle && u.hostname === host && /\/mod\/resource\/view\.php$/i.test(u.pathname)) {
      moodleViews.push({ url: u.origin + u.pathname + u.search, label });
    }
  }

  // Resolve Moodle /mod/resource/view.php links with the logged-in session
  for (const item of moodleViews) {
    if (seen.has(item.url)) continue;
    try {
      const response = await fetch(item.url, { credentials: 'include', redirect: 'follow' });
      const finalUrl = response.url || item.url;
      const contentType = response.headers.get('content-type') || '';
      const contentDisp = response.headers.get('content-disposition') || '';

      let dispFilename = '';
      const cd = contentDisp.match(/filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i);
      if (cd) { try { dispFilename = decodeURIComponent(cd[1].trim()); } catch { dispFilename = cd[1].trim(); } }

      const finalPath = lastSegment(new URL(finalUrl));
      const type = extOf(dispFilename) || extOf(finalPath) || extFromContentType(contentType);
      if (type) {
        add(finalUrl, finalUrl, item.label, dispFilename || finalPath, type);
        continue;
      }

      if (contentType.includes('text/html')) {
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const embeds = doc.querySelectorAll('iframe[src], embed[src], object[data], div.resourceworkaround a[href], div.resourcecontent a[href], a[href*="pluginfile.php"]');
        for (const el of embeds) {
          const src = el.getAttribute('src') || el.getAttribute('data') || el.getAttribute('href');
          if (!src) continue;
          try {
            const eu = new URL(src, finalUrl);
            const eName = lastSegment(eu);
            const eType = extOf(eName);
            if (eType) { add(eu.href, eu.href, item.label, eName, eType); break; }
          } catch {}
        }
      }
    } catch {
      // Ignore fetch failure
    }
  }

  return { pageTitle, site, items: discovered, skippedFolders };
}

// ─────────────────────────────────────────────────────────────
// Popup UI
// ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const statusBadge = document.getElementById('status-badge');
  const badgeText = document.getElementById('badge-text');
  const pageTitleEl = document.getElementById('page-title');
  const rescanBtn = document.getElementById('rescan-btn');
  const countsSummaryEl = document.getElementById('counts-summary');
  const resourceListEl = document.getElementById('resource-list');
  const downloadBtn = document.getElementById('download-btn');
  const downloadBtnText = document.getElementById('download-btn-text');
  const progressBox = document.getElementById('progress-box');
  const progressFill = document.getElementById('progress-fill');
  const statusMsgEl = document.getElementById('status-msg');
  const selectAllBtn = document.getElementById('select-all-btn');
  const deselectAllBtn = document.getElementById('deselect-all-btn');

  const FILTERS = ['all', 'pdf', 'slides', 'docs', 'other'];
  const tabs = Object.fromEntries(FILTERS.map(f => [f, document.getElementById(`tab-${f}`)]));
  const counts = Object.fromEntries(FILTERS.map(f => [f, document.getElementById(`count-${f}`)]));

  // State
  let allResources = [];
  let currentFilter = 'all';
  let currentSite = 'files';
  let isScanning = false;
  let isDownloading = false;


  function setStatusMsg(msg, type = '') {
    statusMsgEl.textContent = msg;
    statusMsgEl.className = `status-msg ${type}`.trim();
  }

  function safeFolder(name) {
    return (name || 'files').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 80);
  }

  // Clean base name (no extension)
  function makeBaseName(item) {
    let name = (item.rawFilename || '').trim();
    const generic = /^(?:view|download|index|uc|export|open|file)(?:\.(?:php|aspx?|html?))?(?:\s*\(\d+\))?$/i;
    const rawExt = name.match(/\.([a-z0-9]{1,5})$/i)?.[1]?.toLowerCase();
    // Prefer the human label when the raw filename is generic or looks machine-made
    // UUIDs / hashes like "c7b972f2-d03f-4b67-8889-d711a7564df6.pdf" or "a8Fk2...Q.pdf"
    const looksMachine = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i.test(name) || /^[A-Za-z0-9]{24,}(?:\.\w+)?$/.test(name);
    if (!name || generic.test(name) || looksMachine) {
      name = (item.label || '').trim() || name;
    }
    name = name.replace(/\s+(?:File|Document|Resource)\s*$/i, '');
    name = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, ' ').trim();
    if (item.type) name = name.replace(new RegExp(`(?:\\.${item.type})+$`, 'i'), '');
    else if (rawExt && name.toLowerCase().endsWith(`.${rawExt}`)) name = name.slice(0, -(rawExt.length + 1));
    if (!name || name === '_') name = 'file';
    return name.slice(0, 150);
  }

  function uniquifyBatch(items) {
    const used = new Map();
    return items.map((item, index) => {
      const base0 = makeBaseName(item);
      const ext = item.type ? `.${item.type}` : '';
      const key = (base0 + ext).toLowerCase();
      let base = base0;
      if (used.has(key)) {
        const n = used.get(key) + 1;
        used.set(key, n);
        base = `${base0} (${n})`;
      } else {
        used.set(key, 1);
      }
      return {
        id: `res_${index}_${Date.now()}`,
        url: item.url,
        label: item.label,
        type: item.type,                 // null = unknown until download (Drive)
        category: item.type ? categoryOf(item.type) : 'other',
        base,
        filename: base + ext,
        selected: true
      };
    });
  }

  function getFilteredResources() {
    if (currentFilter === 'all') return allResources;
    return allResources.filter(r => r.category === currentFilter);
  }

  function updateCtaButton() {
    const n = allResources.filter(r => r.selected).length;
    downloadBtnText.textContent = `Download ${n} File${n === 1 ? '' : 's'}`;
    downloadBtn.disabled = n === 0 || isDownloading || isScanning;
  }

  function updateSummaryAndTabs(skippedFolders = 0) {
    const c = { all: allResources.length, pdf: 0, slides: 0, docs: 0, other: 0 };
    allResources.forEach(r => { c[r.category]++; });
    FILTERS.forEach(f => { counts[f].textContent = `(${c[f]})`; });

    const folderNote = skippedFolders ? ` · ${skippedFolders} Drive folder${skippedFolders === 1 ? '' : 's'} skipped` : '';
    if (!c.all) {
      countsSummaryEl.textContent = `No downloadable files found${folderNote}`;
      return;
    }
    const parts = [['pdf', 'PDF'], ['slides', 'Slides'], ['docs', 'Docs'], ['other', 'Other']]
      .filter(([k]) => c[k]).map(([k, n]) => `<span class="count-highlight">${c[k]}</span> ${n}`);
    countsSummaryEl.innerHTML = parts.join(' · ') + folderNote;
  }

  function renderList() {
    resourceListEl.replaceChildren();
    const visibleItems = getFilteredResources();

    if (!allResources.length || !visibleItems.length) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'empty-state';
      const title = document.createElement('div');
      title.className = 'empty-state-title';
      const desc = document.createElement('div');
      desc.className = 'empty-state-desc';
      if (!allResources.length) {
        title.textContent = 'No files found';
        desc.textContent = 'No PDF, slide, document, sheet, archive or Google Drive file links were detected on this page.';
      } else {
        title.textContent = 'Nothing in this filter';
        desc.textContent = 'None of the detected files match this filter.';
      }
      emptyDiv.append(title, desc);
      resourceListEl.appendChild(emptyDiv);
      return;
    }

    visibleItems.forEach(item => {
      const row = document.createElement('div');
      row.className = `resource-item${item.selected ? ' selected' : ''}`;
      row.setAttribute('role', 'listitem');
      row.title = `${item.filename}\n${item.url}`;

      const checkWrap = document.createElement('div');
      checkWrap.className = 'checkbox-wrap';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.selected;
      checkbox.setAttribute('aria-label', `Select ${item.filename}`);

      const toggle = (value) => {
        item.selected = value;
        checkbox.checked = value;
        row.classList.toggle('selected', value);
        updateCtaButton();
      };
      checkbox.addEventListener('click', (e) => { e.stopPropagation(); toggle(checkbox.checked); });
      row.addEventListener('click', () => toggle(!checkbox.checked));

      const badge = document.createElement('span');
      badge.className = `type-badge ${item.category}`;
      badge.textContent = item.type ? item.type.toUpperCase() : 'DRIVE';

      const nameEl = document.createElement('span');
      nameEl.className = 'filename';
      nameEl.textContent = item.filename;

      checkWrap.appendChild(checkbox);
      row.append(checkWrap, badge, nameEl);
      resourceListEl.appendChild(row);
    });
  }

  function setFilter(filter) {
    currentFilter = filter;
    FILTERS.forEach(f => tabs[f].classList.toggle('active', f === filter));
    renderList();
    updateCtaButton();
  }
  FILTERS.forEach(f => tabs[f].addEventListener('click', () => setFilter(f)));

  selectAllBtn.addEventListener('click', () => {
    getFilteredResources().forEach(r => { r.selected = true; });
    renderList();
    updateCtaButton();
  });
  deselectAllBtn.addEventListener('click', () => {
    getFilteredResources().forEach(r => { r.selected = false; });
    renderList();
    updateCtaButton();
  });

  function showResults(title, site, items, skippedFolders) {
    pageTitleEl.textContent = title;
    pageTitleEl.title = title;
    currentSite = site || 'files';
    allResources = uniquifyBatch(items);
    updateSummaryAndTabs(skippedFolders);
    renderList();
    updateCtaButton();
  }

  async function scanCurrentPage() {
    if (isScanning || isDownloading) return;
    isScanning = true;
    rescanBtn.disabled = true;
    downloadBtn.disabled = true;
    progressBox.classList.remove('active');
    setStatusMsg('Scanning page for downloadable files…');

    try {
      // Preview mode (popup.html opened directly in a browser)
      if (typeof chrome === 'undefined' || !chrome.tabs) {
        statusBadge.className = 'status-badge connected';
        badgeText.textContent = 'Preview Mode';
        showResults('SSC CHSL 2025 Question Paper', 'example.com', [
          { url: 'https://drive.google.com/uc?export=download&id=abc', label: 'SSC CHSL 14 Nov 2025 Shift 3', rawFilename: '', type: 'pdf' },
          { url: 'https://drive.google.com/uc?export=download&id=def', label: 'SSC CHSL 15 Nov 2025 Shift 1', rawFilename: '', type: null },
          { url: 'https://example.com/Lecture_02_Trees.pptx', label: 'Lecture 02 - Binary Trees', rawFilename: 'Lecture_02_Trees.pptx', type: 'pptx' },
          { url: 'https://example.com/notes.docx', label: 'Notes', rawFilename: 'notes.docx', type: 'docx' },
          { url: 'https://example.com/code.zip', label: 'Source code', rawFilename: 'code.zip', type: 'zip' }
        ], 1);
        setStatusMsg('Scan complete (Preview Mode). 5 files detected.', 'success');
        return;
      }

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) throw new Error('No active browser tab found.');

      if (!/^https?:/i.test(tab.url)) {
        statusBadge.className = 'status-badge';
        badgeText.textContent = 'Unsupported';
        showResults(tab.title || 'Unsupported Page', '', [], 0);
        countsSummaryEl.textContent = 'Browser pages (chrome://, file://, Web Store) can’t be scanned.';
        setStatusMsg('Open a normal web page and click Rescan.', 'warning');
        return;
      }

      statusBadge.className = 'status-badge connected';
      badgeText.textContent = 'Ready';

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: scanPageForFiles
      });

      const extracted = results?.[0]?.result || {};
      showResults(extracted.pageTitle || tab.title || 'Page', extracted.site, extracted.items || [], extracted.skippedFolders || 0);

      if (allResources.length) {
        setStatusMsg(`Scan complete. ${allResources.length} downloadable file(s) found.`, 'success');
      } else {
        setStatusMsg('Scan complete. No downloadable files found on this page.', 'warning');
      }
    } catch (err) {
      pageTitleEl.textContent = 'Scan Error';
      setStatusMsg(err.message || 'Could not scan current page.', 'error');
    } finally {
      isScanning = false;
      rescanBtn.disabled = false;
      updateCtaButton();
    }
  }

  rescanBtn.addEventListener('click', () => scanCurrentPage());

  const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

  // Reflect the background download job in the UI
  function renderJob(job) {
    if (!job) return;
    const done = job.total - job.queue.length;
    const pct = job.total ? Math.round((done / job.total) * 100) : 0;
    progressBox.classList.add('active');
    progressFill.style.width = `${pct}%`;

    if (job.status === 'running') {
      isDownloading = true;
      rescanBtn.disabled = true;
      setStatusMsg(`Downloading ${Math.min(done + 1, job.total)} of ${job.total}…\n${job.current || ''}\nYou can close this popup — downloads continue in the background.`);
    } else {
      isDownloading = false;
      rescanBtn.disabled = isScanning;
      const where = `Saved to Downloads / ${job.folder}`;
      if (job.status === 'cancelled') {
        setStatusMsg(`Stopped. Started ${job.started} of ${job.total} download(s).\n${where}`, 'warning');
      } else if (!job.failures.length) {
        setStatusMsg(`✓ Started all ${job.started} download(s).\n${where}`, 'success');
      } else {
        const errDetails = job.failures.slice(0, 3).join('\n') + (job.failures.length > 3 ? `\n…and ${job.failures.length - 3} more` : '');
        setStatusMsg(`Started ${job.started} of ${job.total} download(s). ${job.failures.length} failed:\n${errDetails}`, 'error');
      }
    }
    updateCtaButton();
  }

  if (hasChrome && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'session' && changes.job) renderJob(changes.job.newValue);
    });
  }

  downloadBtn.addEventListener('click', async () => {
    const selectedList = allResources.filter(r => r.selected);
    if (!selectedList.length || isDownloading) return;

    isDownloading = true;
    downloadBtn.disabled = true;
    rescanBtn.disabled = true;
    progressBox.classList.add('active');
    progressFill.style.width = '0%';

    // Preview mode (no extension APIs): simulate progress
    if (!hasChrome) {
      for (let i = 0; i < selectedList.length; i++) {
        progressFill.style.width = `${Math.round(((i + 1) / selectedList.length) * 100)}%`;
        setStatusMsg(`Downloading ${i + 1} of ${selectedList.length}…\n${selectedList[i].filename}`);
        await new Promise(res => setTimeout(res, 200));
      }
      isDownloading = false;
      rescanBtn.disabled = false;
      updateCtaButton();
      setStatusMsg(`✓ Downloaded all ${selectedList.length} file(s) (Preview Mode).`, 'success');
      return;
    }

    // Folder: LMSprint/<site>/<Page_Title>_<YYYYMMDD>
    const safeTitle = (pageTitleEl.textContent || 'files')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_').trim().slice(0, 60) || 'files';
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const folder = `LMSprint/${safeFolder(currentSite)}/${safeTitle}_${dateStr}`;

    const items = selectedList.map(r => ({ url: r.url, filename: r.filename, base: r.base, type: r.type }));
    const res = await chrome.runtime.sendMessage({ type: 'start', folder, items });
    if (!res?.ok) {
      isDownloading = false;
      rescanBtn.disabled = false;
      updateCtaButton();
      setStatusMsg(res?.error || 'Could not start downloads.', 'error');
    }
    // Progress arrives through chrome.storage.onChanged → renderJob
  });

  // On open: show an in-progress (or just-finished) batch, then scan
  (async () => {
    await scanCurrentPage();
    if (!hasChrome || !chrome.storage?.session) return;
    const job = (await chrome.storage.session.get('job')).job;
    if (!job) return;
    const recent = job.status === 'running' || (Date.now() - (job.finishedAt || job.startedAt || 0)) < 2 * 60 * 1000;
    if (recent) renderJob(job);
    else chrome.runtime.sendMessage({ type: 'clear' });
  })();
});
