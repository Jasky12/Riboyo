import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './http/app.ts';

if (process.env.NODE_ENV === 'production') throw new Error('Local demo only');
process.env.NODE_ENV = 'development';
process.env.RIBOYO_DEMO_DATA = '1';
const api = createApp();
const frontend = express();
const root = fileURLToPath(new URL('../../app/dist/app/browser/', import.meta.url));
frontend.use((req,res,next) => {
  if (req.path.startsWith('/api/')) return api(req,res,next);
  res.setHeader('Cache-Control', 'no-store');
  next();
});
frontend.use(express.static(root));
frontend.get('/{*path}', (_req,res) => res.sendFile('index.html',{root}));
api.listen(3001,'127.0.0.1');
frontend.listen(8200,'127.0.0.1');
