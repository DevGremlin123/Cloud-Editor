/* ===== Cloud Editor — Frontend Logic ===== */

// ─── Starter HTML ───────────────────────────────────────────────────
const DEFAULT_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My Website</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');
    * { margin:0; padding:0; box-sizing:border-box; }
    body {
      font-family:'Inter',sans-serif;
      background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);
      min-height:100vh;
      display:flex; align-items:center; justify-content:center;
      padding:20px;
    }
    .card {
      background:rgba(255,255,255,0.95);
      border-radius:24px; padding:48px;
      max-width:480px; width:100%;
      box-shadow:0 25px 60px rgba(0,0,0,0.15);
      text-align:center;
    }
    .emoji { font-size:48px; margin-bottom:16px; }
    h1 { color:#2d3748; font-size:28px; font-weight:700; margin-bottom:12px; }
    p  { color:#718096; font-size:16px; line-height:1.6; margin-bottom:32px; }
    .btn {
      background:linear-gradient(135deg,#667eea,#764ba2);
      color:#fff; border:none; padding:14px 36px;
      border-radius:50px; font-size:16px; font-weight:600;
      cursor:pointer; transition:transform .2s,box-shadow .2s;
      font-family:inherit;
    }
    .btn:hover { transform:translateY(-2px); box-shadow:0 8px 25px rgba(102,126,234,0.4); }
  </style>
</head>
<body>
  <div class="card">
    <div class="emoji">✨</div>
    <h1>Welcome to My Website</h1>
    <p>This is your starting template. Use the AI chat to modify this page — add features, change styles, or build something new!</p>
    <button class="btn">Get Started</button>
  </div>
</body>
</html>`;

// ─── System prompt ──────────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a fast HTML/CSS/JS editor. You receive the user's current HTML and an instruction.

RESPOND WITH ONLY a JSON object — no markdown fences, no explanation:
{
  "summary": "One-line description of what you changed",
  "edits": [
    { "find": "exact substring from current HTML", "replace": "the replacement text" }
  ]
}

RULES:
1. Each "find" MUST be an EXACT substring copied from the current HTML (including whitespace).
2. Each "find" MUST appear exactly once in the document. Include enough surrounding context (a few lines) to be unique.
3. "replace" is what replaces that substring. It can be longer (to insert) or shorter (to delete).
4. Use the MINIMUM number of edits. For a color change, one edit. For adding a button, one edit at the insertion point.
5. For insertions: find the nearest existing line(s) where you want to insert, include them in "find", then in "replace" include those same lines PLUS the new content.
6. Match the existing design language — same fonts, colors, border-radius, shadows, spacing patterns.
7. Keep CSS in <style>, JS in <script> before </body>.
8. NEVER output the full HTML document. Only output the targeted edits.
9. For interactive features, use vanilla JS.`;

// ─── State ──────────────────────────────────────────────────────────
let editor;                // CodeMirror instance
let currentModel = 'claude-sonnet-4-5-20250929';
let undoStack   = [];
let isLoading   = false;

// ─── Login ──────────────────────────────────────────────────────────
function getTimeKey() {
  // Returns array of valid keys (current minute ± 1 min tolerance)
  const keys = [];
  for (let offset = -1; offset <= 1; offset++) {
    const d = new Date(Date.now() + offset * 60000);
    let h = d.getHours() % 12;
    if (h === 0) h = 12;
    const hh = String(h).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    keys.push((hh + mm).split('').reverse().join(''));
  }
  return keys;
}

function initLogin() {
  if (sessionStorage.getItem('cloud_editor_auth')) {
    showApp();
    return;
  }

  const screen  = document.getElementById('loginScreen');
  const input   = document.getElementById('loginPass');
  const btn     = document.getElementById('loginBtn');
  const hint    = document.getElementById('loginHint');

  function tryLogin() {
    const val  = input.value.trim();
    const keys = getTimeKey();
    if (keys.includes(val)) {
      sessionStorage.setItem('cloud_editor_auth', '1');
      screen.style.transition = 'opacity .4s';
      screen.style.opacity = '0';
      setTimeout(showApp, 400);
    } else {
      input.classList.add('shake');
      hint.textContent = 'Incorrect time-key. Try again.';
      setTimeout(() => input.classList.remove('shake'), 400);
    }
  }

  btn.addEventListener('click', tryLogin);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') tryLogin(); });
  input.focus();
}

function showApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('mainApp').style.display = '';
  initEditor();
}

// ─── Editor ─────────────────────────────────────────────────────────
function initEditor() {
  editor = CodeMirror.fromTextArea(document.getElementById('codeEditor'), {
    mode: 'htmlmixed',
    lineNumbers: true,
    lineWrapping: true,
    tabSize: 2,
    indentWithTabs: false,
    matchBrackets: true,
    autoCloseTags: true,
  });

  editor.setValue(DEFAULT_HTML);

  let debounce;
  editor.on('change', () => {
    clearTimeout(debounce);
    debounce = setTimeout(updatePreview, 300);
  });

  initModelSelector();
  initViewTabs();
  initChat();
  initUndo();
  updatePreview();
}

function updatePreview() {
  document.getElementById('previewFrame').srcdoc = editor.getValue();
}

// ─── Model selector ─────────────────────────────────────────────────
function initModelSelector() {
  document.querySelectorAll('.pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentModel = btn.dataset.model;
    });
  });
}

