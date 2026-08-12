/**
 * Apify Web Search Service - Google Search Scraping
 * Uses Apify's Google Search Scraper to find businesses via web search
 * This runs alongside Google Maps scraping to maximize leads
 */

const axios = require('axios');

const APIFY_GOOGLE_SEARCH_URL = 'https://api.apify.com/v2/acts/apify~google-search-scraper/run-sync-get-dataset-items';

/**
 * Search Google via Apify and return business results
 * @param {string} myService - The service provided (e.g. Web Design)
 * @param {string} searchTerm - What to search for (e.g. dentists)
 * @param {string} location - City/location to search in
 * @param {Object} webSettings - Web search settings
 * @returns {Promise<Array>} Array of search results normalized to match Maps format
 */
async function scrapeGoogleSearch(myService, searchTerm, location, webSettings = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error('APIFY_TOKEN is not set in .env');

  const url = `${APIFY_GOOGLE_SEARCH_URL}?token=${token}`;

  const maxResults = webSettings.webMaxResults || 20;
  const language = webSettings.language || 'ar';
  const countryCode = webSettings.webCountryCode || '';

  // Build smart search queries based on whether the user provided a specific service
  let queries = [];
  
  if (myService) {
    // Intent-based queries looking for people/businesses needing this service
    // Include social media platforms (excluding LinkedIn per user request)
    const socialSites = `(site:twitter.com OR site:x.com OR site:facebook.com OR site:reddit.com OR site:instagram.com OR site:tiktok.com)`;
    
    queries = [
      `${socialSites} ${searchTerm} ${location} (need OR looking OR مطلوب OR أحتاج OR ابحث) ${myService}`,
      `${searchTerm} ${location} (مطلوب OR أحتاج OR ابحث) ${myService} inurl:forum`,
      `${socialSites} ${searchTerm} ${myService}`,
      `${searchTerm} ${myService} inurl:forum`
    ];
  } else {
    // Standard business search
    queries = [
      `${searchTerm} in ${location}`,
      `${searchTerm} ${location} contact email`,
    ];
  }

  const body = {
    queries: queries.join('\n'),
    maxPagesPerQuery: Math.ceil(maxResults / 10),
    resultsPerPage: 10,
    languageCode: language,
    mobileResults: false,
    includeUnfilteredResults: false,
  };

  // Add country code if provided
  if (countryCode) {
    body.countryCode = countryCode;
  }

  try {
    const response = await axios.post(url, body, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      timeout: 300000, // 5 minutes timeout - Apify can be slow to start containers
    });

    const rawResults = response.data || [];

    // Normalize web results to match the Maps format so pipeline can process them uniformly
    const normalized = normalizeWebResults(rawResults, searchTerm, location, myService);
    return normalized;
  } catch (err) {
    console.error('[Apify Web] Error:', err.message);
    return [];
  }
}

/**
 * Normalize Google Search results to match the Google Maps format
 * so the pipeline can handle both sources uniformly
 * @param {Array} results - Raw Apify Google Search results
 * @param {string} searchTerm - Original search term
 * @param {string} location - Original location
 * @param {string} myService - The service provided
 * @returns {Array} Normalized results matching Maps schema
 */
function normalizeWebResults(results, searchTerm, location, myService) {
  if (!results || !Array.isArray(results)) return [];

  const normalized = [];
  const seenUrls = new Set();

  for (const result of results) {
    // Handle organic results
    const organicResults = result.organicResults || [];

    for (const item of organicResults) {
      const itemUrl = item.url || '';

      // Define standard exclusions
      const isSocialMedia = itemUrl.includes('facebook.com') ||
                            itemUrl.includes('instagram.com') ||
                            itemUrl.includes('twitter.com') ||
                            itemUrl.includes('x.com') ||
                            itemUrl.includes('linkedin.com') ||
                            itemUrl.includes('tiktok.com') ||
                            itemUrl.includes('reddit.com');
                            
      const isGeneric = itemUrl.includes('google.com') ||
                        itemUrl.includes('wikipedia.org') ||
                        itemUrl.includes('yelp.com') ||
                        itemUrl.includes('tripadvisor.com');

      // Skip generic sites. If doing B2B search (!myService), also skip social media.
      // If doing Intent search (myService), KEEP social media.
      if (seenUrls.has(itemUrl) || isGeneric || (!myService && isSocialMedia)) {
        continue;
      }

      seenUrls.add(itemUrl);

      // Create a Maps-compatible object
      normalized.push({
        title: item.title || 'Unknown',
        // categoryName will be inferred from searchTerm
        categoryName: searchTerm,
        // address info
        state: '',
        city: location,
        street: '',
        // website from the search result URL
        website: itemUrl,
        // no phone from web search
        phone: '',
        // no rating from web search
        totalScore: 1, // give it a score of 1 so it passes the reviews filter
        reviewsCount: 0,
        // Mark the source
        _source: 'web',
      });
    }
  }

  return normalized;
}

/**
 * Perform a targeted Google Search to find social media links for businesses without websites
 * @param {Array} leads - Array of lead objects
 * @returns {Promise<Object>} Map of lead Title to social URLs { facebook, instagram, linkedin, twitter, tiktok }
 */
async function searchSocialMedia(leads) {
  if (!leads || leads.length === 0) return {};

  const token = process.env.APIFY_TOKEN;
  if (!token) return {};

  const url = `${APIFY_GOOGLE_SEARCH_URL}?token=${token}`;
  
  // Build queries for each lead
  const queries = leads.map(l => `"${l.Title}" ${l.City || ''} site:facebook.com OR site:instagram.com OR site:linkedin.com OR site:twitter.com OR site:tiktok.com`);

  const body = {
    queries: queries.join('\n'),
    maxPagesPerQuery: 1,
    resultsPerPage: 5,
    mobileResults: false,
    includeUnfilteredResults: false,
  };

  try {
    const response = await axios.post(url, body, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      timeout: 300000,
    });

    const rawResults = response.data || [];
    const socialMap = {};

    for (const result of rawResults) {
      const query = result.searchQuery?.term || '';
      // Find which lead this query belongs to
      const matchedLead = leads.find(l => query.includes(`"${l.Title}"`));
      if (!matchedLead) continue;

      const title = matchedLead.Title;
      if (!socialMap[title]) {
        socialMap[title] = { facebook: 'Not found', instagram: 'Not found', linkedin: 'Not found', twitter: 'Not found', tiktok: 'Not found' };
      }

      const organicResults = result.organicResults || [];
      for (const item of organicResults) {
        const urlStr = (item.url || '').toLowerCase();
        if (urlStr.includes('facebook.com') && socialMap[title].facebook === 'Not found') socialMap[title].facebook = item.url;
        if (urlStr.includes('instagram.com') && socialMap[title].instagram === 'Not found') socialMap[title].instagram = item.url;
        if (urlStr.includes('linkedin.com') && socialMap[title].linkedin === 'Not found') socialMap[title].linkedin = item.url;
        if (urlStr.includes('twitter.com') || urlStr.includes('x.com') && socialMap[title].twitter === 'Not found') socialMap[title].twitter = item.url;
        if (urlStr.includes('tiktok.com') && socialMap[title].tiktok === 'Not found') socialMap[title].tiktok = item.url;
      }
    }

    return socialMap;
  } catch (err) {
    console.error('[Apify Social Search] Error:', err.message);
    return {};
  }
}

module.exports = { scrapeGoogleSearch, searchSocialMedia };
