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
const SYSTEM_PROMPT = `You are Cloud Editor's AI engine. You receive the user's current HTML document and an editing instruction.

ALWAYS respond with a single JSON object. No markdown fences. No explanation outside the JSON.

You have TWO modes. Pick the right one:

═══ MODE "edit" — for SMALL / MEDIUM changes ═══
Use when: changing colors, fixing text, adding a button, tweaking styles, adding a section, small features.
{
  "mode": "edit",
  "summary": "One-line description of what you changed",
  "edits": [
    { "find": "exact lines copied from the HTML", "replace": "the replacement" }
  ]
}
EDIT RULES:
• Copy each "find" string EXACTLY character-for-character from the provided HTML. Every space, every newline, every quote must match perfectly.
• Include 2-3 full surrounding lines so the match is unique in the document.
• "replace" contains the modified version of that exact region.
• For INSERTIONS: copy the lines around the insertion point into "find", then in "replace" include those same lines PLUS the new content.
• Use the fewest edits possible.

═══ MODE "full" — for LARGE changes / new pages ═══
Use when: building a new page from scratch, complete redesign, replacing the whole layout, changing the entire theme, or when >50% of the code would change.
{
  "mode": "full",
  "summary": "One-line description of what you built",
  "html": "<!DOCTYPE html>...complete valid HTML document...</html>"
}

═══ GENERAL RULES (both modes) ═══
• Analyze the existing design system (colors, fonts, spacing, radius, shadows) and match it for any new elements.
• CSS goes inside <style> in <head>. JS goes inside <script> before </body>.
• Use vanilla JavaScript for interactive features.
• Ensure the page is responsive and accessible.
• Never remove existing elements unless the user explicitly asks.`;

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
        max_tokens: 12000,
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

    const outcome = processResponse(text, currentHtml);

    if (outcome.ok) {
      editor.setValue(outcome.html);
      updatePreview();
      addMsg('assistant', outcome.summary);
    } else {
      addMsg('error', outcome.error);
      undoStack.pop();
      updateUndoUI();
    }
  } catch (err) {
    removeEl(thinkingEl);
    addMsg('error', err.message);
    undoStack.pop();
    updateUndoUI();
  } finally {
    isLoading = false;
    setInputEnabled(true);
    document.getElementById('chatInput').focus();
  }
}

// ─── Response processing (all strategies) ───────────────────────────
function processResponse(text, currentHtml) {
  // Step 1: Try to parse as JSON (strip markdown fences if present)
  let parsed = null;
  try {
    const clean = text
      .replace(/^[\s\S]*?(?=\{)/,'')          // strip anything before first {
      .replace(/\}[^}]*$/,'}');                // strip anything after last }
    // Find the outermost JSON object
    const jsonStr = extractJsonObject(clean);
    parsed = JSON.parse(jsonStr);
  } catch (_) {}

  if (parsed) {
    // ── Full mode ──
    if (parsed.mode === 'full' && parsed.html) {
      const html = parsed.html.trim();
      if (looksLikeHtml(html)) {
        return { ok: true, html, summary: parsed.summary || 'Page rebuilt!' };
      }
    }

    // ── Edit mode ──
    if (parsed.edits && Array.isArray(parsed.edits) && parsed.edits.length > 0) {
      const result = applyEditsAtomic(currentHtml, parsed.edits);
      if (result.ok) {
        return { ok: true, html: result.html, summary: parsed.summary || 'Changes applied!' };
      }
      // Edit mode failed — check if any single replace looks like full HTML (AI misused edit mode)
      for (const edit of parsed.edits) {
        if (edit.replace && looksLikeHtml(edit.replace.trim())) {
          return { ok: true, html: edit.replace.trim(), summary: parsed.summary || 'Page rebuilt!' };
        }
      }
    }
  }

  // Step 2: Fallback — extract raw HTML from the response text
  const rawHtml = extractHtml(text);
  if (rawHtml && looksLikeHtml(rawHtml)) {
    return { ok: true, html: rawHtml, summary: 'Changes applied!' };
  }

  return { ok: false, error: 'Could not apply changes — try rephrasing or simplifying your request.' };
}

