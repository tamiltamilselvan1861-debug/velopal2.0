import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { validateReceiverVpaDetailed } from './src/utils/logic';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'manual_upi',
      timestamp: Date.now(),
    });
  });

  app.post('/api/payments/validate-vpa', async (req, res) => {
    try {
      const vpa = String(req.body?.vpa || '').trim().toLowerCase();
      const merchantCode = String(req.body?.merchantCode || '').trim();
      const paymentProvider =
        req.body?.paymentProvider === 'merchant_upi_gateway'
          ? 'merchant_upi_gateway'
          : 'manual_upi';

      const local = validateReceiverVpaDetailed(vpa, { merchantCode, paymentProvider });
      if (!local.ok) {
        res.status(400).json({
          ok: false,
          vpa: local.normalized || vpa,
          status: 'unsupported',
          message: local.error || 'Receiver UPI VPA is invalid or unsupported.',
        });
        return;
      }

      res.json({
        ok: true,
        vpa: local.normalized,
        status: local.likelyConsumerP2p ? 'format_valid_unverified' : 'verified_merchant',
        message:
          local.advisory ||
          'UPI ID validated. Customers can pay manually and upload UTR + proof for Admin verification.',
      });
    } catch {
      res.status(500).json({
        ok: false,
        vpa: '',
        status: 'unsupported',
        message: 'Could not validate receiver VPA right now.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const htmlPath = path.join(distDir, 'index.html');
      if (fs.existsSync(htmlPath)) {
        res.sendFile(htmlPath);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VeloPal server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
