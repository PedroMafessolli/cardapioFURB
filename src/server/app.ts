import express, { ErrorRequestHandler, RequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import type { Pool } from 'pg';
import { z, ZodError } from 'zod';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { configurationSchema, generationSchema, productSchema, productPatchSchema, defaultConfiguration, cookieConfiguration, fonts, fontLabels } from '../shared/contracts';
import { AppError } from './errors';
import { repository } from './repository';
import { organize } from './organize';
import { getTemplate, model, preparePdf } from './pdf';

export interface AppOptions { middleware?: RequestHandler; rateLimits?: boolean; demo?: boolean }
export function createApp(database: Pool, options: AppOptions = {}) {
  const app = express();
  const repo = repository(database);
  const proxyHops = Number(process.env.TRUST_PROXY || 0);
  if (Number.isInteger(proxyHops) && proxyHops > 0 && proxyHops <= 5) app.set('trust proxy', proxyHops);
  app.disable('x-powered-by');
  app.use(helmet({
    strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", ...(process.env.NODE_ENV !== 'production' ? ['ws:', 'wss:'] : [])],
      workerSrc: ["'self'", 'blob:'], objectSrc: ["'none'"],
      upgradeInsecureRequests: null,
    } },
  }));
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  const limitOptions = { standardHeaders: 'draft-8' as const, legacyHeaders: false,
    message: { error: { code: 'RATE_LIMIT', message: 'Muitas tentativas. Aguarde um minuto e tente novamente.' } } };
  if (options.rateLimits !== false) app.use(['/api', '/produtos'], rateLimit({ ...limitOptions, windowMs: 60000, limit: 180, skip: req => req.method === 'GET' || req.method === 'HEAD' }));
  app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res) => {
    if (app.locals.draining) return res.status(503).json({ status: 'stopping' });
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([database.query('SELECT 1'), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('timeout')), 2000); })]);
      return res.json({ status: 'ok', database: 'ok' });
    } catch { return res.status(503).json({ status: 'unavailable', database: 'unavailable' }); }
    finally { clearTimeout(timeout); }
  });
  app.get('/api/modelos', (_req, res) => res.json({ models: [model], fonts: fonts.map(id => ({ id, label: fontLabels[id] })), presets: [defaultConfiguration, cookieConfiguration], demo: options.demo === true }));
  app.get('/api/modelos/:id/base', async (req, res) => {
    if (req.params.id !== model.id) throw new AppError(404, 'NOT_FOUND', 'Modelo não encontrado.');
    res.type('pdf').send(await getTemplate());
  });
  app.get('/api/produtos', async (req, res) => {
    const search = z.string().max(80).parse(req.query.q ?? '');
    res.json(await repo.products(search, req.query.inativos !== 'false'));
  });
  app.post('/api/produtos', async (req, res) => res.status(201).json(await repo.createProduct(productSchema.parse(req.body))));
  app.patch('/api/produtos/:id', async (req, res) => res.json(await repo.updateProduct(z.coerce.number().int().positive().parse(req.params.id), productPatchSchema.parse(req.body))));
  app.get('/api/configuracoes', async (_req, res) => res.json(await repo.configurations()));
  app.get('/api/configuracoes/:id', async (req, res) => res.json(await repo.configuration(z.coerce.number().int().positive().parse(req.params.id))));
  app.post('/api/configuracoes', async (req, res) => res.status(201).json(await repo.saveConfiguration(configurationSchema.parse(req.body))));
  app.put('/api/configuracoes/:id', async (req, res) => res.json(await repo.saveConfiguration(configurationSchema.parse(req.body), z.coerce.number().int().positive().parse(req.params.id))));
  const generationLimit = rateLimit({ ...limitOptions, windowMs: 60000, limit: 15 });
  let activeGenerations = 0;
  app.post(['/api/geracoes', '/api/geracoes/validar'], ...(options.rateLimits === false ? [] : [generationLimit]), async (req, res) => {
    if (activeGenerations >= 2) throw new AppError(429, 'GENERATION_BUSY', 'Há outras gerações em andamento. Tente novamente em instantes.');
    activeGenerations += 1;
    const started = Date.now();
    try {
      const input = generationSchema.parse(req.body);
      const groups = organize(await repo.productsByIds(input.produtoIds), input.produtoIds, input.configuracao);
      const prepared = await preparePdf(groups, input.configuracao);
      if (req.path.endsWith('/validar')) return res.json(prepared.report);
      const bytes = await prepared.bytes();
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="cardapio-doce-luna.pdf"',
        'Cache-Control': 'no-store', 'X-Layout-Height': String(prepared.report.usedHeight), 'X-Product-Count': String(prepared.report.itemCount) });
      res.send(bytes);
      console.info(JSON.stringify({ event: 'pdf_generated', durationMs: Date.now() - started, products: input.produtoIds.length }));
    } finally { activeGenerations -= 1; }
  });
  const legacy = require('../../controllers/produtoController')(database);
  app.get('/produtos', legacy.listarProdutos);
  app.post('/produtos', legacy.cadastrarProdutos);
  app.use('/assets/fonts', express.static(path.resolve(__dirname, '../../assets/fonts'), { maxAge: '1d' }));
  app.use('/assets/brand', express.static(path.resolve(__dirname, '../../assets/brand'), { maxAge: '1d' }));
  if (options.middleware) app.use(options.middleware);
  else {
    const web = path.resolve(__dirname, '../web');
    app.use(express.static(web));
    app.get('/', (_req, res) => {
      if (existsSync(path.join(web, 'index.html'))) res.sendFile(path.join(web, 'index.html'));
      else res.type('html').send('<h1>Doce Luna</h1><p>Execute npm run build para preparar a interface.</p>');
    });
  }
  app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.')));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(422).json({ error: { code: 'VALIDATION', message: 'Confira os campos informados.', details: error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`) } }); return;
    }
    if (error instanceof AppError) { res.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } }); return; }
    if (error.type === 'entity.parse.failed') { res.status(400).json({ error: { code: 'INVALID_JSON', message: 'O corpo da requisição contém JSON inválido.' } }); return; }
    if (error.type === 'entity.too.large') { res.status(413).json({ error: { code: 'BODY_LIMIT', message: 'A requisição ultrapassa o limite permitido.' } }); return; }
    console.error(JSON.stringify({ event: 'request_failed', code: error.code || 'INTERNAL' }));
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Não foi possível concluir a operação. Tente novamente.' } });
  };
  app.use(errors);
  return app;
}
