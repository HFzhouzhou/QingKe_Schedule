import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3456);
const host = process.env.HOST || '0.0.0.0';
const dbPath = process.env.DB_PATH || path.resolve(__dirname, '../data/qingke.db');

const { app } = buildServer(dbPath);

app
  .listen({ port, host })
  .then(() => {
    console.log(`[QingKe Server] 云端三端互通服务已启动: http://127.0.0.1:${port}`);
    console.log(`[QingKe Server] SQLite 数据文件: ${dbPath}`);
  })
  .catch((err) => {
    console.error('[QingKe Server] 启动失败:', err);
    process.exit(1);
  });
