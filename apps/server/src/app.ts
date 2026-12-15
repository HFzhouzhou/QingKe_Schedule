import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import {
  buildSyncedExamsFromSchedule,
  buildWebViewExtractorScript,
  computeCourseDiff,
  createStarterDemoSchedule,
  defaultParserRegistry,
  exportScheduleToICS,
  generateCsvTemplate,
  generateUpcomingReminders,
  getDefaultUserPreferences,
  getSchoolById,
  groupParsedIntoCourses,
  listProvinces,
  mergeScheduleSafely,
  mergeSyncedExams,
  parseAcademicExamsAuto,
  searchSchools,
  SYSTEM_TYPE_LABELS,
  TIME_TABLE_TEMPLATES,
  type AcademicSystemType,
  type ExamItem,
  type Schedule,
  type UserPreferences,
} from '@qingke/core';
import { QingKeDatabase, type DbUser } from './db.js';
import {
  generateShareCode,
  hashPassword,
  resolveWechatOpenId,
  signAuthToken,
  verifyAuthToken,
  verifyPassword,
} from './auth.js';
import {
  buildSimulatedAcademicUpdatePayload,
  fetchScheduleWithAuthorizedCookie,
} from './academic-sync.js';
import { parseProxyReferer, registerPortalBrowserRoutes } from './portal-browser.js';
import { buildSampleSchedulePdfBuffer, parsePdfBuffer } from './pdf-parser.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: DbUser;
  }
}

