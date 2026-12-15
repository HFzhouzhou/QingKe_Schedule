import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/app.js';
import { parsePdfTextItems } from '../src/pdf-parser.js';

describe('@qingke/server - Multi-Platform Cloud Sync API', () => {
  let app: FastifyInstance;
  let tokenA = '';
  let scheduleAId = '';
  let tokenB = '';

  before(async () => {
    const built = buildServer(':memory:');
    app = built.app;
    await app.ready();
  });

  after(async () => {
    await app.close();
  });

  it('registers user, provisions starter schedule, and supports WeChat Mini Program login', async () => {
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'student_a', password: 'password123', nickname: '林清' },
    });
    assert.equal(regRes.statusCode, 200);
    const regBody = regRes.json();
    assert.ok(regBody.token);
    assert.equal(regBody.schedules.length, 1);
    tokenA = regBody.token;
    scheduleAId = regBody.schedules[0].id;

    // WeChat Mini Program login (User B)
    const wxRes = await app.inject({
      method: 'POST',
      url: '/api/auth/wechat',
      payload: { code: 'dev_wx_classmate_b', nickname: '同班同学B' },
    });
    assert.equal(wxRes.statusCode, 200);
    const wxBody = wxRes.json();
    assert.ok(wxBody.token);
    tokenB = wxBody.token;
  });

  it('executes One-Click Academic Sync preview -> commit lossless merge -> sync history', async () => {
    // 1. Dry-run preview
    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/sync/academic',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        scheduleId: scheduleAId,
        mode: 'simulate-update',
        commit: false,
      },
    });
    assert.equal(previewRes.statusCode, 200);
    const preview = previewRes.json();
    assert.equal(preview.status, 'PREVIEW');
    assert.equal(preview.diff.hasChanges, true);
    assert.ok(preview.diff.modified.length >= 1);
    assert.ok(preview.diff.added.length >= 1);
    assert.equal(preview.diff.preservedManualCoursesCount, 1);

    // 2. Commit lossless merge
    const commitRes = await app.inject({
      method: 'POST',
      url: '/api/sync/academic',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        scheduleId: scheduleAId,
        mode: 'simulate-update',
        commit: true,
      },
    });
    assert.equal(commitRes.statusCode, 200);
    const committed = commitRes.json();
    assert.equal(committed.status, 'COMMITTED');
    // Verify manual course & custom note on MATH101 survived!
    const math = committed.schedule.courses.find(
      (c: { officialCode?: string }) => c.officialCode === 'MATH101'
    );
    assert.equal(math.sessions[0].room, '智算楼-B402');
    assert.equal(math.customNote, '每周三交习题册，期中重点看定积分应用');
    assert.ok(
      committed.schedule.courses.some((c: { source: string }) => c.source === 'manual')
    );

    // 3. Check sync history recorded
    const histRes = await app.inject({
      method: 'GET',
      url: `/api/sync/history?scheduleId=${scheduleAId}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    assert.equal(histRes.statusCode, 200);
    assert.equal(histRes.json().history.length, 1);
  });

  it('generates 6-digit class share code (stripping private notes) & imports into classmate account', async () => {
    const shareRes = await app.inject({
      method: 'POST',
      url: '/api/share',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { scheduleId: scheduleAId },
    });
    assert.equal(shareRes.statusCode, 200);
    const { code } = shareRes.json();
    assert.match(code, /^QK[A-Z0-9]{4}$/);

    // Classmate B imports via share code on WeChat Mini Program
    const impRes = await app.inject({
      method: 'POST',
      url: `/api/share/${code}/import`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { customName: '同班共享课表' },
    });
    assert.equal(impRes.statusCode, 200);
    const imported = impRes.json().schedule;
    assert.equal(imported.name, '同班共享课表');
    // Private notes from User A must NOT leak to Classmate B!
    assert.ok(imported.courses.every((c: { customNote: string }) => c.customNote === ''));
  });

  it('exports valid .ics calendar, computes upcoming reminders, and serves nationwide schools', async () => {
    const icsRes = await app.inject({
      method: 'GET',
      url: `/api/schedules/${scheduleAId}/calendar.ics`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    assert.equal(icsRes.statusCode, 200);
    assert.ok(icsRes.body.includes('BEGIN:VCALENDAR'));
    assert.ok(icsRes.body.includes('BEGIN:VALARM'));

    const remRes = await app.inject({
      method: 'GET',
      url: `/api/schedules/${scheduleAId}/reminders?days=14`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    assert.equal(remRes.statusCode, 200);
    assert.ok(Array.isArray(remRes.json().reminders));

    const schRes = await app.inject({
      method: 'GET',
      url: '/api/schools?q=浙江',
    });
    assert.equal(schRes.statusCode, 200);
    assert.ok(schRes.json().schools.length >= 2);
  });

  it('serves interactive demo academic portal & enforces SSRF guard on portal browser', async () => {
    const demoRes = await app.inject({
      method: 'GET',
      url: '/api/portal/demo-school?page=timetable',
    });
    assert.equal(demoRes.statusCode, 200);
    assert.ok(demoRes.body.includes('高等数学(上)'));
    assert.ok(demoRes.body.includes('rowspan="2"'));

    // SSRF protection must block localhost/private IPs
    const ssrfRes = await app.inject({
      method: 'GET',
      url: '/api/portal/browse?url=http://127.0.0.1:3456/api/health',
    });
    assert.equal(ssrfRes.statusCode, 403);
  });

  it('parses uploaded real binary PDF timetable via pdfjs-dist 2D coordinates & Chinese PDF coordinates', async () => {
    // 1. Download generated valid binary PDF & upload it to POST /api/import/pdf
    const sampleRes = await app.inject({ method: 'GET', url: '/api/import/sample-pdf' });
    assert.equal(sampleRes.statusCode, 200);
    const pdfBase64 = sampleRes.rawPayload.toString('base64');

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/import/pdf',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        fileBase64: `data:application/pdf;base64,${pdfBase64}`,
        fileName: 'fall2026.pdf',
        targetScheduleId: scheduleAId,
      },
    });
    assert.equal(uploadRes.statusCode, 200);
    const body = uploadRes.json();
    assert.equal(body.success, true);
    assert.equal(body.strategy, 'grid-2d');
    assert.equal(body.courses.length, 5);
    assert.ok(body.diff);

    // 2. Verify Chinese 2D coordinate grid reconstruction
    const cnRes = parsePdfTextItems([
      { text: '星河大学2026秋季个人课表', x: 60, y: 780, width: 200, height: 14, page: 1 },
      { text: '节次', x: 40, y: 730, width: 30, height: 10, page: 1 },
      { text: '星期一', x: 110, y: 730, width: 40, height: 10, page: 1 },
      { text: '星期二', x: 210, y: 730, width: 40, height: 10, page: 1 },
      { text: '星期三', x: 310, y: 730, width: 40, height: 10, page: 1 },
      { text: '星期四', x: 410, y: 730, width: 40, height: 10, page: 1 },
      { text: '星期五', x: 510, y: 730, width: 40, height: 10, page: 1 },
      { text: '1-2节', x: 40, y: 670, width: 32, height: 10, page: 1 },
      { text: '高等数学(上)', x: 105, y: 676, width: 70, height: 10, page: 1 },
      { text: '1-15周(单) @明德楼-201', x: 105, y: 662, width: 85, height: 9, page: 1 },
      { text: '张明远', x: 105, y: 649, width: 35, height: 9, page: 1 },
    ]);
    assert.equal(cnRes.success, true);
    assert.equal(cnRes.detectedSchoolName, '星河大学');
    assert.equal(cnRes.courses.length, 1);
    assert.equal(cnRes.courses[0].name, '高等数学(上)');
    assert.equal(cnRes.courses[0].room, '明德楼-201');
    assert.deepEqual(cnRes.courses[0].weeks, [1, 3, 5, 7, 9, 11, 13, 15]);
  });

  it('syncs final exams from demo academic exam portal & from current schedule into cloud + ICS', async () => {
    const examPage = await app.inject({ method: 'GET', url: '/api/portal/demo-school?page=exams' });
    assert.equal(examPage.statusCode, 200);
    assert.ok(examPage.body.includes('期末考试安排'));

    const syncRes = await app.inject({
      method: 'POST',
      url: '/api/sync/exams',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        scheduleId: scheduleAId,
        mode: 'payload',
        rawContent: examPage.body,
      },
    });
    assert.equal(syncRes.statusCode, 200);
    const syncBody = syncRes.json();
    assert.equal(syncBody.success, true);
    assert.equal(syncBody.exams.length, 4);

    // Verify ICS calendar now includes synced final exams automatically!
    const icsRes = await app.inject({
      method: 'GET',
      url: `/api/schedules/${scheduleAId}/calendar.ics`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    assert.equal(icsRes.statusCode, 200);
    assert.ok(icsRes.body.includes('期末考试'));
  });
});
