/* ============================================================
   ImageGrab – Frontend Script
   ============================================================ */

// ── DOM refs ──────────────────────────────────────────────────
const urlInput          = document.getElementById('urlInput');
const clearBtn          = document.getElementById('clearBtn');
const scrapeBtn         = document.getElementById('scrapeBtn');
const filterRow         = document.getElementById('filterRow');
const filterInput       = document.getElementById('filterInput');
const minSizeSelect     = document.getElementById('minSizeSelect');
const visibleCount      = document.getElementById('visibleCount');
const statusBar         = document.getElementById('statusBar');
const statusMsg         = document.getElementById('statusMsg');
const errorBanner       = document.getElementById('errorBanner');
const errorMsg          = document.getElementById('errorMsg');
const toolbar           = document.getElementById('toolbar');
const resultCount       = document.getElementById('resultCount');
const selectAll         = document.getElementById('selectAll');
const downloadSelectedBtn = document.getElementById('downloadSelectedBtn');
const selectedBadge     = document.getElementById('selectedBadge');
const downloadAllBtn    = document.getElementById('downloadAllBtn');
const gallery           = document.getElementById('gallery');
const emptyState        = document.getElementById('emptyState');
const lightbox          = document.getElementById('lightbox');
const lbOverlay         = document.getElementById('lbOverlay');
const lbClose           = document.getElementById('lbClose');
const lbPrev            = document.getElementById('lbPrev');
const lbNext            = document.getElementById('lbNext');
const lbImg             = document.getElementById('lbImg');
const lbUrl             = document.getElementById('lbUrl');
const lbDownload        = document.getElementById('lbDownload');
const toastContainer    = document.getElementById('toastContainer');

// ── State ─────────────────────────────────────────────────────
let allImages    = [];   // { url, name, naturalW, naturalH }
let visibleImages = [];  // filtered subset
let lbIndex      = 0;
let downloading  = false;

// ── Helpers ───────────────────────────────────────────────────
const show = (el) => el.classList.remove('hidden');
const hide = (el) => el.classList.add('hidden');

function toast(msg, type = 'success') {
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<i class="fa-solid ${type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'}"></i><span>${msg}</span>`;
  toastContainer.appendChild(t);
  setTimeout(() => {
    t.classList.add('leaving');
    t.addEventListener('animationend', () => t.remove());
  }, 3200);
}

function fileName(url) {
  try {
    const p = new URL(url).pathname;
    const base = p.split('/').pop() || 'image';
    return base.length > 40 ? base.slice(0, 40) + '…' : base;
  } catch {
    return 'image';
  }
}

// ── Scrape ────────────────────────────────────────────────────
scrapeBtn.addEventListener('click', startScrape);
urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') startScrape(); });
clearBtn.addEventListener('click', () => { urlInput.value = ''; urlInput.focus(); });

async function startScrape() {
  const raw = urlInput.value.trim();
  if (!raw) { urlInput.focus(); return; }

  // Reset UI
  allImages = [];
  visibleImages = [];
  gallery.innerHTML = '';
  hide(errorBanner);
  hide(toolbar);
  hide(filterRow);
  hide(emptyState);
  show(statusBar);
  statusMsg.textContent = 'Scanning page for images…';
  scrapeBtn.disabled = true;

  try {
    const resp = await fetch(`/api/scrape?url=${encodeURIComponent(raw)}`);
    const data = await resp.json();

    if (!resp.ok) throw new Error(data.error || 'Unknown server error');
    if (!data.images || data.images.length === 0) {
      throw new Error('No images were found on that page. The site may block scraping or use JavaScript rendering.');
    }

    allImages = data.images.map((url) => ({ url, name: fileName(url), naturalW: 0, naturalH: 0 }));
    hide(statusBar);
    show(filterRow);
    show(toolbar);
    resultCount.textContent = `Found ${allImages.length} image${allImages.length !== 1 ? 's' : ''}`;
    renderGallery();
    toast(`Found ${allImages.length} images ✓`);
  } catch (err) {
    hide(statusBar);
    errorMsg.textContent = err.message;
    show(errorBanner);
    toast(err.message, 'error');
  } finally {
    scrapeBtn.disabled = false;
  }
}

// ── Render gallery ────────────────────────────────────────────
function renderGallery() {
  const keyword = filterInput.value.trim().toLowerCase();
  const minSize = parseInt(minSizeSelect.value, 10) || 0;

  visibleImages = allImages.filter((img) => {
    if (keyword && !img.url.toLowerCase().includes(keyword)) return false;
    if (minSize > 0 && img.naturalW > 0 && img.naturalW < minSize && img.naturalH < minSize) return false;
    return true;
  });

  gallery.innerHTML = '';
  selectAll.checked = false;
  updateSelectedUI();

  if (visibleImages.length === 0) {
    show(emptyState);
    visibleCount.textContent = '0 shown';
    return;
  }
  hide(emptyState);
  visibleCount.textContent = `${visibleImages.length} shown`;

  visibleImages.forEach((img, idx) => {
    gallery.appendChild(createCard(img, idx));
  });
}

function createCard(img, idx) {
  const card = document.createElement('div');
  card.className = 'img-card';
  card.dataset.idx = idx;

  card.innerHTML = `
    <div class="card-thumb" data-idx="${idx}">
      <div class="skeleton"></div>
      <img src="${img.url}" alt="${img.name}" loading="lazy" crossorigin="anonymous" />
      <div class="thumb-overlay"><i class="fa-solid fa-expand"></i></div>
      <label class="card-check" title="Select">
        <input type="checkbox" data-idx="${idx}" />
      </label>
    </div>
    <div class="card-body">
      <div class="img-name" title="${img.url}">${img.name}</div>
      <div class="img-meta" id="meta-${idx}">Loading…</div>
      <div class="card-actions">
        <button class="btn btn-success" data-action="dl" data-idx="${idx}">
          <i class="fa-solid fa-download"></i> Save
        </button>
        <a class="btn btn-outline" href="${img.url}" target="_blank" rel="noopener">
          <i class="fa-solid fa-arrow-up-right-from-square"></i>
        </a>
      </div>
    </div>`;

  // Image load events
  const imgEl = card.querySelector('img');
  const skeleton = card.querySelector('.skeleton');
  const metaEl = card.querySelector(`#meta-${idx}`);

  imgEl.addEventListener('load', () => {
    imgEl.classList.add('loaded');
    skeleton.remove();
    img.naturalW = imgEl.naturalWidth;
    img.naturalH = imgEl.naturalHeight;
    metaEl.textContent = `${img.naturalW} × ${img.naturalH}`;
  });
  imgEl.addEventListener('error', () => {
    skeleton.remove();
    imgEl.style.display = 'none';
    metaEl.textContent = 'Could not load preview';
    card.querySelector('.thumb-overlay i').className = 'fa-solid fa-image-slash';
  });

  // Thumb click → lightbox
  card.querySelector('.card-thumb').addEventListener('click', (e) => {
    if (e.target.closest('label') || e.target.closest('input')) return;
    openLightbox(idx);
  });

  // Download button
  card.querySelector('[data-action="dl"]').addEventListener('click', () => {
    proxyDownload(img.url, img.name);
  });

  // Checkbox
  card.querySelector('input[type="checkbox"]').addEventListener('change', () => {
    card.classList.toggle('selected', card.querySelector('input[type="checkbox"]').checked);
    updateSelectedUI();
  });

  return card;
}

