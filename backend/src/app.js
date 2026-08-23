require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const rateLimit = require('express-rate-limit');
const errorHandler = require('./middleware/errorHandler');

// Fail fast rather than silently signing/verifying JWTs with `undefined` (which
// jsonwebtoken would otherwise accept, effectively disabling authentication).
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  throw new Error('JWT_SECRET must be set to a random string of at least 16 characters (see .env.example).');
}

const authRoutes = require('./routes/authRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const cityRoutes = require('./routes/cityRoutes');
const policyRoutes = require('./routes/policyRoutes');
const cycleRoutes = require('./routes/cycleRoutes');
const claimRoutes = require('./routes/claimRoutes');
const documentRoutes = require('./routes/documentRoutes');
const workflowRoutes = require('./routes/workflowRoutes');
const exceptionRoutes = require('./routes/exceptionRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const reportRoutes = require('./routes/reportRoutes');
const disbursementRoutes = require('./routes/disbursementRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const userRoutes = require('./routes/userRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const importRoutes = require('./routes/importRoutes');
const journeyPlanRoutes = require('./routes/journeyPlanRoutes');
const configRoutes = require('./routes/configRoutes');

const app = express();

// contentSecurityPolicy is disabled: every frontend page is a plain inline-<script> HTML
// file with no build step, so a default CSP would block the app outright. Everything else
// helmet sets (X-Content-Type-Options, X-Frame-Options, HSTS, etc.) stays on.
app.use(helmet({ contentSecurityPolicy: false }));

// Same-origin by default (the frontend is served by this same Express instance, so no
// CORS header is actually needed for it). Set ALLOWED_ORIGINS to a comma-separated list
// only if a separately-hosted frontend or mobile client needs cross-origin access.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : { origin: false }));

app.use(express.json({ limit: '2mb' }));

const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
app.use('/api', apiLimiter);

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/cities', cityRoutes);
app.use('/api/policies', policyRoutes);
app.use('/api/cycles', cycleRoutes);
app.use('/api/claims', claimRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/workflow', workflowRoutes);
app.use('/api/exceptions', exceptionRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/disbursement', disbursementRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/users', userRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/import', importRoutes);
app.use('/api/journey-plans', journeyPlanRoutes);
app.use('/api/config', configRoutes);

// Serve the frontend (plain HTML/CSS/JS pages) directly from Express in dev.
app.use(express.static(path.join(__dirname, '../../frontend')));

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);

module.exports = app;
