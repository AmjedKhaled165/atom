/**
 * Pipeline Service
 * Orchestrates the entire lead generation workflow
 * This is the direct equivalent of the n8n workflow execution
 *
 * Flow:
 * 1. Scrape Google Maps (Apify)
 * 2. Get existing leads from Google Sheets
 * 3. Filter duplicates (by title)
 * 4. Filter leads with reviews > 0
 * 5. Save new leads to sheet
 * 6. Get new leads (no status)
 * 7. Filter leads with websites
 * 8. Loop: Scrape website → Extract info → Update sheet
 * 9. Loop: Generate AI email → Update sheet
 * 10. Send completion notification
 */

const { scrapeGoogleMaps } = require('./apify');
const { scrapeGoogleSearch, searchSocialMedia } = require('./apify-web');
const { getSavedLeads, getNewLeads, appendLeads, updateLeadInfo, updateLeadStatus } = require('./sheets');
const { scrapeWebsite, extractInfo } = require('./firecrawl');
const { generateEmail } = require('./email-generator');
const { sendCompletionEmail } = require('./notifier');

// Track active pipeline runs
const activeRuns = new Map();

/**
 * Run the full lead generation pipeline
 * @param {string} myService - The service provided by the user (e.g. Web Design)
 * @param {string} searchTerm - What to search for (e.g. dentists)
 * @param {string} location - Where to search
 * @param {Object} advancedSettings - Advanced Apify settings
 * @param {Function} emitProgress - Callback to emit progress updates (for Socket.io)
 * @returns {Promise<Object>} Result summary
 */
