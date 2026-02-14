const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// API key priority: CLAUDE_API (Railway) > ANTHROPIC_API_KEY (.env) > fallback
const API_KEY = process.env.CLAUDE_API || process.env.ANTHROPIC_API_KEY || '';

if (!API_KEY) {
  console.warn('WARNING: No API key found. Set CLAUDE_API or ANTHROPIC_API_KEY.');
}

app.post('/api/chat', async (req, res) => {
  const { model, messages, system, max_tokens } = req.body;

  if (!API_KEY) {
    return res.status(500).json({ error: { message: 'No API key configured on server.' } });
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model,
        max_tokens: max_tokens || 12000,
        system,
        messages
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({ error: data.error || { message: 'API request failed' } });
    }

    res.json(data);
  } catch (err) {
    console.error('API Error:', err.message);
    res.status(500).json({ error: { message: err.message } });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Cloud Editor running at http://localhost:${PORT}`);
});
