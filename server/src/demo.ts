import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './http/app.ts';

if (process.env.NODE_ENV === 'production') throw new Error('Local demo only');
process.env.NODE_ENV = 'development';
process.env.RIBOYO_DEMO_DATA = '1';
const api = createApp();
const frontend = express();
const root = fileURLToPath(new URL(process.argv[2]?'../../app/dist/m10/browser/':'../../app/dist/app/browser/', import.meta.url));
frontend.use((req,res,next) => {
  if (req.path.startsWith('/api/')) return api(req,res,next);
  res.setHeader('Cache-Control', 'no-store');
  next();
});
frontend.use(express.static(root));
frontend.get('/{*path}', (_req,res) => res.sendFile('index.html',{root}));
const lan=process.argv[2];
if(lan&&!/^192\.168\.\d+\.\d+$/.test(lan))throw Error('Private LAN only');
if(lan)frontend.listen(8300,lan);
api.listen(lan?3002:3001,'127.0.0.1');
frontend.listen(lan?8300:8200,'127.0.0.1');
