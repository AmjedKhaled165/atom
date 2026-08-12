/**
 * Apify Service - Google Maps Scraping
 * Uses the Apify Google Places Crawler to find businesses
 */

const axios = require('axios');

const APIFY_BASE_URL = 'https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items';

/**
 * Scrape Google Maps for businesses matching the search criteria
 * @param {string} searchTerm - What to search for (e.g., "restaurants", "dentists")
 * @param {string} location - City/location to search in
 * @param {Object} advancedSettings - Advanced Apify crawler settings
 * @returns {Promise<Array>} Array of business objects from Google Maps
 */
async function scrapeGoogleMaps(searchTerm, location, advancedSettings = {}) {
  const token = process.env.APIFY_TOKEN;
  if (!token) throw new Error('APIFY_TOKEN is not set in .env');

  const url = `${APIFY_BASE_URL}?token=${token}`;
  
  // Extract settings with defaults based on the original n8n JSON
  const lang = advancedSettings.language || 'ar';
  const maxPlaces = advancedSettings.maxCrawledPlacesPerSearch || 10;
  const maxImg = advancedSettings.maxImages || 0;
  const maxEnrichment = advancedSettings.maximumLeadsEnrichmentRecords || 0;
  const includeWeb = advancedSettings.includeWebResults || false;
  const scrapeContacts = advancedSettings.scrapeContacts || false;
  const scrapeReviews = advancedSettings.scrapeReviewsPersonalData !== false; // default true in n8n
  const scrapeDirs = advancedSettings.scrapeDirectories || false;
  const scrapeImgAuthors = advancedSettings.scrapeImageAuthors || false;
  const scrapeDetails = advancedSettings.scrapePlaceDetailPage || false;
  const scrapeReservations = advancedSettings.scrapeTableReservationProvider || false;
  const skipClosed = advancedSettings.skipClosedPlaces || false;

  const body = {
    includeWebResults: includeWeb,
    language: lang,
    locationQuery: location,
    maxCrawledPlacesPerSearch: parseInt(maxPlaces, 10),
    maxImages: parseInt(maxImg, 10),
    maximumLeadsEnrichmentRecords: parseInt(maxEnrichment, 10),
    scrapeContacts: scrapeContacts,
    scrapeDirectories: scrapeDirs,
    scrapeImageAuthors: scrapeImgAuthors,
    scrapePlaceDetailPage: scrapeDetails,
    scrapeReviewsPersonalData: scrapeReviews,
    scrapeTableReservationProvider: scrapeReservations,
    searchStringsArray: [searchTerm],
    skipClosedPlaces: skipClosed,
  };

  const response = await axios.post(url, body, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    timeout: 300000, // 5 minutes timeout - Apify can be slow to start containers
  });

  return response.data || [];
}

module.exports = { scrapeGoogleMaps };
