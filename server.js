const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const cors = require('cors');
const path = require('path');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Axios instance with browser-like headers and relaxed SSL
const axiosInstance = axios.create({
  timeout: 20000,
  httpsAgent: new https.Agent({ rejectUnauthorized: false }),
  headers: {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    Connection: 'keep-alive',
    'Upgrade-Insecure-Requests': '1',
  },
});

/**
 * Resolve a potentially relative URL against a base URL.
 */
function resolveUrl(base, rel) {
  try {
    return new URL(rel, base).href;
  } catch {
    return null;
  }
}

/**
 * Determine if a string looks like an image URL.
 */
function looksLikeImage(url) {
  if (!url) return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase();
  return /\.(jpe?g|png|gif|webp|bmp|svg|tiff?|ico|avif)(\?|$|#)/.test(
    clean + '?'
  );
}

/**
 * GET /api/scrape?url=<target>
 * Returns a JSON list of absolute image URLs found on the page.
 */
app.get('/api/scrape', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'Missing url parameter' });

  let targetUrl = url.trim();
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = 'https://' + targetUrl;
  }

  try {
    const response = await axiosInstance.get(targetUrl, {
      responseType: 'text',
    });
    const html = response.data;
    const $ = cheerio.load(html);
    const imageSet = new Set();

    // 1. <img src / srcset / data-src / data-srcset / data-lazy-src ...>
    $('img').each((_, el) => {
      const attrs = [
        'src',
        'srcset',
        'data-src',
        'data-srcset',
        'data-lazy-src',
        'data-original',
        'data-image',
        'data-img',
        'data-full-url',
        'data-hi-res-src',
      ];
      attrs.forEach((attr) => {
        const val = $(el).attr(attr);
        if (!val) return;
        // srcset can contain multiple entries: "url 1x, url 2x"
        val.split(',').forEach((part) => {
          const u = part.trim().split(/\s+/)[0];
          const abs = resolveUrl(targetUrl, u);
          if (abs) imageSet.add(abs);
        });
      });
    });

    // 2. <picture><source srcset ...>
    $('source').each((_, el) => {
      const srcset = $(el).attr('srcset') || '';
      srcset.split(',').forEach((part) => {
        const u = part.trim().split(/\s+/)[0];
        const abs = resolveUrl(targetUrl, u);
        if (abs) imageSet.add(abs);
      });
    });

    // 3. CSS background-image inside style attributes
    $('[style]').each((_, el) => {
      const style = $(el).attr('style') || '';
      const matches = style.matchAll(/url\(['"]?([^'")\s]+)['"]?\)/gi);
      for (const m of matches) {
        const abs = resolveUrl(targetUrl, m[1]);
        if (abs) imageSet.add(abs);
      }
    });

    // 4. <a href> pointing directly to an image file
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const abs = resolveUrl(targetUrl, href);
      if (abs && looksLikeImage(abs)) imageSet.add(abs);
    });

    // 5. Raw URLs in inline <style> blocks
    $('style').each((_, el) => {
      const text = $(el).html() || '';
      const matches = text.matchAll(/url\(['"]?([^'")\s]+)['"]?\)/gi);
      for (const m of matches) {
        const abs = resolveUrl(targetUrl, m[1]);
        if (abs) imageSet.add(abs);
      }
    });

    // 6. og:image / twitter:image meta tags
    $('meta[property="og:image"], meta[name="twitter:image"]').each((_, el) => {
      const content = $(el).attr('content');
      if (content) {
        const abs = resolveUrl(targetUrl, content);
        if (abs) imageSet.add(abs);
      }
    });

    // Filter: only keep entries that look like image URLs OR are data URIs
    const images = [...imageSet].filter(
      (u) => looksLikeImage(u) || u.startsWith('data:image/')
    );

    res.json({ images, total: images.length, sourceUrl: targetUrl });
  } catch (err) {
    const msg =
      err.response
        ? `HTTP ${err.response.status} – ${err.response.statusText}`
        : err.message;
    res.status(500).json({ error: `Failed to fetch the page: ${msg}` });
  }
});

/**
 * POST /api/proxy-download
 * Body: { imageUrl: string }
 * Streams the image back to the browser so it can be saved without CORS issues.
 */
app.post('/api/proxy-download', async (req, res) => {
  const { imageUrl } = req.body;
  if (!imageUrl) return res.status(400).json({ error: 'Missing imageUrl' });

  // Data URIs – just echo back
  if (imageUrl.startsWith('data:image/')) {
    const [header, data] = imageUrl.split(',');
    const mimeType = header.match(/:(.*?);/)[1];
    const buffer = Buffer.from(data, 'base64');
    res.setHeader('Content-Type', mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="image.${mimeType.split('/')[1]}"`
    );
    return res.send(buffer);
  }

  try {
    const imgResp = await axiosInstance.get(imageUrl, {
      responseType: 'arraybuffer',
    });
    const contentType =
      imgResp.headers['content-type'] || 'application/octet-stream';
    const ext = contentType.split('/')[1]?.split(';')[0] || 'jpg';
    const filename =
      path.basename(new URL(imageUrl).pathname) || `image.${ext}`;

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`
    );
    res.send(Buffer.from(imgResp.data));
  } catch (err) {
    res.status(500).json({ error: `Could not fetch image: ${err.message}` });
  }
});

app.listen(PORT, () => {
  console.log(`\n✅  Image Downloader running at http://localhost:${PORT}\n`);
});