// ─── Atomic edit application ────────────────────────────────────────
function applyEditsAtomic(html, edits) {
  let result = html;
  for (const edit of edits) {
    const applied = applyOneEdit(result, edit.find, edit.replace);
    if (applied === null) return { ok: false };
    result = applied;
  }
  if (!looksLikeHtml(result)) return { ok: false };
  return { ok: true, html: result };
}

function applyOneEdit(html, find, replace) {
  // Strategy 1: exact indexOf
  const idx = html.indexOf(find);
  if (idx !== -1) {
    return html.slice(0, idx) + replace + html.slice(idx + find.length);
  }

  // Strategy 2: trimmed line-sequence match
  const result = fuzzyLineMatch(html, find, replace);
  if (result !== null) return result;

  // Strategy 3: collapsed-whitespace match
  const result2 = normalizedMatch(html, find, replace);
  if (result2 !== null) return result2;

  return null;
}

function fuzzyLineMatch(html, find, replace) {
  const htmlLines = html.split('\n');
  const findLines = find.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (findLines.length === 0) return null;

  for (let i = 0; i < htmlLines.length; i++) {
    if (htmlLines[i].trim() !== findLines[0]) continue;

    // Try to match the rest of the find lines starting from i
    let fi = 0, end = i;
    for (let hi = i; hi < htmlLines.length && fi < findLines.length; hi++) {
      const trimmed = htmlLines[hi].trim();
      if (trimmed === '') continue;            // skip blank lines in source
      if (trimmed === findLines[fi]) {
        fi++;
        end = hi;
      } else {
        break;
      }
    }

    if (fi === findLines.length) {
      // Matched lines i..end — replace them
      const before = htmlLines.slice(0, i);
      const after  = htmlLines.slice(end + 1);
      return [...before, replace, ...after].join('\n');
    }
  }
  return null;
}

function normalizedMatch(html, find, replace) {
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const nFind = norm(find);
  if (nFind.length < 8) return null;           // too short = too risky

  const nHtml = norm(html);
  const nIdx  = nHtml.indexOf(nFind);
  if (nIdx === -1) return null;

  // Map the normalized position back to original positions
  let origStart = -1, origEnd = -1;
  let ni = 0;
  for (let oi = 0; oi < html.length; oi++) {
    // Skip extra whitespace in original to stay in sync with normalized
    if (/\s/.test(html[oi]) && (oi === 0 || /\s/.test(html[oi - 1]))) {
      if (!(ni < nHtml.length && nHtml[ni] === ' ')) continue;
    }
    if (ni === nIdx && origStart === -1) origStart = oi;
    if (ni === nIdx + nFind.length) { origEnd = oi; break; }
    ni++;
  }

  if (origStart === -1 || origEnd === -1) return null;
  return html.slice(0, origStart) + replace + html.slice(origEnd);
}

// ─── Helpers ────────────────────────────────────────────────────────
function extractJsonObject(text) {
  // Find matching braces for the outermost { }
  let depth = 0, start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') { if (depth === 0) start = i; depth++; }
    if (text[i] === '}') { depth--; if (depth === 0 && start !== -1) return text.slice(start, i + 1); }
  }
  return text;
}

function looksLikeHtml(html) {
  const h = html.toLowerCase();
  return (h.includes('<!doctype') || h.includes('<html')) && h.includes('<head') && h.includes('<body');
}

function extractHtml(text) {
  const fenced = text.match(/```html?\s*\n?([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();

  const docMatch = text.match(/(<!DOCTYPE[\s\S]*<\/html>)/i);
  if (docMatch) return docMatch[1].trim();

  const htmlMatch = text.match(/(<html[\s\S]*<\/html>)/i);
  if (htmlMatch) return htmlMatch[1].trim();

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
