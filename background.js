// LMSprint - background download queue
// Runs downloads independently of the popup, so closing/minimizing the popup
// doesn't stop them. Job state lives in chrome.storage.session so the popup can
// show progress when reopened, and so the queue resumes if Chrome restarts
// this service worker mid-job.

const JOB_KEY = 'job';
const DELAY_MS = 300; // pause between downloads to avoid browser throttling

// Google downloads whose final name is set once Chrome knows the real extension.
// Keyed by the URL we asked Chrome to download.
const pendingNames = new Map();
let running = false;

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const entry = pendingNames.get(item.url) || pendingNames.get(item.finalUrl);
  if (!entry) return;
  pendingNames.delete(item.url);
  const m = (item.filename || '').match(/\.([a-z0-9]{1,5})$/i);
  const ext = (m ? m[1] : entry.fallbackExt || '').toLowerCase();
  // Google returned an HTML page (private file / virus-scan warning): keep its name
  if (ext === 'html' || ext === 'htm') { suggest(); return; }
  suggest({ filename: `${entry.folder}/${entry.base}${ext ? `.${ext}` : ''}`, conflictAction: 'uniquify' });
});

async function getJob() {
  return (await chrome.storage.session.get(JOB_KEY))[JOB_KEY] || null;
}

async function setJob(job) {
  await chrome.storage.session.set({ [JOB_KEY]: job });
}

const sleep = (ms) => new Promise(res => setTimeout(res, ms));

async function runQueue() {
  if (running) return;
  running = true;
  try {
    let job = await getJob();
    while (job && job.status === 'running' && job.queue.length) {
      const item = job.queue[0];
      job.current = item.filename;
      await setJob(job);

      try {
        if (/^https:\/\/(?:drive|docs)\.google\.com\//.test(item.url)) {
          pendingNames.set(item.url, { folder: job.folder, base: item.base, fallbackExt: item.type });
          await chrome.downloads.download({ url: item.url, conflictAction: 'uniquify', saveAs: false });
        } else {
          await chrome.downloads.download({
            url: item.url,
            filename: `${job.folder}/${item.filename}`,
            conflictAction: 'uniquify',
            saveAs: false
          });
        }
        job.started++;
      } catch (err) {
        pendingNames.delete(item.url);
        job.failures.push(`${item.filename}: ${err?.message || 'Failed'}`);
      }

      job.queue.shift();
      await setJob(job);
      await sleep(DELAY_MS);
      job = await getJob(); // pick up a cancel from the popup
    }
    if (job && job.status === 'running') {
      job.status = 'done';
      job.current = '';
      job.finishedAt = Date.now();
      await setJob(job);
    }
  } finally {
    running = false;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg?.type === 'start') {
      const job = await getJob();
      if (job?.status === 'running' && job.queue.length) {
        sendResponse({ ok: false, error: 'A download batch is already running.' });
        return;
      }
      await setJob({
        status: 'running',
        folder: msg.folder,
        total: msg.items.length,
        started: 0,
        failures: [],
        current: '',
        queue: msg.items,
        startedAt: Date.now()
      });
      sendResponse({ ok: true });
      runQueue();
    } else if (msg?.type === 'cancel') {
      const job = await getJob();
      if (job?.status === 'running') {
        job.status = 'cancelled';
        job.queue = [];
        job.current = '';
        await setJob(job);
      }
      sendResponse({ ok: true });
    } else if (msg?.type === 'clear') {
      const job = await getJob();
      if (job && job.status !== 'running') await chrome.storage.session.remove(JOB_KEY);
      sendResponse({ ok: true });
    }
  })();
  return true; // async sendResponse
});

// Resume an unfinished job if the service worker was restarted mid-batch
getJob().then(job => {
  if (job?.status === 'running' && job.queue.length) runQueue();
});
