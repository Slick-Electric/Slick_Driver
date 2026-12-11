const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 4000);
const API_KEY = process.env.IOT_API_KEY || '';
const LOG_FILE = path.join(__dirname, 'telemetry.jsonl');
const records = [];

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(data, null, 2));
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (req.method === 'GET' && req.url === '/') {
    const latest = records[records.length - 1] || null;
    sendJson(res, 200, {
      service: 'JBD Smart BMS IoT Telemetry Server',
      totalRecords: records.length,
      latest,
    });
    return;
  }

  if (req.method === 'GET' && req.url.startsWith('/api/telemetry')) {
    sendJson(res, 200, {
      count: records.length,
      records: records.slice(-50),
    });
    return;
  }

  if (req.method === 'POST' && req.url.startsWith('/api/telemetry')) {
    if (API_KEY) {
      const auth = req.headers.authorization || '';
      const keyHeader = req.headers['x-api-key'] || '';
      if (auth !== `Bearer ${API_KEY}` && keyHeader !== API_KEY) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
    }

    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        if (parsed.ping) {
          sendJson(res, 200, { ok: true, pong: true });
          return;
        }
        const batch = Array.isArray(parsed.records) ? parsed.records : [parsed];
        for (const item of batch) {
          const enriched = { ...item, receivedAt: new Date().toISOString() };
          records.push(enriched);
          if (records.length > 1000) records.shift();
          fs.appendFileSync(LOG_FILE, JSON.stringify(enriched) + '\n');
        }
        const last = batch[batch.length - 1];
        console.log(
          `[${new Date().toISOString()}] Received ${batch.length} record(s)` +
            (last?.pack
              ? ` | ${last.macAddress} | ${last.pack.voltageV}V ${last.pack.currentA}A ${last.pack.socPercent}%`
              : '')
        );
        sendJson(res, 201, { ok: true, ingested: batch.length });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
    });
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`JBD IoT Telemetry Server listening on http://0.0.0.0:${PORT}`);
  console.log(`POST telemetry to http://<your-lan-ip>:${PORT}/api/telemetry`);
});
