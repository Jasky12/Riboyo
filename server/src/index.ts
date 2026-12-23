import { createApp } from './http/app.ts';

const port = Number(process.env['PORT'] ?? 3000);
const host = process.env['HOST'] ?? '0.0.0.0';
if (process.env['NODE_ENV'] !== 'production') {
  process.env['RIBOYO_DEMO_DATA'] ??= '1';
}

const app = createApp();
app.listen(port, host, () => {
  console.log(`Riboyo server listening on http://${host}:${port}`);
});
