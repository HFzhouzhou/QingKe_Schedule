import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ExamItem,
  Schedule,
  SyncHistoryRecord,
  UserPreferences,
} from '@qingke/core';
import { getDefaultUserPreferences } from '@qingke/core';

export interface DbUser {
  id: string;
  username: string;
  nickname: string;
  wechatOpenid: string | null;
  passwordHash: string;
  salt: string;
  preferences: UserPreferences;
  createdAt: string;
  updatedAt: string;
}

export interface ShareRecord {
  code: string;
  scheduleId: string;
  ownerId: string;
  schoolName: string;
  scheduleName: string;
  snapshot: Schedule;
  importCount: number;
  createdAt: string;
  expiresAt: string;
}

export class QingKeDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        nickname TEXT NOT NULL,
        wechat_openid TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        preferences_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS schedules (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        is_current INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_schedules_owner ON schedules(owner_id);

      CREATE TABLE IF NOT EXISTS exams (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        schedule_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_exams_owner ON exams(owner_id);

      CREATE TABLE IF NOT EXISTS share_codes (
        code TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        school_name TEXT NOT NULL,
        schedule_name TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        import_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_history (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        schedule_id TEXT NOT NULL,
        school_name TEXT NOT NULL,
        system_type TEXT NOT NULL,
        added_count INTEGER NOT NULL,
        modified_count INTEGER NOT NULL,
        removed_count INTEGER NOT NULL,
        summary TEXT NOT NULL,
        synced_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sync_history_owner ON sync_history(owner_id);

      CREATE TABLE IF NOT EXISTS school_submissions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        school_name TEXT NOT NULL,
        portal_url TEXT NOT NULL,
        system_type TEXT NOT NULL,
        sample_snippet TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  // --- Users ---
  createUser(user: DbUser): void {
    this.db
      .prepare(
        `INSERT INTO users (id, username, nickname, wechat_openid, password_hash, salt, preferences_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        user.id,
        user.username,
        user.nickname,
        user.wechatOpenid,
        user.passwordHash,
        user.salt,
        JSON.stringify(user.preferences),
        user.createdAt,
        user.updatedAt
      );
  }

  findUserById(id: string): DbUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUserRow(row) : null;
  }

  findUserByUsername(username: string): DbUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUserRow(row) : null;
  }

  findUserByWechatOpenid(openid: string): DbUser | null {
    const row = this.db.prepare('SELECT * FROM users WHERE wechat_openid = ?').get(openid) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUserRow(row) : null;
  }

  updateUserPreferences(userId: string, prefs: UserPreferences): void {
    this.db
      .prepare('UPDATE users SET preferences_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(prefs), new Date().toISOString(), userId);
  }

  bindUserWechat(userId: string, openid: string): void {
    this.db
      .prepare('UPDATE users SET wechat_openid = ?, updated_at = ? WHERE id = ?')
      .run(openid, new Date().toISOString(), userId);
  }

  private mapUserRow(row: Record<string, unknown>): DbUser {
    let prefs: UserPreferences;
    try {
      prefs = JSON.parse(String(row.preferences_json));
    } catch {
      prefs = getDefaultUserPreferences();
    }
    return {
      id: String(row.id),
      username: String(row.username),
      nickname: String(row.nickname),
      wechatOpenid: row.wechat_openid ? String(row.wechat_openid) : null,
      passwordHash: String(row.password_hash),
      salt: String(row.salt),
      preferences: prefs,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  // --- Schedules ---
  listSchedulesByOwner(ownerId: string): Schedule[] {
    const rows = this.db
      .prepare('SELECT data_json FROM schedules WHERE owner_id = ? ORDER BY is_current DESC, updated_at DESC')
      .all(ownerId) as Array<{ data_json: string }>;
    return rows.map((r) => JSON.parse(r.data_json) as Schedule);
  }

  getScheduleById(id: string): Schedule | null {
    const row = this.db.prepare('SELECT data_json FROM schedules WHERE id = ?').get(id) as
      | { data_json: string }
      | undefined;
    return row ? (JSON.parse(row.data_json) as Schedule) : null;
  }

  upsertSchedule(schedule: Schedule): void {
    if (schedule.isCurrent) {
      this.db
        .prepare('UPDATE schedules SET is_current = 0 WHERE owner_id = ? AND id != ?')
        .run(schedule.ownerId, schedule.id);
      // Also synchronize `isCurrent: false` inside other schedules' JSON payloads
      const others = this.listSchedulesByOwner(schedule.ownerId).filter((s) => s.id !== schedule.id);
      for (const other of others) {
        if (other.isCurrent) {
          other.isCurrent = false;
          this.db
            .prepare('UPDATE schedules SET data_json = ?, is_current = 0 WHERE id = ?')
            .run(JSON.stringify(other), other.id);
        }
      }
    }

    this.db
      .prepare(
        `INSERT INTO schedules (id, owner_id, name, is_current, version, data_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           is_current = excluded.is_current,
           version = excluded.version,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        schedule.id,
        schedule.ownerId,
        schedule.name,
        schedule.isCurrent ? 1 : 0,
        schedule.version,
        JSON.stringify(schedule),
        schedule.createdAt,
        schedule.updatedAt
      );
  }

  deleteSchedule(id: string, ownerId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM schedules WHERE id = ? AND owner_id = ?')
      .run(id, ownerId);
    return Number(res.changes) > 0;
  }

  // --- Exams ---
  listExamsByOwner(ownerId: string, scheduleId?: string): ExamItem[] {
    const rows = scheduleId
      ? (this.db
          .prepare('SELECT data_json FROM exams WHERE owner_id = ? AND schedule_id = ? ORDER BY updated_at DESC')
          .all(ownerId, scheduleId) as Array<{ data_json: string }>)
      : (this.db
          .prepare('SELECT data_json FROM exams WHERE owner_id = ? ORDER BY updated_at DESC')
          .all(ownerId) as Array<{ data_json: string }>);
    return rows.map((r) => JSON.parse(r.data_json) as ExamItem);
  }

  upsertExam(ownerId: string, exam: ExamItem): void {
    this.db
      .prepare(
        `INSERT INTO exams (id, owner_id, schedule_id, data_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`
      )
      .run(exam.id, ownerId, exam.scheduleId, JSON.stringify(exam), new Date().toISOString());
  }

  deleteExam(ownerId: string, examId: string): boolean {
    const res = this.db
      .prepare('DELETE FROM exams WHERE id = ? AND owner_id = ?')
      .run(examId, ownerId);
    return Number(res.changes) > 0;
  }

  // --- Share Codes ---
  saveShareCode(record: ShareRecord): void {
    this.db
      .prepare(
        `INSERT INTO share_codes (code, schedule_id, owner_id, school_name, schedule_name, snapshot_json, import_count, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           snapshot_json = excluded.snapshot_json,
           schedule_name = excluded.schedule_name,
           expires_at = excluded.expires_at`
      )
      .run(
        record.code,
        record.scheduleId,
        record.ownerId,
        record.schoolName,
        record.scheduleName,
        JSON.stringify(record.snapshot),
        record.importCount,
        record.createdAt,
        record.expiresAt
      );
  }

  getShareCode(code: string): ShareRecord | null {
    const row = this.db
      .prepare('SELECT * FROM share_codes WHERE code = ?')
      .get(code.trim().toUpperCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      code: String(row.code),
      scheduleId: String(row.schedule_id),
      ownerId: String(row.owner_id),
      schoolName: String(row.school_name),
      scheduleName: String(row.schedule_name),
      snapshot: JSON.parse(String(row.snapshot_json)) as Schedule,
      importCount: Number(row.import_count),
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
    };
  }

  incrementShareImportCount(code: string): void {
    this.db
      .prepare('UPDATE share_codes SET import_count = import_count + 1 WHERE code = ?')
      .run(code.trim().toUpperCase());
  }

  // --- Sync History ---
  addSyncHistory(ownerId: string, record: SyncHistoryRecord): void {
    this.db
      .prepare(
        `INSERT INTO sync_history (id, owner_id, schedule_id, school_name, system_type, added_count, modified_count, removed_count, summary, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        ownerId,
        record.scheduleId,
        record.schoolName,
        record.systemType,
        record.addedCount,
        record.modifiedCount,
        record.removedCount,
        record.summary,
        record.syncedAt
      );
  }

  listSyncHistory(ownerId: string, scheduleId?: string): SyncHistoryRecord[] {
    const rows = scheduleId
      ? (this.db
          .prepare(
            'SELECT * FROM sync_history WHERE owner_id = ? AND schedule_id = ? ORDER BY synced_at DESC LIMIT 30'
          )
          .all(ownerId, scheduleId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM sync_history WHERE owner_id = ? ORDER BY synced_at DESC LIMIT 30')
          .all(ownerId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      id: String(r.id),
      scheduleId: String(r.schedule_id),
      schoolName: String(r.school_name),
      systemType: String(r.system_type) as SyncHistoryRecord['systemType'],
      syncedAt: String(r.synced_at),
      addedCount: Number(r.added_count),
      modifiedCount: Number(r.modified_count),
      removedCount: Number(r.removed_count),
      summary: String(r.summary),
    }));
  }

  // --- School Submissions ---
  addSchoolSubmission(entry: {
    id: string;
    userId: string;
    schoolName: string;
    portalUrl: string;
    systemType: string;
    sampleSnippet: string;
    note: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO school_submissions (id, user_id, school_name, portal_url, system_type, sample_snippet, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.userId,
        entry.schoolName,
        entry.portalUrl,
        entry.systemType,
        entry.sampleSnippet.slice(0, 50000),
        entry.note,
        new Date().toISOString()
      );
  }
}
