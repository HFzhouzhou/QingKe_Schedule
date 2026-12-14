import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3456);
const host = process.env.HOST || '0.0.0.0';
const serverRoot = __dirname.endsWith(`${path.sep}dist${path.sep}src`)
  ? path.resolve(__dirname, '../..')
  : path.resolve(__dirname, '..');
const dbPath = process.env.DB_PATH || path.resolve(serverRoot, 'data/qingke.db');
const defaultStaticDir = path.resolve(serverRoot, '../client/dist/build/h5');
const staticDir = process.env.STATIC_DIR || (fs.existsSync(defaultStaticDir) ? defaultStaticDir : undefined);

const { app } = buildServer(dbPath, staticDir);

app
  .listen({ port, host })
  .then(() => {
    console.log(`[QingKe Server] 云端三端互通服务已启动: http://127.0.0.1:${port}`);
    console.log(`[QingKe Server] SQLite 数据文件: ${dbPath}`);
    if (staticDir) {
      console.log(`[QingKe Server] 已同源托管 H5 前端静态目录: ${staticDir}`);
    }
  })
  .catch((err) => {
    console.error('[QingKe Server] 启动失败:', err);
    process.exit(1);
  });