// ─── View tabs ──────────────────────────────────────────────────────
function initViewTabs() {
  document.querySelectorAll('.vtab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.vtab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('editorContent').dataset.view = tab.dataset.view;
      setTimeout(() => editor.refresh(), 50);
    });
  });
}

// ─── Chat ───────────────────────────────────────────────────────────
function initChat() {
  const input   = document.getElementById('chatInput');
  const sendBtn = document.getElementById('sendBtn');

  sendBtn.addEventListener('click', sendMessage);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
}

async function sendMessage() {
  const input   = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message || isLoading) return;

  input.value = '';
  isLoading = true;
  setInputEnabled(false);

  // Save undo state
  const currentHtml = editor.getValue();
  undoStack.push({ html: currentHtml, label: message });
  updateUndoUI();

  // Show user message + thinking indicator
  addMsg('user', message);
  const thinkingEl = addThinking();

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: currentModel,
        system: SYSTEM_PROMPT,
        max_tokens: 4096,
        messages: [{
          role: 'user',
          content: `Current HTML:\n\n${currentHtml}\n\nInstruction: ${message}`
        }]
      })
    });

    const data = await res.json();

    if (data.error) throw new Error(data.error.message || 'API error');

    const text = data.content[0].text;
    removeEl(thinkingEl);

    // Try JSON edit approach first
    let applied = false;
    try {
      const clean = text.replace(/^```json?\s*\n?/i, '').replace(/```\s*$/, '').trim();
      const result = JSON.parse(clean);
      if (result.edits && Array.isArray(result.edits)) {
        let html = currentHtml;
        let failed = 0;
        for (const edit of result.edits) {
          const idx = html.indexOf(edit.find);
          if (idx === -1) { failed++; continue; }
          html = html.slice(0, idx) + edit.replace + html.slice(idx + edit.find.length);
        }
        if (failed < result.edits.length) {
          editor.setValue(html);
          updatePreview();
          const summary = result.summary || 'Changes applied!';
          addMsg('assistant', failed ? `${summary} (${failed} edit(s) skipped)` : summary);
          applied = true;
        }
      }
    } catch (_) { /* not JSON, fall through */ }

    // Fallback: treat response as full HTML
    if (!applied) {
      const html = extractHtml(text);
      if (html) {
        editor.setValue(html);
        updatePreview();
        addMsg('assistant', 'Done — changes applied!');
      } else {
        addMsg('assistant', text.length > 600 ? text.slice(0, 600) + '...' : text);
      }
    }
  } catch (err) {
    removeEl(thinkingEl);
    addMsg('error', err.message);
    // Remove failed entry from undo stack
    undoStack.pop();
    updateUndoUI();
  } finally {
    isLoading = false;
    setInputEnabled(true);
    document.getElementById('chatInput').focus();
  }
}

// ─── HTML extraction ────────────────────────────────────────────────
function extractHtml(text) {
  // Markdown code block
  const fenced = text.match(/```html?\s*\n?([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();

  // Starts with doctype or html tag
  const docMatch = text.match(/(<!DOCTYPE[\s\S]*)/i);
  if (docMatch) return docMatch[1].trim();

  const htmlMatch = text.match(/(<html[\s\S]*<\/html>)/i);
  if (htmlMatch) return htmlMatch[1].trim();

  if (text.trim().startsWith('<')) return text.trim();

  return null;
}

// ─── Undo ───────────────────────────────────────────────────────────
function initUndo() {
  document.getElementById('undoBtn').addEventListener('click', undo);
}

function undo() {
  if (!undoStack.length) return;
  const prev = undoStack.pop();
  editor.setValue(prev.html);
  updatePreview();
  updateUndoUI();
  addMsg('system', `Undid: "${prev.label}"`);
}

function updateUndoUI() {
  const btn   = document.getElementById('undoBtn');
  const badge = document.getElementById('undoBadge');
  btn.disabled = undoStack.length === 0;
  badge.textContent = undoStack.length || '';
}

// ─── UI helpers ─────────────────────────────────────────────────────
function addMsg(role, text) {
  const container = document.getElementById('chatMessages');
  const welcome   = document.getElementById('welcomeMsg');
  if (welcome) welcome.remove();

  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.textContent = text;
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
  return el;
}

function addThinking() {
  const container = document.getElementById('chatMessages');
  const el = document.createElement('div');
  el.className = 'thinking';
  el.innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
  return el;
}

function removeEl(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

function setInputEnabled(on) {
  document.getElementById('chatInput').disabled  = !on;
  document.getElementById('sendBtn').disabled    = !on;
  if (editor) editor.setOption('readOnly', !on);
}

// ─── Init ───────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', initLogin);
