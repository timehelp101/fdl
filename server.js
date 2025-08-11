// server.js
const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

// Browser-like headers to avoid FB blocking
const BROWSER_HEADERS = {
  'sec-fetch-user': '?1',
  'sec-ch-ua-mobile': '?0',
  'sec-fetch-site': 'none',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'cache-control': 'max-age=0',
  'upgrade-insecure-requests': '1',
  'accept-language': 'en-GB,en;q=0.9,tr-TR;q=0.8,tr;q=0.7,en-US;q=0.6',
  'sec-ch-ua': '"Google Chrome";v="123", "Chromium";v="123", ";Not A Brand";v="99"',
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  'accept':
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9',
  'referer': 'https://www.facebook.com/'
};

// ===== Helper Functions =====
const cleanStr = (s = '') => {
  try {
    return JSON.parse(`{"t":"${String(s).replace(/"/g, '\\"')}"}`).t;
  } catch {
    return s;
  }
};

const findFirst = (html, keys) => {
  for (const key of keys) {
    const re = new RegExp(`${key}"\\s*:\\s*"((?:\\\\.|[^"])*)"`, 'i');
    const m = html.match(re);
    if (m) return cleanStr(m[1]);
  }
  return null;
};

const getTitle = (html) => {
  let m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (m) return cleanStr(m[1].trim());
  m = html.match(/"title"\s*:\s*"((?:\\.|[^"])*)"/i);
  if (m) return cleanStr(m[1]);
  return '';
};

const getId = (url) => {
  let m = url.match(/\/(videos|reel)\/(\d+)/i);
  if (m) return m[2];
  m = url.match(/(\d{8,})/);
  return m ? m[1] : '';
};

// ===== Main handler =====
async function handleFacebook(req, res) {
  try {
    const url = String(req.body?.url || req.query?.url || '').trim();
    if (!url) return res.status(400).json({ success: false, message: 'Please provide the URL' });
    if (!/^https?:\/\/(www|m|mbasic)\.facebook\.com\//i.test(url)) {
      return res.status(400).json({ success: false, message: 'Only facebook.com URLs are supported' });
    }

    const resp = await axios.get(url, {
      headers: BROWSER_HEADERS,
      maxRedirects: 10,
      timeout: 20000,
      validateStatus: () => true
    });

    if (resp.status >= 400) {
      return res.status(502).json({ success: false, message: `Facebook returned HTTP ${resp.status}` });
    }

    const html = resp.data || '';
    const title = getTitle(html);

    const sd = findFirst(html, [
      'browser_native_sd_url',
      'sd_src_no_ratelimit',
      'playable_url'
    ]);

    const hd = findFirst(html, [
      'browser_native_hd_url',
      'playable_url_quality_hd',
      'hd_src_no_ratelimit'
    ]);

    const payload = {
      success: true,
      id: getId(url),
      title,
      links: {}
    };

    if (sd) payload.links['Download Low Quality'] = sd + (sd.includes('?') ? '&' : '?') + 'dl=1';
    if (hd) payload.links['Download High Quality'] = hd + (hd.includes('?') ? '&' : '?') + 'dl=1';

    if (!sd && !hd) {
      return res.status(404).json({
        success: false,
        message: 'Could not find direct video URLs. The video may be private/login-gated, or Facebook changed the page structure.'
      });
    }

    return res.json(payload);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Server error' });
  }
}

// ===== Routes =====
app.get('/api/facebook', handleFacebook);   // GET: /api/facebook?url=...
app.post('/api/facebook', handleFacebook);  // POST: { "url": "..." }

// Optional root message
app.get('/', (req, res) => res.send('OK: use /api/facebook?url=... or POST to /api/facebook'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
