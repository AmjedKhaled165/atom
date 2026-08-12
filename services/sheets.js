/**
 * Google Sheets Service
 * Handles all CRUD operations with Google Sheets via Service Account
 */

const { google } = require('googleapis');

let sheetsClient = null;

/**
 * Initialize the Google Sheets API client using Service Account credentials
 */
function getClient() {
  if (sheetsClient) return sheetsClient;

  const auth = new google.auth.JWT(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    null,
    (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    ['https://www.googleapis.com/auth/spreadsheets']
  );

  sheetsClient = google.sheets({ version: 'v4', auth });
  return sheetsClient;
}

const getSheetId = () => process.env.GOOGLE_SHEET_ID;
const getSheetName = () => process.env.GOOGLE_SHEET_NAME || 'leads';

/**
 * Get all saved leads from the sheet
 * @returns {Promise<Array<Object>>} Array of lead objects
 */
async function getSavedLeads() {
  const sheets = getClient();
  const range = `${getSheetName()}!A1:Z`;

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range,
  });

  const rows = res.data.values || [];
  if (rows.length < 2) return []; // Only header or empty

  const headers = rows[0];
  return rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i] || '';
    });
    return obj;
  });
}

/**
 * Get leads that have no Status (new leads that need processing)
 * @returns {Promise<Array<Object>>} Array of new lead objects
 */
async function getNewLeads() {
  const allLeads = await getSavedLeads();
  return allLeads.filter((lead) => !lead.Status || lead.Status.trim() === '');
}

/**
 * Append new leads to the sheet
 * @param {Array<Object>} leads - Array of lead objects from Apify
 */
