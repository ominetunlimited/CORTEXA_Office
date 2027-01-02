/* ==========================================================================
   CORTEXA OFFICE — SERVER-SIDE AI & PLATFORM API GATEWAY
   --------------------------------------------------------------------------
   Shared ESM handler mounted in both Vite dev middleware (port 3000) and the
   production Node server (server.cjs). Keeps all secrets strictly on the
   server in process.env and never returns secret values or masks upstream errors.
   ========================================================================== */

import { GoogleGenAI } from '@google/genai';

const DEFAULT_MODEL = 'gemini-helium';
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB hard cap
const STARTED_AT = Date.now();

let cachedAiClient = null;
let cachedAiKey = '';

function getAiClient() {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return null;
  if (!cachedAiClient || cachedAiKey !== key) {
    cachedAiKey = key;
    cachedAiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload exceeds 1 MB limit.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function clampText(val, max = 12000) {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

function mapGeminiError(err) {
  const msg = err?.message || String(err || 'AI service error');
  const status = Number(err?.status || err?.statusCode || 0);
  if (status === 403 || /PERMISSION_DENIED/i.test(msg)) {
    return { status: 403, error: 'AI API key permission denied. Check your key in Settings > Secrets.' };
  }
  if (status === 400 && /API_KEY_INVALID/i.test(msg)) {
    return { status: 400, error: 'AI API key is invalid. Check your key in Settings > Secrets.' };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return { status: 429, error: 'AI quota reached for this tier. Retry shortly or upgrade your API key quota in Settings > Secrets.' };
  }
  if (status === 404 || /NOT_FOUND/i.test(msg)) {
    return { status: 404, error: `Configured AI model (${DEFAULT_MODEL}) was not found by the upstream API.` };
  }
  return { status: status >= 400 && status < 600 ? status : 502, error: msg };
}

async function runGeminiInteraction({ input, systemInstruction, responseFormat, thinkingLevel = 'low' }) {
  const ai = getAiClient();
  if (!ai) {
    const err = new Error('Server AI engine is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to enable live Gemini assistance.');
    err.status = 503;
    throw err;
  }
  const params = {
    model: DEFAULT_MODEL,
    input,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: thinkingLevel },
    store: false,
  };
  if (responseFormat) {
    params.response_format = responseFormat;
  }
  const interaction = await ai.interactions.create(params);
  return interaction.output_text || '';
}

function envSet(name) {
  return Boolean((process.env[name] || '').trim());
}

export function buildOpenApiSpec() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'CORTEXA Office Platform API',
      version: '1.0.0',
      description: 'Official server-side API gateway for CORTEXA Office by Ominet Digital. Provides live AI engine routes, platform connectivity health, and OpenAPI schema discovery.',
    },
    servers: [{ url: '/api', description: 'Same-origin API gateway' }],
    paths: {
      '/health': {
        get: { summary: 'Gateway health check', responses: { '200': { description: 'OK' } } },
      },
      '/ai/status': {
        get: { summary: 'Check AI engine configuration status', responses: { '200': { description: 'Engine status' } } },
      },
      '/ai/assist': {
        post: {
          summary: 'Ask the permission-scoped CORTEXA AI assistant',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { question: { type: 'string' }, orgName: { type: 'string' }, userRole: { type: 'string' }, context: { type: 'string' } }, required: ['question'] } } } },
          responses: { '200': { description: 'Assistant response' }, '503': { description: 'AI key not configured' } },
        },
      },
      '/ai/draft': {
        post: {
          summary: 'Draft official memos, circulars, briefs, letters, or minutes',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { kind: { type: 'string' }, orgName: { type: 'string' }, subject: { type: 'string' }, keyPoints: { type: 'string' } }, required: ['subject'] } } } },
          responses: { '200': { description: 'Drafted document text' } },
        },
      },
      '/ai/summarize': {
        post: {
          summary: 'Summarize a document, correspondence thread, or matter file',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' } }, required: ['text'] } } } },
          responses: { '200': { description: 'Structured summary' } },
        },
      },
      '/platform/status': {
        get: { summary: 'Mother company connectivity & engine readiness (booleans only)', responses: { '200': { description: 'Engine status matrix' } } },
      },
      '/platform/openapi.json': {
        get: { summary: 'OpenAPI 3.1.0 specification', responses: { '200': { description: 'OpenAPI JSON document' } } },
      },
      '/v1/catalog': {
        get: { summary: 'Platform modules and webhook event catalog', responses: { '200': { description: 'Catalog JSON' } } },
      },
    },
  };
}

