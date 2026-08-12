/**
 * Firecrawl Service - Website Scraping & Info Extraction
 * Scrapes websites and extracts emails + social media links
 */

const axios = require('axios');

/**
 * Scrape a website using Firecrawl API
 * @param {string} url - The website URL to scrape
 * @returns {Promise<Object|null>} Scraped data or null on failure
 */
async function scrapeWebsite(url) {
  const token = process.env.FIRECRAWL_TOKEN;
  if (!token) throw new Error('FIRECRAWL_TOKEN is not set in .env');

  try {
    const response = await axios.post(
      'https://api.firecrawl.dev/v1/scrape',
      {
        url,
        formats: ['markdown', 'html'],
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        timeout: 60000, // 60 seconds
      }
    );

    if (response.data && response.data.success) {
      return response.data;
    }
    return null;
  } catch (err) {
    console.error(`[Firecrawl] Error scraping ${url}:`, err.message);
    return null;
  }
}

/**
 * Extract emails and social media links from HTML content
 * This is a direct port of the n8n "Extract Info" code node
 * @param {string} html - The HTML content to extract from
 * @returns {Object} Object with email, facebook, instagram, linkedin, x, tiktok, youtube
 */
function extractInfo(html) {
  if (!html) {
    return {
      email: 'Not found',
      facebook: 'Not found',
      instagram: 'Not found',
      linkedin: 'Not found',
      x: 'Not found',
      tiktok: 'Not found',
      youtube: 'Not found',
    };
  }

  // Email regex
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;

  // Social regexes
  const socialRegexes = {
    facebook: /(https?:\/\/(?:www\.)?(?:facebook|fb)\.com\/[^\s"']+)/gi,
    instagram: /(https?:\/\/(?:www\.)?(?:instagram|ig)\.com\/[^\s"']+)/gi,
    linkedin: /(https?:\/\/(?:www\.)?linkedin\.com\/[^\s"']+)/gi,
    x: /(https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^\s"']+)/gi,
    tiktok: /(https?:\/\/(?:www\.)?tiktok\.com\/[^\s"']+)/gi,
    youtube: /(https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\/[^\s"']+)/gi,
  };

  // Extract all valid emails
  let emails = [];
  const foundEmails = html.match(emailRegex);
  if (foundEmails) {
    const validEmails = foundEmails.filter(
      (e) =>
        !e.includes('example.com') &&
        !e.endsWith('.jpg') &&
        !e.endsWith('.png') &&
        !e.endsWith('.svg') &&
        !e.endsWith('.gif') &&
        !e.includes('sentry.io') &&
        !e.includes('schema.org') &&
        !e.includes('w3.org')
    );
    const uniqueEmails = [...new Set(validEmails.map((e) => e.toLowerCase()))];
    emails = uniqueEmails;
  }

  // Extract all social links per platform (deduplicated)
  const socials = {};
  for (const [name, regex] of Object.entries(socialRegexes)) {
    const matches = [...html.matchAll(regex)];
    if (matches.length > 0) {
      const urls = matches
        .map((m) => m[0].trim().replace(/[\n\r>,"'\s]+$/, ''))
        .filter((url, index, self) => self.indexOf(url) === index);
      socials[name] = urls.join(', ');
    } else {
      socials[name] = 'Not found';
    }
  }

  return {
    email: emails.length > 0 ? emails.join(', ') : 'Not found',
    facebook: socials.facebook,
    instagram: socials.instagram,
    linkedin: socials.linkedin,
    x: socials.x,
    tiktok: socials.tiktok,
    youtube: socials.youtube,
  };
}

module.exports = { scrapeWebsite, extractInfo };