async function appendLeads(leads) {
  if (!leads || leads.length === 0) return;

  const sheets = getClient();
  const sheetName = getSheetName();

  // Ensure headers exist
  const headerRes = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: `${sheetName}!A1:Z1`,
  });

  const expectedHeaders = [
    'Date', 'Category', 'Title', 'State', 'City', 'Street',
    'Website', 'Phone', 'Rating', 'Reviews',
    'Email', 'Facebook', 'LinkedIn', 'Twitter', 'Instagram',
    'TikTok', 'YouTube', 'Message', 'Status',
  ];

  const existingHeaders = (headerRes.data.values || [])[0];
  if (!existingHeaders || existingHeaders.length === 0) {
    // Write headers first
    await sheets.spreadsheets.values.update({
      spreadsheetId: getSheetId(),
      range: `${sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: [expectedHeaders] },
    });
  }

  // Map leads to rows
  const rows = leads.map((lead) => [
    new Date().toISOString(),                       // Date
    lead.categoryName || '',                        // Category
    lead.title || '',                               // Title
    lead.state || '',                               // State
    lead.city || '',                                // City
    lead.street || '',                              // Street
    lead.website || '',                             // Website
    lead.phone || '',                               // Phone
    lead.totalScore != null ? String(lead.totalScore) : '', // Rating
    lead.reviewsCount != null ? String(lead.reviewsCount) : '', // Reviews
    '', '', '', '', '', '', '', '', '',             // Email thru Status (empty)
  ]);

  await sheets.spreadsheets.values.append({
    spreadsheetId: getSheetId(),
    range: `${sheetName}!A:S`,
    valueInputOption: 'USER_ENTERED',
    insertDataOption: 'INSERT_ROWS',
    requestBody: { values: rows },
  });
}

/**
 * Update a lead's social/email info by matching on Website column
 * @param {string} website - The website URL to match
 * @param {Object} info - Object with email, facebook, instagram, linkedin, x, tiktok, youtube
 */
async function updateLeadInfo(website, title, info) {
  const sheets = getClient();
  const sheetName = getSheetName();

  // Get all data to find the row
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: `${sheetName}!A1:Z`,
  });

  const rows = res.data.values || [];
  if (rows.length < 2) return;

  const headers = rows[0];
  const titleCol = headers.indexOf('Title');
  const websiteCol = headers.indexOf('Website');
  const emailCol = headers.indexOf('Email');
  const facebookCol = headers.indexOf('Facebook');
  const linkedinCol = headers.indexOf('LinkedIn');
  const twitterCol = headers.indexOf('Twitter');
  const instagramCol = headers.indexOf('Instagram');
  const tiktokCol = headers.indexOf('TikTok');
  const youtubeCol = headers.indexOf('YouTube');

  // Find the row with matching website or title
  for (let i = 1; i < rows.length; i++) {
    const isWebsiteMatch = website && websiteCol >= 0 && rows[i][websiteCol] === website;
    const isTitleMatch = title && titleCol >= 0 && rows[i][titleCol] === title;
    
    if (isWebsiteMatch || isTitleMatch) {
      const rowNum = i + 1; // 1-indexed

      // Build update values
      const updates = [];
      if (emailCol >= 0) updates.push({ range: `${sheetName}!${colLetter(emailCol)}${rowNum}`, value: info.email || '' });
      if (facebookCol >= 0) updates.push({ range: `${sheetName}!${colLetter(facebookCol)}${rowNum}`, value: info.facebook || '' });
      if (linkedinCol >= 0) updates.push({ range: `${sheetName}!${colLetter(linkedinCol)}${rowNum}`, value: info.linkedin || '' });
      if (twitterCol >= 0) updates.push({ range: `${sheetName}!${colLetter(twitterCol)}${rowNum}`, value: info.x || '' });
      if (instagramCol >= 0) updates.push({ range: `${sheetName}!${colLetter(instagramCol)}${rowNum}`, value: info.instagram || '' });
      if (tiktokCol >= 0) updates.push({ range: `${sheetName}!${colLetter(tiktokCol)}${rowNum}`, value: info.tiktok || '' });
      if (youtubeCol >= 0) updates.push({ range: `${sheetName}!${colLetter(youtubeCol)}${rowNum}`, value: info.youtube || '' });

      if (updates.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: getSheetId(),
          requestBody: {
            valueInputOption: 'RAW',
            data: updates.map((u) => ({
              range: u.range,
              values: [[u.value]],
            })),
          },
        });
      }
      break;
    }
  }
}

/**
 * Update a lead's status and message by matching on Title column
 * @param {string} title - The business title to match
 * @param {string} message - The generated email message
 * @param {string} status - The status (e.g., "Processed")
 */
async function updateLeadStatus(title, message, status) {
  const sheets = getClient();
  const sheetName = getSheetName();

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: getSheetId(),
    range: `${sheetName}!A1:Z`,
  });

  const rows = res.data.values || [];
  if (rows.length < 2) return;

  const headers = rows[0];
  const titleCol = headers.indexOf('Title');
  const messageCol = headers.indexOf('Message');
  const statusCol = headers.indexOf('Status');

  for (let i = 1; i < rows.length; i++) {
    if (rows[i][titleCol] === title) {
      const rowNum = i + 1;
      const updates = [];

      if (messageCol >= 0) updates.push({ range: `${sheetName}!${colLetter(messageCol)}${rowNum}`, value: message });
      if (statusCol >= 0) updates.push({ range: `${sheetName}!${colLetter(statusCol)}${rowNum}`, value: status });

      if (updates.length > 0) {
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: getSheetId(),
          requestBody: {
            valueInputOption: 'RAW',
            data: updates.map((u) => ({
              range: u.range,
              values: [[u.value]],
            })),
          },
        });
      }
      break;
    }
  }
}

/**
 * Convert column index to letter (0 = A, 1 = B, ... 25 = Z, 26 = AA)
 */
function colLetter(index) {
  let letter = '';
  while (index >= 0) {
    letter = String.fromCharCode((index % 26) + 65) + letter;
    index = Math.floor(index / 26) - 1;
  }
  return letter;
}

module.exports = {
  getSavedLeads,
  getNewLeads,
  appendLeads,
  updateLeadInfo,
  updateLeadStatus,
};