export function buildServer(
  dbPath: string = ':memory:',
  staticDir?: string
): { app: FastifyInstance; db: QingKeDatabase } {
  const db = new QingKeDatabase(dbPath);
  const app = Fastify({ logger: false, bodyLimit: 20 * 1024 * 1024 });

  app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.addHook('onClose', async () => {
    db.close();
  });

  const requireAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    const authHeader = req.headers.authorization || '';
    const queryToken = (req.query as Record<string, string | undefined>)?.token;
    const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken || '';
    const payload = verifyAuthToken(rawToken);
    if (!payload) {
      return reply.code(401).send({ error: '登录已失效，请重新登录' });
    }
    const user = db.findUserById(payload.uid);
    if (!user) {
      return reply.code(401).send({ error: '账号不存在' });
    }
    req.authUser = user;
  };

  const sanitizeUser = (u: DbUser) => ({
    id: u.id,
    username: u.username,
    nickname: u.nickname,
    wechatBound: Boolean(u.wechatOpenid),
    preferences: u.preferences,
    createdAt: u.createdAt,
  });

  // === Health ===
  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'qingke-schedule-cloud',
    version: '1.0.0',
    supportedSystems: defaultParserRegistry.listAdapters(),
    timestamp: new Date().toISOString(),
  }));

  registerPortalBrowserRoutes(app);

  // === Unified Multi-Platform Auth (WeChat Mini Program + iOS + Android + H5) ===
  app.post('/api/auth/register', async (req, reply) => {
    const body = (req.body || {}) as { username?: string; password?: string; nickname?: string };
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const nickname = String(body.nickname || username).trim();

    if (username.length < 3 || password.length < 6) {
      return reply.code(400).send({ error: '账号至少 3 位，密码至少 6 位' });
    }
    if (db.findUserByUsername(username)) {
      return reply.code(409).send({ error: '该账号已注册，请直接登录' });
    }

    const now = new Date().toISOString();
    const uid = `u_${crypto.randomBytes(6).toString('hex')}`;
    const { hash, salt } = hashPassword(password);
    const user: DbUser = {
      id: uid,
      username,
      nickname: nickname || username,
      wechatOpenid: null,
      passwordHash: hash,
      salt,
      preferences: getDefaultUserPreferences(),
      createdAt: now,
      updatedAt: now,
    };
    db.createUser(user);

    // Provision realistic starter schedule on first registration
    const starter = createStarterDemoSchedule(uid);
    db.upsertSchedule(starter);

    const token = signAuthToken(uid, username);
    return reply.send({
      token,
      user: sanitizeUser(user),
      schedules: [starter],
    });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = (req.body || {}) as { username?: string; password?: string };
    const username = String(body.username || '').trim();
    const password = String(body.password || '');

    const user = db.findUserByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash, user.salt)) {
      return reply.code(401).send({ error: '账号或密码错误' });
    }

    const token = signAuthToken(user.id, user.username);
    const schedules = db.listSchedulesByOwner(user.id);
    return reply.send({ token, user: sanitizeUser(user), schedules });
  });

  app.post('/api/auth/wechat', async (req, reply) => {
    const body = (req.body || {}) as { code?: string; nickname?: string };
    const code = String(body.code || '').trim();
    if (!code) {
      return reply.code(400).send({ error: '缺少微信登录凭证 code' });
    }

    try {
      const { openid, mode } = await resolveWechatOpenId(code);
      let user = db.findUserByWechatOpenid(openid);
      if (!user) {
        const now = new Date().toISOString();
        const uid = `u_${crypto.randomBytes(6).toString('hex')}`;
        const username = `wx_${openid.slice(-8)}`;
        const { hash, salt } = hashPassword(crypto.randomBytes(16).toString('hex'));
        user = {
          id: uid,
          username,
          nickname: body.nickname?.trim() || '轻课表同学',
          wechatOpenid: openid,
          passwordHash: hash,
          salt,
          preferences: getDefaultUserPreferences(),
          createdAt: now,
          updatedAt: now,
        };
        db.createUser(user);
        const starter = createStarterDemoSchedule(uid);
        db.upsertSchedule(starter);
      }

      const token = signAuthToken(user.id, user.username);
      const schedules = db.listSchedulesByOwner(user.id);
      return reply.send({ token, mode, user: sanitizeUser(user), schedules });
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : '微信登录异常' });
    }
  });

  app.post('/api/auth/bind-wechat', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body || {}) as { code?: string };
    if (!body.code) return reply.code(400).send({ error: '缺少微信 code' });
    const { openid } = await resolveWechatOpenId(body.code);
    const existing = db.findUserByWechatOpenid(openid);
    if (existing && existing.id !== req.authUser!.id) {
      return reply.code(409).send({ error: '该微信已绑定其他账号' });
    }
    db.bindUserWechat(req.authUser!.id, openid);
    return reply.send({ ok: true, wechatBound: true });
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => ({
    user: sanitizeUser(req.authUser!),
  }));

  app.put('/api/preferences', { preHandler: requireAuth }, async (req) => {
    const incoming = req.body as Partial<UserPreferences>;
    const merged: UserPreferences = {
      reminder: { ...req.authUser!.preferences.reminder, ...(incoming.reminder || {}) },
      theme: { ...req.authUser!.preferences.theme, ...(incoming.theme || {}) },
      updatedAt: new Date().toISOString(),
    };
    db.updateUserPreferences(req.authUser!.id, merged);
    return { preferences: merged };
  });

  // === Schedules CRUD & Multi-Platform Cloud Sync ===
  app.get('/api/schedules', { preHandler: requireAuth }, async (req) => {
    let schedules = db.listSchedulesByOwner(req.authUser!.id);
    if (schedules.length === 0) {
      const starter = createStarterDemoSchedule(req.authUser!.id);
      db.upsertSchedule(starter);
      schedules = [starter];
    }
    return { schedules, templates: TIME_TABLE_TEMPLATES };
  });

  app.post('/api/schedules', { preHandler: requireAuth }, async (req) => {
    const body = (req.body || {}) as Partial<Schedule>;
    const now = new Date().toISOString();
    const id = body.id || `sch_${crypto.randomBytes(6).toString('hex')}`;
    const schedule: Schedule = {
      id,
      ownerId: req.authUser!.id,
      name: (body.name || '新学期课表').trim(),
      semesterStartDate: body.semesterStartDate || new Date().toISOString().slice(0, 10),
      totalWeeks: body.totalWeeks || 18,
      isCurrent: body.isCurrent ?? true,
      seasonMode: body.seasonMode || 'winter',
      timeTable: body.timeTable || TIME_TABLE_TEMPLATES[0],
      schoolBinding: body.schoolBinding ?? null,
      courses: Array.isArray(body.courses) ? body.courses : [],
      shareCode: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    db.upsertSchedule(schedule);
    return { schedule };
  });

  app.put('/api/schedules/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const existing = db.getScheduleById(id);
    if (existing && existing.ownerId !== req.authUser!.id) {
      return reply.code(403).send({ error: '无权修改他人课表' });
    }
    const body = req.body as Schedule;
    const updated: Schedule = {
      ...body,
      id,
      ownerId: req.authUser!.id,
      version: (existing?.version ?? 0) + 1,
      createdAt: existing?.createdAt ?? body.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.upsertSchedule(updated);
    return { schedule: updated };
  });

  app.post('/api/schedules/:id/set-current', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const sch = db.getScheduleById(id);
    if (!sch || sch.ownerId !== req.authUser!.id) {
      return reply.code(404).send({ error: '课表不存在' });
    }
    sch.isCurrent = true;
    sch.updatedAt = new Date().toISOString();
    db.upsertSchedule(sch);
    return { schedules: db.listSchedulesByOwner(req.authUser!.id) };
  });

  app.delete('/api/schedules/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = db.deleteSchedule(id, req.authUser!.id);
    if (!ok) return reply.code(404).send({ error: '课表不存在' });
    return { ok: true };
  });

  // === ICS Calendar Subscription & Reminders ===
  app.get('/api/schedules/:id/calendar.ics', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const sch = db.getScheduleById(id);
    if (!sch || sch.ownerId !== req.authUser!.id) {
      return reply.code(404).send({ error: '课表不存在' });
    }
    const rem = req.authUser!.preferences.reminder;
    const exams = db.listExamsByOwner(req.authUser!.id, sch.id);
    const ics = exportScheduleToICS(
      sch,
      rem.defaultLeadMinutes,
      rem.skipHolidays ? rem.holidayDates : [],
      exams
    );
    return reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="qingke-${sch.id}.ics"`)
      .send(ics);
  });

  app.get('/api/schedules/:id/reminders', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { days } = req.query as { days?: string };
    const sch = db.getScheduleById(id);
    if (!sch || sch.ownerId !== req.authUser!.id) {
      return reply.code(404).send({ error: '课表不存在' });
    }
    const horizon = Math.min(30, Math.max(1, parseInt(days || '7', 10) || 7));
    const exams = db.listExamsByOwner(req.authUser!.id, sch.id);
    const reminders = generateUpcomingReminders(
      sch,
      req.authUser!.preferences.reminder,
      new Date(),
      horizon,
      exams
    );
    return { reminders, settings: req.authUser!.preferences.reminder };
  });

  // === Exam Countdown Management ===
  app.get('/api/exams', { preHandler: requireAuth }, async (req) => {
    const { scheduleId } = req.query as { scheduleId?: string };
    return { exams: db.listExamsByOwner(req.authUser!.id, scheduleId) };
  });

  app.post('/api/exams', { preHandler: requireAuth }, async (req) => {
    const body = (req.body || {}) as Partial<ExamItem>;
    const exam: ExamItem = {
      id: body.id || `ex_${crypto.randomBytes(5).toString('hex')}`,
      scheduleId: body.scheduleId || '',
      courseName: String(body.courseName || '未命名考试').trim(),
      examDate: body.examDate || new Date().toISOString().slice(0, 10),
      startTime: body.startTime || '09:00',
      endTime: body.endTime || '11:00',
      room: String(body.room || '待定考场').trim(),
      seatNumber: body.seatNumber ? String(body.seatNumber).trim() : undefined,
      note: body.note ? String(body.note).trim() : undefined,
    };
    db.upsertExam(req.authUser!.id, exam);
    return { exam };
  });

  app.delete('/api/exams/:id', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    const ok = db.deleteExam(req.authUser!.id, id);
    return { ok };
  });

  // === One-Click Final Exam Sync (from academic exam page HTML/JSON or directly from current schedule!) ===
  app.post('/api/sync/exams', async (req, reply) => {
    const body = (req.body || {}) as {
      scheduleId?: string;
      mode?: 'payload' | 'from-schedule';
      rawContent?: string;
      scheduleSnapshot?: Schedule;
      existingExams?: ExamItem[];
    };

    const authHeader = req.headers.authorization || '';
    const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenPayload = verifyAuthToken(rawToken);
    const authUser = tokenPayload ? db.findUserById(tokenPayload.uid) : null;

    const targetSchedule =
      (authUser && body.scheduleId ? db.getScheduleById(body.scheduleId) : null) ||
      body.scheduleSnapshot ||
      null;
    const scheduleId = targetSchedule?.id || body.scheduleId || 'local';
    const existingExams =
      authUser ? db.listExamsByOwner(authUser.id, scheduleId) : body.existingExams || [];

    let incoming = [];
    let sourceKind = 'from-schedule';

    if (body.mode === 'payload' && body.rawContent?.trim()) {
      const parsed = parseAcademicExamsAuto(body.rawContent);
      if (!parsed.success || parsed.exams.length === 0) {
        return reply.code(422).send({
          error: parsed.warnings[0] || '未在页面中识别到期末考试安排',
        });
      }
      incoming = parsed.exams;
      sourceKind = parsed.sourceKind;
    } else if (targetSchedule) {
      incoming = buildSyncedExamsFromSchedule(targetSchedule);
      if (incoming.length === 0) {
        return reply.code(400).send({ error: '当前课表暂无课程可同步期末考试' });
      }
    } else {
      return reply.code(400).send({ error: '请提供课表数据或教务考试页面源码' });
    }

    const { merged, addedCount, updatedCount } = mergeSyncedExams(
      existingExams,
      incoming,
      scheduleId
    );

    if (authUser) {
      for (const ex of merged) {
        db.upsertExam(authUser.id, ex);
      }
    }

    return reply.send({
      success: true,
      sourceKind,
      addedCount,
      updatedCount,
      totalCount: merged.length,
      exams: merged,
      message: `已同步 ${merged.length} 场期末考试（新增 ${addedCount} 场 · 更新 ${updatedCount} 场）`,
    });
  });

  // === Nationwide Schools Directory & Hot-Updatable Parser Scripts ===
  app.get('/api/schools', async (req) => {
    const { q = '', province = '全部' } = req.query as { q?: string; province?: string };
    return {
      schools: searchSchools(q, province),
      provinces: listProvinces(),
      systemLabels: SYSTEM_TYPE_LABELS,
      adapters: defaultParserRegistry.listAdapters(),
      csvTemplate: generateCsvTemplate(),
    };
  });

  app.get('/api/schools/adapter-script/:systemType', async (req) => {
    const { systemType } = req.params as { systemType: AcademicSystemType };
    return {
      systemType,
      version: '2026.12.1',
      script: buildWebViewExtractorScript(systemType),
    };
  });

  app.post('/api/schools/contribute', { preHandler: requireAuth }, async (req) => {
    const body = (req.body || {}) as {
      schoolName?: string;
      portalUrl?: string;
      systemType?: string;
      sampleSnippet?: string;
      note?: string;
    };
    const id = `sub_${crypto.randomBytes(5).toString('hex')}`;
    db.addSchoolSubmission({
      id,
      userId: req.authUser!.id,
      schoolName: String(body.schoolName || '未命名学校'),
      portalUrl: String(body.portalUrl || ''),
      systemType: String(body.systemType || 'generic-table'),
      sampleSnippet: String(body.sampleSnippet || ''),
      note: String(body.note || ''),
    });
    return { ok: true, id, message: '已收到您的学校适配提交，规则更新后将自动热同步至三端' };
  });

  // === Multi-Modal Import Parser (HTML / JSON / CSV / ICS) ===
  app.post('/api/import/parse', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body || {}) as {
      content?: string;
      url?: string;
      hintSystemType?: AcademicSystemType;
      schoolName?: string;
      targetScheduleId?: string;
    };
    if (!body.content || !body.content.trim()) {
      return reply.code(400).send({ error: '请提供教务页面源码、JSON、CSV 或 ICS 内容' });
    }

    const parsed = defaultParserRegistry.parseAuto({
      content: body.content,
      url: body.url,
      hintSystemType: body.hintSystemType,
      schoolName: body.schoolName,
    });

    const targetSchedule = body.targetScheduleId
      ? db.getScheduleById(body.targetScheduleId)
      : null;

    const grouped = groupParsedIntoCourses(
      parsed.courses,
      targetSchedule?.id || 'preview',
      'official'
    );

    const diff =
      targetSchedule && targetSchedule.ownerId === req.authUser!.id
        ? computeCourseDiff(targetSchedule.courses, grouped)
        : null;

    return {
      parseResult: parsed,
      courses: grouped,
      diff,
    };
  });

  // === PDF Course Schedule Upload & Coordinate-Aware Parser (Works with or without login!) ===
  app.get('/api/import/sample-pdf', async (_req, reply) => {
    const pdfBuf = buildSampleSchedulePdfBuffer();
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="qingke-sample-schedule.pdf"')
      .send(pdfBuf);
  });

  app.post('/api/import/pdf', async (req, reply) => {
    const body = (req.body || {}) as {
      fileBase64?: string;
      fileName?: string;
      schoolName?: string;
      targetScheduleId?: string;
    };

    if (!body.fileBase64 || !body.fileBase64.trim()) {
      return reply.code(400).send({ error: '请上传 PDF 文件内容' });
    }

    try {
      const cleanedBase64 = body.fileBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const rawBuf = Buffer.from(cleanedBase64, 'base64');
      if (rawBuf.length < 20) {
        return reply.code(400).send({ error: 'PDF 文件损坏或为空' });
      }

      const parsed = await parsePdfBuffer(new Uint8Array(rawBuf), body.schoolName);
      const courses = groupParsedIntoCourses(
        parsed.courses,
        body.targetScheduleId || 'pdf_preview',
        'official'
      );

      // Compute Diff automatically if user is authenticated and passed targetScheduleId
      let diff = null;
      const authHeader = req.headers.authorization || '';
      const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenPayload = verifyAuthToken(rawToken);
      if (tokenPayload && body.targetScheduleId) {
        const target = db.getScheduleById(body.targetScheduleId);
        if (target && target.ownerId === tokenPayload.uid) {
          diff = computeCourseDiff(target.courses, courses);
        }
      }

      return reply.send({
        success: parsed.success,
        strategy: parsed.strategy,
        pageCount: parsed.pageCount,
        extractedChars: parsed.extractedChars,
        detectedSchoolName: parsed.detectedSchoolName,
        fileName: body.fileName || 'schedule.pdf',
        warnings: parsed.warnings,
        courses,
        rawCourses: parsed.courses,
        diff,
      });
    } catch (err) {
      return reply.code(422).send({
        error: `PDF 解析失败：${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // === Multimodal AI Screenshot-to-Schedule Endpoint ===
  app.post('/api/import/ai-vision', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body || {}) as { imageBase64?: string; scheduleId?: string };
    if (!body.imageBase64) {
      return reply.code(400).send({ error: '请上传课表图片' });
    }

    const apiKey = process.env.AI_API_KEY;
    const apiBase = process.env.AI_API_BASE || 'https://api.openai.com/v1';
    const model = process.env.AI_VISION_MODEL || 'gpt-4o-mini';

    if (!apiKey) {
      return reply.send({
        configured: false,
        message:
          '当前后端尚未配置 AI_API_KEY 环境变量。配置后可自动识别任意纸质/截图课表，或立即使用 HTML/CSV/口令导入。',
        courses: [],
      });
    }

    try {
      const prompt = `请识别这张课程表图片，只输出严格 JSON 数组，每项包含字段：name(课程名), dayOfWeek(1-7数字), startSection(开始节次数字), endSection(结束节次数字), weeks(周次数字数组如[1,2,3]), room(教室), teacher(教师)。不要输出其他说明文字。`;
      const resp = await fetch(`${apiBase.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                {
                  type: 'image_url',
                  image_url: {
                    url: body.imageBase64.startsWith('data:')
                      ? body.imageBase64
                      : `data:image/jpeg;base64,${body.imageBase64}`,
                  },
                },
              ],
            },
          ],
          temperature: 0.1,
        }),
      });
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content || '[]';
      const cleaned = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
      const items = JSON.parse(cleaned);
      const courses = groupParsedIntoCourses(items, body.scheduleId || 'ai_preview', 'imported');
      return { configured: true, courses, message: `AI 成功识别 ${courses.length} 门课程` };
    } catch (err) {
      return reply.code(502).send({
        configured: true,
        error: `AI 识别请求失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // === One-Click Academic Sync & Smart Diff/Lossless Merge ===
  app.post('/api/sync/academic', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body || {}) as {
      scheduleId: string;
      mode: 'payload' | 'cookie-bridge' | 'simulate-update';
      commit?: boolean; // false => dry-run diff preview; true => apply lossless merge & persist!
      rawContent?: string;
      portalUrl?: string;
      cookieHeader?: string;
      schoolId?: string;
      schoolName?: string;
      systemType?: AcademicSystemType;
      mergeOptions?: {
        applyAdded?: boolean;
        applyModified?: boolean;
        applyRemoved?: boolean;
        preserveManualCourses?: boolean;
      };
    };

    const schedule = db.getScheduleById(body.scheduleId);
    if (!schedule || schedule.ownerId !== req.authUser!.id) {
      return reply.code(404).send({ error: '目标课表不存在' });
    }

    const schoolProfile = body.schoolId ? getSchoolById(body.schoolId) : undefined;
    const resolvedSchoolName =
      body.schoolName ||
      schoolProfile?.name ||
      schedule.schoolBinding?.schoolName ||
      '教务系统';
    let resolvedSystemType: AcademicSystemType =
      body.systemType ||
      schoolProfile?.systemType ||
      schedule.schoolBinding?.systemType ||
      'zhengfang-new';

    let incomingParsed = [];
    let statusMessage = '';
    let warnings: string[] = [];

    if (body.mode === 'simulate-update') {
      const sim = buildSimulatedAcademicUpdatePayload(schedule);
      resolvedSystemType = sim.systemType;
      incomingParsed = sim.courses;
      statusMessage = sim.notice;
    } else if (body.mode === 'cookie-bridge') {
      const url = body.portalUrl || schedule.schoolBinding?.portalUrl || schoolProfile?.portalUrl || '';
      if (!url) {
        return reply.code(400).send({ error: '请先绑定学校教务网址' });
      }
      const fetched = await fetchScheduleWithAuthorizedCookie({
        portalUrl: url,
        cookieHeader: body.cookieHeader || '',
        hintSystemType: resolvedSystemType,
        schoolName: resolvedSchoolName,
      });
      if (fetched.status !== 'OK') {
        return reply.send({
          status: fetched.status,
          message: fetched.message,
          portalUrl: fetched.portalUrl || url,
          diff: null,
        });
      }
      resolvedSystemType = fetched.systemType;
      incomingParsed = fetched.courses;
      statusMessage = fetched.message;
      warnings = fetched.warnings;
    } else {
      // mode === 'payload' (from iOS/Android App WebView extractor or user pasted HTML/JSON)
      if (!body.rawContent || !body.rawContent.trim()) {
        return reply.code(400).send({ error: '未收到教务课表原始数据' });
      }
      const parsed = defaultParserRegistry.parseAuto({
        content: body.rawContent,
        url: body.portalUrl || schedule.schoolBinding?.portalUrl,
        hintSystemType: resolvedSystemType,
        schoolName: resolvedSchoolName,
      });
      if (!parsed.success || parsed.courses.length === 0) {
        return reply.code(422).send({
          status: 'ERROR',
          message: '未能从当前页面提取到课程，请确认已打开学期课表页或切换教务系统类型',
          warnings: parsed.warnings,
        });
      }
      resolvedSystemType = parsed.systemType;
      incomingParsed = parsed.courses;
      warnings = parsed.warnings;
      statusMessage = `已解析 ${parsed.courses.length} 条最新排课记录`;
    }

    const nowIso = new Date().toISOString();
    const incomingCourses = groupParsedIntoCourses(incomingParsed, schedule.id, 'official', nowIso);
    const { mergedCourses, diff } = mergeScheduleSafely(
      schedule.courses,
      incomingCourses,
      body.mergeOptions,
      nowIso
    );

    if (body.commit) {
      const updatedSchedule: Schedule = {
        ...schedule,
        courses: mergedCourses,
        schoolBinding: {
          schoolId: body.schoolId || schedule.schoolBinding?.schoolId || 'custom',
          schoolName: resolvedSchoolName,
          systemType: resolvedSystemType,
          portalUrl: body.portalUrl || schedule.schoolBinding?.portalUrl || schoolProfile?.portalUrl || '',
          adapterVersion: '2026.12.1',
          lastSyncedAt: nowIso,
        },
        version: schedule.version + 1,
        updatedAt: nowIso,
      };
      db.upsertSchedule(updatedSchedule);

      const summaryText = diff.hasChanges
        ? `新增 ${diff.added.length} 门 · 变更 ${diff.modified.length} 门 · 停课/移除 ${diff.removed.length} 门`
        : '课表已是最新，无排课变动';

      db.addSyncHistory(req.authUser!.id, {
        id: `sync_${crypto.randomBytes(5).toString('hex')}`,
        scheduleId: schedule.id,
        schoolName: resolvedSchoolName,
        systemType: resolvedSystemType,
        syncedAt: nowIso,
        addedCount: diff.added.length,
        modifiedCount: diff.modified.length,
        removedCount: diff.removed.length,
        summary: summaryText,
      });

      return {
        status: 'COMMITTED',
        message: summaryText,
        diff,
        schedule: updatedSchedule,
        warnings,
      };
    }

    // Dry-run preview
    return {
      status: 'PREVIEW',
      message: statusMessage,
      systemType: resolvedSystemType,
      diff,
      incomingCourses,
      warnings,
    };
  });

  app.get('/api/sync/history', { preHandler: requireAuth }, async (req) => {
    const { scheduleId } = req.query as { scheduleId?: string };
    return { history: db.listSyncHistory(req.authUser!.id, scheduleId) };
  });

  // === 6-Digit Class Share Code ("一人导入，全班共享") ===
  app.post('/api/share', { preHandler: requireAuth }, async (req, reply) => {
    const body = (req.body || {}) as { scheduleId?: string };
    const sch = body.scheduleId ? db.getScheduleById(body.scheduleId) : null;
    if (!sch || sch.ownerId !== req.authUser!.id) {
      return reply.code(404).send({ error: '课表不存在' });
    }

    const code = sch.shareCode || generateShareCode();
    // Privacy sanitization: strip personal notes & homework todos before sharing!
    const sanitizedSnapshot: Schedule = {
      ...sch,
      shareCode: code,
      courses: sch.courses.map((c) => ({
        ...c,
        customNote: '',
        todos: [],
      })),
    };

    const now = new Date();
    const expires = new Date(now.getTime() + 90 * 24 * 3600 * 1000);
    db.saveShareCode({
      code,
      scheduleId: sch.id,
      ownerId: req.authUser!.id,
      schoolName: sch.schoolBinding?.schoolName || '轻课表共享',
      scheduleName: sch.name,
      snapshot: sanitizedSnapshot,
      importCount: 0,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    });

    sch.shareCode = code;
    db.upsertSchedule(sch);

    return {
      code,
      schoolName: sch.schoolBinding?.schoolName || '轻课表共享',
      scheduleName: sch.name,
      courseCount: sch.courses.length,
      expiresAt: expires.toISOString(),
    };
  });

  app.get('/api/share/:code', async (req, reply) => {
    const { code } = req.params as { code: string };
    const record = db.getShareCode(code);
    if (!record) {
      return reply.code(404).send({ error: '分享口令无效或已过期' });
    }
    return {
      code: record.code,
      schoolName: record.schoolName,
      scheduleName: record.scheduleName,
      courseCount: record.snapshot.courses.length,
      importCount: record.importCount,
      semesterStartDate: record.snapshot.semesterStartDate,
      schedule: record.snapshot,
    };
  });

  app.post('/api/share/:code/import', { preHandler: requireAuth }, async (req, reply) => {
    const { code } = req.params as { code: string };
    const { customName, setAsCurrent = true } = (req.body || {}) as {
      customName?: string;
      setAsCurrent?: boolean;
    };
    const record = db.getShareCode(code);
    if (!record) {
      return reply.code(404).send({ error: '分享口令无效或已过期' });
    }

    const nowIso = new Date().toISOString();
    const newId = `sch_${crypto.randomBytes(6).toString('hex')}`;
    const cloned: Schedule = {
      ...record.snapshot,
      id: newId,
      ownerId: req.authUser!.id,
      name: customName?.trim() || `${record.scheduleName}（共享导入）`,
      isCurrent: setAsCurrent,
      shareCode: null,
      version: 1,
      courses: record.snapshot.courses.map((c) => ({
        ...c,
        id: `crs_${crypto.randomBytes(5).toString('hex')}`,
        scheduleId: newId,
        source: 'shared',
        customNote: '',
        todos: [],
      })),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.upsertSchedule(cloned);
    db.incrementShareImportCount(record.code);

    return { schedule: cloned, message: `已成功克隆 ${cloned.courses.length} 门课程` };
  });

  // === Unified NotFound Handler: Referer Proxy Fallback + Same-Origin H5 Static Hosting ===
  const resolvedStatic = staticDir && fs.existsSync(staticDir) ? path.resolve(staticDir) : null;
  const MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
  };

  // Explicitly serve H5 root `/` and `/index.html` BEFORE NotFound/Referer fallback
  // so returning from `/p/:sid/...` standalone dock to `/#/...` is NEVER hijacked by Referer 307!
  if (resolvedStatic) {
    const serveIndex = async (_req: FastifyRequest, reply: FastifyReply) => {
      const indexFile = path.join(resolvedStatic, 'index.html');
      if (fs.existsSync(indexFile)) {
        return reply
          .header('Content-Type', 'text/html; charset=utf-8')
          .header('Cache-Control', 'no-cache')
          .send(fs.readFileSync(indexFile));
      }
      return reply.code(404).send({ error: 'Not Found' });
    };
    app.get('/', serveIndex);
    app.get('/index.html', serveIndex);
  }

  app.setNotFoundHandler(async (req, reply) => {
    const pathname = (req.url.split('?')[0] || '/').trim();
    // Referer Fallback: If minified university JS inside `/p/:sid/...` triggers a hardcoded
    // root-relative navigation or AJAX request (e.g. `/jwglxt/...` or `/zftal-ui-...`),
    // pull it back into the active path proxy — NEVER hijack our own SPA root `/` or `/index.html`!
    const proxyRef = parseProxyReferer(req.headers.referer);
    const isOwnAppPath =
      pathname === '/' ||
      pathname === '/index.html' ||
      pathname === '/favicon.ico' ||
      pathname.startsWith('/api/') ||
      pathname.startsWith('/p/') ||
      pathname.startsWith('/assets/') ||
      pathname.startsWith('/static/');

    if (proxyRef && !isOwnAppPath) {
      const target = `/p/${proxyRef.sid}/${proxyRef.proto}/${proxyRef.host}${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
      return reply.redirect(target, 307);
    }

    if (req.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'API 接口不存在' });
    }

    if (resolvedStatic) {
      const cleanPath = decodeURIComponent(req.url.split('?')[0] || '/').replace(/^\/+/, '');
      const candidate = path.resolve(resolvedStatic, cleanPath || 'index.html');
      const isSafe = candidate.startsWith(resolvedStatic);

      if (isSafe && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        return reply
          .header('Content-Type', MIME_TYPES[ext] || 'application/octet-stream')
          .header('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=86400')
          .send(fs.readFileSync(candidate));
      }

      const indexFile = path.join(resolvedStatic, 'index.html');
      if (fs.existsSync(indexFile)) {
        return reply
          .header('Content-Type', 'text/html; charset=utf-8')
          .header('Cache-Control', 'no-cache')
          .send(fs.readFileSync(indexFile));
      }
    }

    return reply.code(404).send({ error: 'Not Found' });
  });

  return { app, db };
}
