/**
 * Lead Gen - Frontend Application
 * Handles form submission, real-time progress, and leads table
 */

// =============================================
// Socket.io Connection
// =============================================
const socket = io();

// =============================================
// DOM Elements
// =============================================
const form = document.getElementById('lead-form');
const btnGenerate = document.getElementById('btn-generate');
const progressPanel = document.getElementById('progress-panel');
const progressSteps = document.getElementById('progress-steps');
const pipelineStatus = document.getElementById('pipeline-status');
const pipelineStatusText = document.getElementById('pipeline-status-text');
const leadsTable = document.getElementById('leads-table');
const leadsTbody = document.getElementById('leads-tbody');
const emptyState = document.getElementById('empty-state');
const searchInput = document.getElementById('search-leads');
const leadsCountEl = document.getElementById('leads-count');
const btnRefresh = document.getElementById('btn-refresh');
const btnExport = document.getElementById('btn-export');
const modalOverlay = document.getElementById('modal-overlay');
const modalTitle = document.getElementById('modal-title');
const modalBody = document.getElementById('modal-body');
const modalClose = document.getElementById('modal-close');

// Stats
const statTotal = document.getElementById('stat-total');
const statProcessed = document.getElementById('stat-processed');
const statPending = document.getElementById('stat-pending');
const statEmails = document.getElementById('stat-emails');

// State
let allLeads = [];
let isPipelineRunning = false;

// =============================================
// Form Submission
// =============================================
form.addEventListener('submit', async (e) => {
  e.preventDefault();

  if (isPipelineRunning) return;

  const myService = document.getElementById('myService').value.trim();
  const searchTerm = document.getElementById('searchTerm').value.trim();
  const location = document.getElementById('location').value.trim();
  
  // Advanced Settings
  const language = document.getElementById('language').value.trim() || 'ar';
  const maxCrawledPlacesPerSearch = parseInt(document.getElementById('maxCrawledPlacesPerSearch').value, 10) || 10;
  const maxImages = parseInt(document.getElementById('maxImages').value, 10) || 0;
  const maximumLeadsEnrichmentRecords = parseInt(document.getElementById('maximumLeadsEnrichmentRecords').value, 10) || 0;
  
  const includeWebResults = document.getElementById('includeWebResults').checked;
  const scrapeContacts = document.getElementById('scrapeContacts').checked;
  const scrapeReviewsPersonalData = document.getElementById('scrapeReviewsPersonalData').checked;
  const scrapeDirectories = document.getElementById('scrapeDirectories').checked;
  const scrapeImageAuthors = document.getElementById('scrapeImageAuthors').checked;
  const scrapePlaceDetailPage = document.getElementById('scrapePlaceDetailPage').checked;
  const scrapeTableReservationProvider = document.getElementById('scrapeTableReservationProvider').checked;
  const skipClosedPlaces = document.getElementById('skipClosedPlaces').checked;
  
  // Web Search settings
  const enableWebSearch = document.getElementById('enableWebSearch').checked;
  const webMaxResults = parseInt(document.getElementById('webMaxResults').value, 10) || 20;

  if (!searchTerm || !location) return;

  isPipelineRunning = true;
  btnGenerate.disabled = true;
  btnGenerate.textContent = '⏳ Running...';

  // Show progress panel
  progressPanel.classList.add('active');
  progressSteps.innerHTML = '';
  pipelineStatus.className = 'pipeline-status running';
  pipelineStatusText.textContent = 'Pipeline running...';

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        myService,
        searchTerm, 
        location,
        advancedSettings: {
          language,
          maxCrawledPlacesPerSearch,
          maxImages,
          maximumLeadsEnrichmentRecords,
          includeWebResults,
          scrapeContacts,
          scrapeReviewsPersonalData,
          scrapeDirectories,
          scrapeImageAuthors,
          scrapePlaceDetailPage,
          scrapeTableReservationProvider,
          skipClosedPlaces,
          enableWebSearch,
          webMaxResults
        }
      }),
    });

    const data = await res.json();
    if (!data.success) {
      addProgressStep(`❌ Error: ${data.error}`, true);
    }
  } catch (err) {
    addProgressStep(`❌ Request failed: ${err.message}`, true);
    resetPipeline();
  }
});

// =============================================
// Socket.io Events
// =============================================
socket.on('progress', (update) => {
  addProgressStep(update.message, update.error);

  // Auto-scroll to bottom
  progressSteps.scrollTop = progressSteps.scrollHeight;
});

socket.on('pipeline-complete', (result) => {
  pipelineStatus.className = 'pipeline-status completed';
  pipelineStatusText.textContent = `✅ Complete! ${result.processed || 0} leads processed`;
  resetPipeline();
  loadLeads(); // Refresh the table
});

socket.on('pipeline-error', (data) => {
  pipelineStatus.className = 'pipeline-status error';
  pipelineStatusText.textContent = `❌ Error: ${data.error}`;
  resetPipeline();
});

function resetPipeline() {
  isPipelineRunning = false;
  btnGenerate.disabled = false;
  btnGenerate.textContent = '🚀 Generate Leads';
}

function addProgressStep(message, isError = false) {
  const step = document.createElement('div');
  step.className = 'progress-step';

  const now = new Date();
  const timeStr = now.toLocaleTimeString('en-US', { hour12: false });

  step.innerHTML = `
    <div class="step-indicator ${isError ? 'error' : ''}"></div>
    <div class="step-message">${escapeHtml(message)}</div>
    <div class="step-time">${timeStr}</div>
  `;

  progressSteps.appendChild(step);
}

