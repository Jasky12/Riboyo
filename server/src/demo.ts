import express from 'express';
import { fileURLToPath } from 'node:url';
import { createApp } from './http/app.ts';

if (process.env.NODE_ENV === 'production') throw new Error('Local demo only');
process.env.NODE_ENV = 'development';
process.env.RIBOYO_DEMO_DATA = '1';
const api = createApp();
const frontend = express();
const bundle = process.argv[2] ? 'm10' : process.env.RIBOYO_DEMO_LINKS ? 'b03' : 'app';
const root = fileURLToPath(new URL(`../../app/dist/${bundle}/browser/`, import.meta.url));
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
api.listen(Number(process.env.RIBOYO_API_PORT ?? (lan?3002:3001)),'127.0.0.1');
frontend.listen(Number(process.env.RIBOYO_WEB_PORT ?? (lan?8300:8200)),'127.0.0.1');
