require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { runAnalysis } = require('./agent');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.get('/api/analyse', async (req, res) => {
  const { idea } = req.query;
  if (!idea) return res.status(400).json({ error: 'No business idea provided' });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  if (res.socket) res.socket.setNoDelay(true);
  res.flushHeaders();

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runAnalysis(idea, send);
  } catch (err) {
    console.error('[server] runAnalysis error:', err.message);
    send('error', { message: err.message });
  } finally {
    res.end();
  }
});

// Serve React build in production
const clientBuild = path.join(__dirname, '..', 'client', 'build');
if (fs.existsSync(clientBuild)) {
  app.use(express.static(clientBuild));
  app.get('*', (req, res) =>
    res.sendFile(path.join(clientBuild, 'index.html'))
  );
}

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