// =============================================
// Load & Render Leads
// =============================================
async function loadLeads() {
  try {
    const res = await fetch('/api/leads');
    const data = await res.json();

    if (data.success) {
      allLeads = data.leads || [];
      updateStats();
      renderLeads(allLeads);
    }
  } catch (err) {
    console.error('Failed to load leads:', err);
  }
}

function updateStats() {
  const total = allLeads.length;
  const processed = allLeads.filter((l) => l.Status === 'Processed').length;
  const pending = total - processed;
  const withEmails = allLeads.filter((l) => l.Email && l.Email.trim() && l.Email !== 'Not found').length;

  animateCounter(statTotal, total);
  animateCounter(statProcessed, processed);
  animateCounter(statPending, pending);
  animateCounter(statEmails, withEmails);
}

function animateCounter(el, target) {
  const current = parseInt(el.textContent) || 0;
  if (current === target) {
    el.textContent = target;
    return;
  }

  const duration = 500;
  const startTime = performance.now();

  function update(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
    el.textContent = Math.round(current + (target - current) * eased);

    if (progress < 1) {
      requestAnimationFrame(update);
    }
  }

  requestAnimationFrame(update);
}

function renderLeads(leads) {
  if (leads.length === 0) {
    leadsTable.style.display = 'none';
    emptyState.style.display = 'block';
    leadsCountEl.textContent = '';
    return;
  }

  emptyState.style.display = 'none';
  leadsTable.style.display = 'table';
  leadsCountEl.textContent = `${leads.length} leads`;

  leadsTbody.innerHTML = leads
    .map(
      (lead, i) => `
    <tr onclick="showLeadDetail(${i})" style="cursor: pointer;">
      <td>${i + 1}</td>
      <td><strong>${escapeHtml(lead.Title || '—')}</strong></td>
      <td>${escapeHtml(lead.Category || '—')}</td>
      <td>${escapeHtml(lead.City || '—')}</td>
      <td><span class="rating">${lead.Rating ? '⭐ ' + lead.Rating : '—'}</span></td>
      <td>${escapeHtml(lead.Phone || '—')}</td>
      <td>${lead.Website ? `<a href="${escapeHtml(lead.Website)}" target="_blank" onclick="event.stopPropagation()">🔗 Link</a>` : '—'}</td>
      <td>${lead.Email && lead.Email !== 'Not found' ? escapeHtml(lead.Email.split(',')[0]) : '—'}</td>
      <td>${lead.Status ? `<span class="badge processed">✓ ${escapeHtml(lead.Status)}</span>` : '<span class="badge pending">● Pending</span>'}</td>
    </tr>
  `
    )
    .join('');
}

// =============================================
// Lead Detail Modal
// =============================================
window.showLeadDetail = function (index) {
  const lead = allLeads[index];
  if (!lead) return;

  modalTitle.textContent = lead.Title || 'Lead Details';

  const fields = [
    ['Category', lead.Category],
    ['City', lead.City],
    ['State', lead.State],
    ['Street', lead.Street],
    ['Phone', lead.Phone],
    ['Rating', lead.Rating ? `⭐ ${lead.Rating}` : ''],
    ['Reviews', lead.Reviews],
    ['Website', lead.Website, true],
    ['Email', lead.Email],
    ['Facebook', lead.Facebook, true],
    ['LinkedIn', lead.LinkedIn, true],
    ['Twitter', lead.Twitter, true],
    ['Instagram', lead.Instagram, true],
    ['TikTok', lead.TikTok, true],
    ['YouTube', lead.YouTube, true],
    ['Status', lead.Status],
    ['Date', lead.Date],
  ];

  let html = fields
    .filter(([, value]) => value && value.trim() && value !== 'Not found')
    .map(([label, value, isLink]) => {
      const displayValue =
        isLink && value.startsWith('http')
          ? `<a href="${escapeHtml(value)}" target="_blank">${escapeHtml(value)}</a>`
          : escapeHtml(value);
      return `<div class="detail-row"><div class="detail-label">${label}</div><div class="detail-value">${displayValue}</div></div>`;
    })
    .join('');

  if (lead.Message) {
    html += `<div class="detail-message">${escapeHtml(lead.Message)}</div>`;
  }

  modalBody.innerHTML = html;
  modalOverlay.classList.add('active');
};

modalClose.addEventListener('click', () => {
  modalOverlay.classList.remove('active');
});

modalOverlay.addEventListener('click', (e) => {
  if (e.target === modalOverlay) {
    modalOverlay.classList.remove('active');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    modalOverlay.classList.remove('active');
  }
});

// =============================================
// Search / Filter
// =============================================
searchInput.addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase().trim();
  if (!q) {
    renderLeads(allLeads);
    return;
  }

  const filtered = allLeads.filter((lead) => {
    return Object.values(lead).some((val) => val && String(val).toLowerCase().includes(q));
  });

  renderLeads(filtered);
});

// =============================================
// Refresh & Export
// =============================================
btnRefresh.addEventListener('click', loadLeads);

btnExport.addEventListener('click', () => {
  if (allLeads.length === 0) return;

  const headers = Object.keys(allLeads[0]);
  const csvRows = [
    headers.join(','),
    ...allLeads.map((lead) =>
      headers
        .map((h) => {
          const val = (lead[h] || '').replace(/"/g, '""');
          return `"${val}"`;
        })
        .join(',')
    ),
  ];

  const csv = csvRows.join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = `leads_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

// =============================================
// Utils
// =============================================
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// =============================================
// Init
// =============================================
loadLeads();