// ── Filter / search ───────────────────────────────────────────
filterInput.addEventListener('input', renderGallery);
minSizeSelect.addEventListener('change', renderGallery);

// ── Select all ────────────────────────────────────────────────
selectAll.addEventListener('change', () => {
  const checked = selectAll.checked;
  document.querySelectorAll('.card-check input[type="checkbox"]').forEach((cb) => {
    cb.checked = checked;
    cb.closest('.img-card').classList.toggle('selected', checked);
  });
  updateSelectedUI();
});

function updateSelectedUI() {
  const count = document.querySelectorAll('.card-check input:checked').length;
  downloadSelectedBtn.disabled = count === 0;
  selectedBadge.textContent = count;
  selectedBadge.classList.toggle('hidden', count === 0);
}

// ── Download ──────────────────────────────────────────────────
async function proxyDownload(imageUrl, suggestedName) {
  try {
    const resp = await fetch('/api/proxy-download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrl }),
    });
    if (!resp.ok) throw new Error(`Server returned ${resp.status}`);
    const blob = await resp.blob();
    triggerBlobDownload(blob, suggestedName);
  } catch (err) {
    // Fallback: direct link
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = suggestedName;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Downloading ${suggestedName}`, 'success');
  }
}

function triggerBlobDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Download selected
downloadSelectedBtn.addEventListener('click', async () => {
  if (downloading) return;
  downloading = true;
  downloadSelectedBtn.disabled = true;

  const checked = [...document.querySelectorAll('.card-check input:checked')];
  toast(`Downloading ${checked.length} image${checked.length !== 1 ? 's' : ''}…`);

  for (const cb of checked) {
    const idx = parseInt(cb.dataset.idx, 10);
    const img = visibleImages[idx];
    await proxyDownload(img.url, img.name);
    await delay(250); // gentle rate-limit
  }

  downloading = false;
  updateSelectedUI();
  toast(`Saved ${checked.length} image${checked.length !== 1 ? 's' : ''} ✓`);
});

// Download all visible
downloadAllBtn.addEventListener('click', async () => {
  if (downloading || visibleImages.length === 0) return;
  downloading = true;
  downloadAllBtn.disabled = true;

  toast(`Downloading all ${visibleImages.length} visible images…`);
  for (const img of visibleImages) {
    await proxyDownload(img.url, img.name);
    await delay(250);
  }

  downloading = false;
  downloadAllBtn.disabled = false;
  toast(`Saved ${visibleImages.length} images ✓`);
});

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Lightbox ──────────────────────────────────────────────────
function openLightbox(idx) {
  lbIndex = idx;
  updateLightbox();
  show(lightbox);
  show(lbOverlay);
  lightbox.classList.add('visible');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  hide(lightbox);
  hide(lbOverlay);
  lightbox.classList.remove('visible');
  document.body.style.overflow = '';
}

function updateLightbox() {
  const img = visibleImages[lbIndex];
  lbImg.src = img.url;
  lbUrl.textContent = img.url;
  lbDownload.onclick = (e) => {
    e.preventDefault();
    proxyDownload(img.url, img.name);
  };
  lbPrev.style.display = lbIndex === 0 ? 'none' : '';
  lbNext.style.display = lbIndex === visibleImages.length - 1 ? 'none' : '';
}

lbClose.addEventListener('click', closeLightbox);
lbOverlay.addEventListener('click', closeLightbox);
lbPrev.addEventListener('click', () => { if (lbIndex > 0) { lbIndex--; updateLightbox(); } });
lbNext.addEventListener('click', () => { if (lbIndex < visibleImages.length - 1) { lbIndex++; updateLightbox(); } });

document.addEventListener('keydown', (e) => {
  if (lightbox.classList.contains('hidden')) return;
  if (e.key === 'Escape')       closeLightbox();
  if (e.key === 'ArrowLeft')    lbPrev.click();
  if (e.key === 'ArrowRight')   lbNext.click();
});
