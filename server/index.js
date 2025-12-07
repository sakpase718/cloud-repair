require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const PDFDocument = require('pdfkit');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

// Ensure uploads dir exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Serve PDFs
app.use('/uploads', express.static(uploadsDir));

// Multer upload
const upload = multer({ dest: uploadsDir });

// DB pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

// JWT secret
const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_fallback';

// ---------- Helpers ----------

async function createUser(email, password) {
  const client = await pool.connect();
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await client.query(
      'INSERT INTO users (email, password_hash, created_at) VALUES ($1, $2, NOW()) RETURNING id, email',
      [email, hash]
    );
    return result.rows[0];
  } finally {
    client.release();
  }
}

async function findUserByEmail(email) {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT id, email, password_hash FROM users WHERE email = $1',
      [email]
    );
    return result.rows[0];
  } finally {
    client.release();
  }
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Missing Authorization header' });
  const token = header.replace('Bearer ', '');
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// Fake OCR stub: create fake tradelines
function fakeOcr(filePath) {
  const base = path.basename(filePath);
  return [
    `EXTRACTED FROM FILE: ${base}`,
    `Account: Bank of Example - XXXX1234 - Balance: $500`,
    `Account: Sample Card - XXXX9876 - Balance: $1200`
  ].join('\n');
}

function parseTradelines(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    if (/Account:/i.test(line)) {
      const parts = line.split('-').map(p => p.trim());
      out.push({
        bureau: 'Unknown',
        creditor: parts[0].replace(/Account:/i, '').trim() || 'Unknown Creditor',
        account_masked: parts[1] || 'XXXX',
        balance: parts[2] || null
      });
    }
  }
  return out;
}

// ---------- Routes ----------

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// Register
app.post('/api/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

    const existing = await findUserByEmail(email);
    if (existing) return res.status(400).json({ error: 'Email already registered' });

    const user = await createUser(email, password);
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token });
  } catch (err) {
    console.error('register error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Login
app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

    const user = await findUserByEmail(email);
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(400).json({ error: 'Invalid credentials' });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token });
  } catch (err) {
    console.error('login error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Upload report
app.post('/api/upload-report', authMiddleware, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const filePath = req.file.path;
    const extractedText = fakeOcr(filePath);
    const tradelineObjs = parseTradelines(extractedText);

    const client = await pool.connect();
    let reportId;
    try {
      const reportResult = await client.query(
        'INSERT INTO reports (user_id, file_name, file_path, extracted_text, created_at) VALUES ($1, $2, $3, $4, NOW()) RETURNING id',
        [req.user.id, req.file.originalname, req.file.filename, extractedText]
      );
      reportId = reportResult.rows[0].id;

      for (const t of tradelineObjs) {
        await client.query(
          'INSERT INTO tradelines (report_id, bureau, creditor, account_masked, raw, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
          [reportId, t.bureau, t.creditor, t.account_masked, JSON.stringify(t)]
        );
      }
    } finally {
      client.release();
    }

    res.json({ reportId, tradelineCount: tradelineObjs.length });
  } catch (err) {
    console.error('upload-report error', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// List reports
app.get('/api/reports', authMiddleware, async (req, res) => {
  const client = await pool.connect();
  try {
    const result = await client.query(
      'SELECT id, file_name, created_at FROM reports WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('list reports error', err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// List tradelines
app.get('/api/reports/:id/tradelines', authMiddleware, async (req, res) => {
  const reportId = req.params.id;
  const client = await pool.connect();
  try {
    const r = await client.query(
      'SELECT id FROM reports WHERE id = $1 AND user_id = $2',
      [reportId, req.user.id]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'Report not found' });

    const t = await client.query(
      'SELECT id, bureau, creditor, account_masked, created_at FROM tradelines WHERE report_id = $1 ORDER BY created_at DESC',
      [reportId]
    );
    res.json(t.rows);
  } catch (err) {
    console.error('list tradelines error', err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// Generate dispute PDF
app.post('/api/tradelines/:id/dispute', authMiddleware, async (req, res) => {
  const tradelineId = req.params.id;
  const reason = req.body.reason || 'Information is inaccurate or cannot be verified.';

  const client = await pool.connect();
  try {
    const q = await client.query(
      `SELECT t.id, t.raw
       FROM tradelines t
       JOIN reports r ON r.id = t.report_id
       WHERE t.id = $1 AND r.user_id = $2`,
      [tradelineId, req.user.id]
    );
    if (q.rowCount === 0) return res.status(404).json({ error: 'Tradeline not found' });

    const tl = q.rows[0];
    const raw = tl.raw || {};
    const accountMasked = raw.account_masked || 'N/A';

    const filename = `dispute-${tradelineId}-${Date.now()}.pdf`;
    const filepath = path.join(uploadsDir, filename);

    const doc = new PDFDocument();
    doc.pipe(fs.createWriteStream(filepath));

    doc.fontSize(16).text('Credit Report Dispute Letter', { align: 'center' });
    doc.moveDown();
    doc.fontSize(12).text('To: Credit Reporting Agency');
    doc.moveDown();
    doc.text(`Re: Dispute of Account: ${accountMasked}`);
    doc.moveDown();
    doc.text('To Whom It May Concern,');
    doc.moveDown();
    doc.text(
      'I am writing to dispute the accuracy and completeness of the account listed above on my credit report. ' +
      'I believe this information is inaccurate or cannot be properly verified. ' +
      'Please conduct a reinvestigation under the Fair Credit Reporting Act (FCRA) and remove or correct this item.'
    );
    doc.moveDown();
    doc.text('Dispute reason: ' + reason);
    doc.moveDown();
    doc.text('Sincerely,');
    doc.moveDown();
    doc.text('[Your Name]');
    doc.end();

    res.json({ pdfUrl: `/uploads/${filename}` });
  } catch (err) {
    console.error('dispute error', err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// ---------- DB init ----------

async function initDb() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        extracted_text TEXT,
        created_at TIMESTAMP NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tradelines (
        id SERIAL PRIMARY KEY,
        report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        bureau TEXT,
        creditor TEXT,
        account_masked TEXT,
        raw JSONB,
        created_at TIMESTAMP NOT NULL
      );
    `);
    console.log('DB initialized');
  } finally {
    client.release();
  }
}

initDb().catch(err => {
  console.error('DB init failed', err);
  process.exit(1);
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log('Server listening on port', PORT);
});
