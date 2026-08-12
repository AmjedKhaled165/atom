const axios = require('axios');
const cheerio = require('cheerio');

async function searchDDG(query) {
  try {
    const res = await axios.get('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      }
    });
    const $ = cheerio.load(res.data);
    const links = [];
    $('a.result__url').each((i, el) => links.push($(el).attr('href')));
    console.log('Results:', links.slice(0, 5));
  } catch (err) {
    console.error('Error:', err.message);
  }
}

searchDDG('مطعم التيسير فرع الشروق facebook');