const WEBHOOK_EVENTS = [
  { name: 'tenant.provisioned', category: 'Tenants', description: 'New client organisation workspace created.' },
  { name: 'tenant.status_changed', category: 'Tenants', description: 'Organisation activated, suspended, or archived.' },
  { name: 'correspondence.registered', category: 'Registry', description: 'Incoming or outgoing correspondence logged.' },
  { name: 'document.issued', category: 'Documents', description: 'Certificate, invoice, receipt, or official letter issued.' },
  { name: 'document.signed', category: 'Documents', description: 'Electronic signature or official e-seal applied.' },
  { name: 'approval.decided', category: 'Governance', description: 'Approval step approved, rejected, or returned.' },
  { name: 'archive.legal_hold_changed', category: 'Archive', description: 'Legal hold placed or released on an archived record.' },
  { name: 'invoice.paid', category: 'Billing', description: 'Platform subscription invoice settled.' },
  { name: 'ai.query_completed', category: 'AI Engine', description: 'Server-side AI query completed cleanly.' },
];

export async function handleApiRequest(req, res) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const method = (req.method || 'GET').toUpperCase();

  if (!pathname.startsWith('/api')) return false;

  try {
    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        service: 'cortexa-office-gateway',
        version: '1.0.0',
        uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000),
        timestamp: new Date().toISOString(),
      });
      return true;
    }

    if (pathname === '/api/ai/status' && method === 'GET') {
      sendJson(res, 200, {
        configured: envSet('GEMINI_API_KEY'),
        model: DEFAULT_MODEL,
        provider: 'Gemini Interactions API',
      });
      return true;
    }

    if (pathname === '/api/platform/status' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        timestamp: new Date().toISOString(),
        uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000),
        engines: {
          geminiAi: { configured: envSet('GEMINI_API_KEY'), model: DEFAULT_MODEL, envVar: 'GEMINI_API_KEY' },
          supabase: { configured: envSet('VITE_SUPABASE_URL') && envSet('VITE_SUPABASE_PUBLISHABLE_KEY'), envVar: 'VITE_SUPABASE_URL' },
          emailDelivery: { configured: envSet('MAILGUN_API_KEY') || envSet('SMTP_HOST') || envSet('RESEND_API_KEY'), envVar: 'MAILGUN_API_KEY / SMTP_HOST / RESEND_API_KEY' },
          objectStorage: { configured: envSet('R2_ACCESS_KEY_ID') || envSet('S3_BUCKET'), envVar: 'R2_ACCESS_KEY_ID / S3_BUCKET' },
          pushNotifications: { configured: envSet('VITE_VAPID_PUBLIC_KEY') || envSet('FCM_SERVICE_ACCOUNT'), envVar: 'VITE_VAPID_PUBLIC_KEY / FCM_SERVICE_ACCOUNT' },
          payments: { configured: envSet('PAYSTACK_SECRET_KEY') || envSet('FLUTTERWAVE_SECRET_KEY') || envSet('STRIPE_SECRET_KEY'), envVar: 'PAYSTACK_SECRET_KEY / STRIPE_SECRET_KEY' },
          smsWhatsapp: { configured: envSet('TERMII_API_KEY') || envSet('TWILIO_AUTH_TOKEN'), envVar: 'TERMII_API_KEY / TWILIO_AUTH_TOKEN' },
          webhookSigning: { configured: envSet('CORTEXA_WEBHOOK_SECRET'), envVar: 'CORTEXA_WEBHOOK_SECRET' },
        },
      });
      return true;
    }

    if (pathname === '/api/platform/openapi.json' && method === 'GET') {
      sendJson(res, 200, buildOpenApiSpec());
      return true;
    }

    if (pathname === '/api/v1/catalog' && method === 'GET') {
      sendJson(res, 200, {
        apiVersion: 'v1',
        endpoints: Object.keys(buildOpenApiSpec().paths).map((p) => `/api${p}`),
        webhookEvents: WEBHOOK_EVENTS,
      });
      return true;
    }

    if (pathname === '/api/ai/assist' && method === 'POST') {
      const body = await readJsonBody(req);
      const question = clampText(body.question, 4000);
      if (!question) {
        sendJson(res, 400, { error: 'Please enter a question for the assistant.' });
        return true;
      }
      const orgName = clampText(body.orgName, 120) || 'the organisation';
      const userName = clampText(body.userName, 120) || 'Staff Officer';
      const userRole = clampText(body.userRole, 80) || 'Staff';
      const context = clampText(body.context, 24000);

      const systemInstruction = [
        `You are the official CORTEXA Office AI Assistant serving ${orgName}.`,
        `Current user: ${userName} (${userRole}).`,
        'Answer accurately, concisely, and practically in plain institutional English.',
        'Use ONLY facts from the provided permission-scoped register context when referencing specific records, reference numbers, dates, tasks, meetings, or documents.',
        'If a record is not present in the context, state clearly that it was not found in the visible register and suggest where in the app to check (e.g. Correspondence, Documents, Matters, Tasks, Archive, Reports, Admin).',
        'Never invent reference numbers, amounts, people, or dates. Never claim to have signed, deleted, or dispatched a record — all official actions require human approval.',
        'Keep formatting crisp with short paragraphs or concise bullets (no bloat).',
      ].join(' ');

      const prompt = context
        ? `PERMISSION-SCOPED REGISTER SNAPSHOT:\n${context}\n\nUSER QUESTION:\n${question}`
        : `USER QUESTION:\n${question}`;

      const answer = await runGeminiInteraction({
        input: prompt,
        systemInstruction,
        thinkingLevel: 'low',
      });
      sendJson(res, 200, { answer: answer.trim(), model: DEFAULT_MODEL });
      return true;
    }

    if (pathname === '/api/ai/draft' && method === 'POST') {
      const body = await readJsonBody(req);
      const kind = clampText(body.kind, 40) || 'memo';
      const orgName = clampText(body.orgName, 120) || 'Organisation';
      const authorName = clampText(body.authorName, 120) || 'Authorised Officer';
      const authorTitle = clampText(body.authorTitle, 120) || 'Officer';
      const recipient = clampText(body.recipient, 180) || 'All Concerned Desks';
      const subject = clampText(body.subject, 240);
      const keyPoints = clampText(body.keyPoints, 6000);
      const tone = clampText(body.tone, 60) || 'Formal institutional';
      const refPrefix = clampText(body.refPrefix, 12).toUpperCase() || 'CTX';

      if (!subject) {
        sendJson(res, 400, { error: 'Enter a subject before drafting.' });
        return true;
      }

      const systemInstruction = [
        `You are a senior executive secretariat writer for ${orgName}.`,
        `Write a crisp, ready-to-review official ${kind} in a ${tone} tone.`,
        `Include proper institutional header fields (organisation name, document type, placeholder Ref using prefix ${refPrefix}, today's date placeholder, TO, FROM, SUBJECT), clearly numbered body sections, explicit action requested, and signatory block for ${authorName}, ${authorTitle}.`,
        'End with one brief line: "[DRAFT — review and apply authorised signature/e-seal before dispatch]".',
        'Do not fabricate legal citations, bank details, or unverified figures.',
      ].join(' ');

      const input = `Document kind: ${kind}\nTo: ${recipient}\nSubject: ${subject}\nKey points / instructions:\n${keyPoints || 'Prepare a clean, thorough initial draft with clear placeholders where specific dates or amounts are needed.'}`;
      const draft = await runGeminiInteraction({ input, systemInstruction, thinkingLevel: 'low' });
      sendJson(res, 200, { draft: draft.trim(), model: DEFAULT_MODEL });
      return true;
    }

    if (pathname === '/api/ai/summarize' && method === 'POST') {
      const body = await readJsonBody(req);
      const title = clampText(body.title, 200) || 'Record';
      const text = clampText(body.text, 24000);
      if (!text) {
        sendJson(res, 400, { error: 'Provide text to summarize.' });
        return true;
      }
      const systemInstruction = 'You summarize official office records clearly for busy executives. Respond with three crisp sections: Summary (2-3 sentences), Key Actions / Decisions (bulleted), and Risks or Deadlines (bulleted, or "None stated").';
      const summary = await runGeminiInteraction({
        input: `Title: ${title}\n\nContent:\n${text}`,
        systemInstruction,
        thinkingLevel: 'low',
      });
      sendJson(res, 200, { summary: summary.trim(), model: DEFAULT_MODEL });
      return true;
    }

    sendJson(res, 404, { error: `API route not found: ${method} ${pathname}` });
    return true;
  } catch (err) {
    const mapped = mapGeminiError(err);
    sendJson(res, mapped.status, { error: mapped.error });
    return true;
  }
}