async function runPipeline(myService, searchTerm, location, advancedSettings, emitProgress) {
  const runId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const progress = (step, message, data = {}) => {
    const update = { runId, step, message, timestamp: new Date().toISOString(), ...data };
    if (emitProgress) emitProgress(update);
    console.log(`[Pipeline][${step}] ${message}`);
  };

  activeRuns.set(runId, { status: 'running', myService, searchTerm, location, startedAt: new Date() });

  try {
    // =============================================
    // STEP 1: Scrape Google Maps + Google Web (in parallel)
    // =============================================
    const enableWebSearch = advancedSettings && advancedSettings.enableWebSearch;

    // Always run Maps scraping
    progress('scrape-maps', `🗺️ Scraping Google Maps for "${searchTerm}" in "${location}"...`);
    
    if (enableWebSearch) {
      progress('scrape-web', `🌐 Also searching Google Web for "${myService ? myService + ' for ' : ''}${searchTerm}" in "${location}"...`);
    }

    // Run both scrapers in parallel
    const scraperPromises = [
      scrapeGoogleMaps(searchTerm, location, advancedSettings)
        .then(results => ({ source: 'maps', results }))
        .catch(err => ({ source: 'maps', results: [], error: err.message })),
    ];

    if (enableWebSearch) {
      scraperPromises.push(
        scrapeGoogleSearch(myService, searchTerm, location, advancedSettings)
          .then(results => ({ source: 'web', results }))
          .catch(err => ({ source: 'web', results: [], error: err.message })),
      );
    }

    const scraperResults = await Promise.all(scraperPromises);

    // Process results
    let mapsPlaces = [];
    let webPlaces = [];

    for (const result of scraperResults) {
      if (result.error) {
        progress(`scrape-${result.source}`, `⚠️ ${result.source === 'maps' ? 'Google Maps' : 'Google Web'} error: ${result.error}`, { error: true });
        // If Maps failed entirely, throw
        if (result.source === 'maps' && !enableWebSearch) throw new Error(result.error);
      }
      if (result.source === 'maps') mapsPlaces = result.results || [];
      if (result.source === 'web') webPlaces = result.results || [];
    }

    progress('scrape-maps', `✅ Found ${mapsPlaces.length} places on Google Maps`, { count: mapsPlaces.length });
    if (enableWebSearch) {
      progress('scrape-web', `✅ Found ${webPlaces.length} results from Google Web`, { count: webPlaces.length });
    }

    // Merge results: Maps first, then Web (deduplicated by title)
    const seenTitles = new Set();
    const scrapedPlaces = [];

    // Maps results take priority
    for (const place of mapsPlaces) {
      const name = (place.title || '').toLowerCase().trim();
      if (name && !seenTitles.has(name)) {
        seenTitles.add(name);
        scrapedPlaces.push(place);
      }
    }

    // Add web results that aren't duplicates
    for (const place of webPlaces) {
      const name = (place.title || '').toLowerCase().trim();
      if (name && !seenTitles.has(name)) {
        seenTitles.add(name);
        scrapedPlaces.push(place);
      }
    }

    const totalMerged = scrapedPlaces.length;
    const duplicatesRemoved = (mapsPlaces.length + webPlaces.length) - totalMerged;
    
    if (enableWebSearch) {
      progress('merge-results', `🔗 Merged: ${totalMerged} unique leads (Maps: ${mapsPlaces.length} + Web: ${webPlaces.length} - ${duplicatesRemoved} duplicates)`);
    }

    if (scrapedPlaces.length === 0) {
      progress('done', '⚠️ No results found. Try a different search term or location.');
      activeRuns.set(runId, { ...activeRuns.get(runId), status: 'completed', result: 'no_results' });
      return { runId, status: 'no_results', message: 'No places found' };
    }

    // =============================================
    // STEP 2: Get existing leads from sheet
    // =============================================
    progress('get-saved', '📋 Fetching saved leads from Google Sheets...');
    let savedLeads;
    try {
      savedLeads = await getSavedLeads();
    } catch (err) {
      progress('get-saved', `❌ Google Sheets error: ${err.message}`, { error: true });
      throw err;
    }
    progress('get-saved', `📋 Found ${savedLeads.length} existing leads in sheet`);

    // =============================================
    // STEP 3: Filter duplicates (by title)
    // =============================================
    progress('filter-duplicates', '🔄 Filtering duplicates...');
    const existingTitles = new Set(
      savedLeads
        .map((e) => (e.Title || e.title || '').toLowerCase().trim())
        .filter(Boolean)
    );

    const newPlaces = scrapedPlaces.filter((place) => {
      const name = (place.title || place.Title || '').toLowerCase().trim();
      return name && !existingTitles.has(name);
    });

    progress('filter-duplicates', `🔄 ${newPlaces.length} new leads after filtering duplicates (removed ${scrapedPlaces.length - newPlaces.length} duplicates)`);

    if (newPlaces.length === 0) {
      progress('done', '⚠️ All scraped places already exist in the sheet. No new leads.');
      activeRuns.set(runId, { ...activeRuns.get(runId), status: 'completed', result: 'no_new' });
      return { runId, status: 'no_new', message: 'No new leads found (all duplicates)' };
    }

    // =============================================
    // STEP 4: Filter reviews > 0
    // =============================================
    progress('filter-reviews', '⭐ Filtering leads with reviews > 0...');
    const withReviews = newPlaces.filter((p) => p.totalScore > 0);
    progress('filter-reviews', `⭐ ${withReviews.length} leads have reviews > 0`);

    if (withReviews.length === 0) {
      progress('done', '⚠️ No leads with reviews found.');
      activeRuns.set(runId, { ...activeRuns.get(runId), status: 'completed', result: 'no_reviews' });
      return { runId, status: 'no_reviews', message: 'No leads with reviews > 0' };
    }

    // =============================================
    // STEP 5: Save new leads to sheet
    // =============================================
    progress('save-leads', `💾 Saving ${withReviews.length} new leads to Google Sheets...`);
    await appendLeads(withReviews);
    progress('save-leads', `✅ Saved ${withReviews.length} leads to sheet`);

    // =============================================
    // STEP 6: Get new leads (status = empty)
    // =============================================
    progress('get-new', '📥 Fetching new leads for processing...');
    const leadsToProcess = await getNewLeads();
    progress('get-new', `📥 ${leadsToProcess.length} leads to process`);

    // =============================================
    // STEP 7: Filter leads with websites
    // =============================================
    const leadsWithWebsite = leadsToProcess.filter((l) => l.Website && l.Website.trim());
    progress('filter-website', `🌐 ${leadsWithWebsite.length} leads have websites`);

    // =============================================
    // STEP 8: Loop - Website Scraping & Info Extraction
    // =============================================
    progress('scrape-websites', `🔎 Starting website scraping loop (${leadsWithWebsite.length} sites)...`);

    for (let i = 0; i < leadsWithWebsite.length; i++) {
      const lead = leadsWithWebsite[i];
      const website = lead.Website;

      progress('scrape-websites', `🔎 [${i + 1}/${leadsWithWebsite.length}] Scraping: ${website}`, {
        current: i + 1,
        total: leadsWithWebsite.length,
      });

      // Check if website starts with http
      if (!website.startsWith('http')) {
        progress('scrape-websites', `⏭️ Skipping ${website} (no http prefix)`);
        continue;
      }

      // Scrape website
      const scrapeResult = await scrapeWebsite(website);

      if (scrapeResult && scrapeResult.data && scrapeResult.data.html) {
        // Extract info
        const info = extractInfo(scrapeResult.data.html);
        progress('scrape-websites', `📧 Extracted: Email=${info.email !== 'Not found' ? '✓' : '✗'}, Social=${Object.values(info).filter((v) => v !== 'Not found').length - (info.email !== 'Not found' ? 1 : 0)} found`);

        // Update sheet
        await updateLeadInfo(website, lead.Title, info);
      } else {
        progress('scrape-websites', `⚠️ Could not scrape ${website}`);
      }

      // Random delay 1-5 seconds (same as n8n workflow)
      const delay = (Math.random() * 4 + 1) * 1000;
      await sleep(delay);
    }

    progress('scrape-websites', '✅ Website scraping loop complete');

    // =============================================
    // STEP 8b: Social Media Search for Leads WITHOUT Websites
    // =============================================
    const leadsWithoutWebsite = leadsToProcess.filter((l) => !l.Website || !l.Website.trim());
    if (leadsWithoutWebsite.length > 0) {
      progress('search-social', `🔍 Searching Google for social media of ${leadsWithoutWebsite.length} leads without websites...`);
      
      const socialMap = await searchSocialMedia(leadsWithoutWebsite);
      
      for (const lead of leadsWithoutWebsite) {
        const title = lead.Title;
        if (socialMap[title]) {
          const info = {
            email: 'Not found',
            facebook: socialMap[title].facebook,
            instagram: socialMap[title].instagram,
            linkedin: socialMap[title].linkedin,
            x: socialMap[title].twitter,
            tiktok: socialMap[title].tiktok,
            youtube: 'Not found'
          };
          
          // Only update if we found at least one link
          const foundAny = Object.values(info).some(v => v !== 'Not found');
          if (foundAny) {
            progress('search-social', `✅ Found social links for: ${title}`);
            await updateLeadInfo('', title, info);
          }
        }
      }
      progress('search-social', `✅ Social media search complete`);
    }

    // =============================================
    // STEP 9: Loop - AI Email Generation
    // =============================================
    // Re-fetch new leads to get the updated data
    const leadsForEmails = await getNewLeads();
    progress('generate-emails', `🤖 Generating emails for ${leadsForEmails.length} leads...`);

    for (let i = 0; i < leadsForEmails.length; i++) {
      const lead = leadsForEmails[i];

      progress('generate-emails', `🤖 [${i + 1}/${leadsForEmails.length}] Generating email for: ${lead.Title}`, {
        current: i + 1,
        total: leadsForEmails.length,
      });

      const emailText = await generateEmail(lead, myService);

      // Update sheet with message and status
      await updateLeadStatus(lead.Title, emailText, 'Processed');

      progress('generate-emails', `✅ Email generated for: ${lead.Title}`);
    }

    progress('generate-emails', '✅ Email generation complete');

    // =============================================
    // STEP 10: Send completion notification
    // =============================================
    progress('notify', '📬 Sending completion notification...');
    await sendCompletionEmail(searchTerm, location, leadsForEmails.length);
    progress('notify', '✅ Notification sent');

    // Done
    progress('done', `🎉 Pipeline complete! Processed ${leadsForEmails.length} leads.`, {
      totalScraped: scrapedPlaces.length,
      newLeads: withReviews.length,
      processed: leadsForEmails.length,
    });

    activeRuns.set(runId, { ...activeRuns.get(runId), status: 'completed', result: 'success' });

    return {
      runId,
      status: 'success',
      totalScraped: scrapedPlaces.length,
      newLeads: withReviews.length,
      processed: leadsForEmails.length,
    };
  } catch (err) {
    progress('error', `❌ Pipeline error: ${err.message}`, { error: true });
    activeRuns.set(runId, { ...activeRuns.get(runId), status: 'error', error: err.message });
    throw err;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getActiveRuns() {
  return Object.fromEntries(activeRuns);
}

module.exports = { runPipeline, getActiveRuns };
