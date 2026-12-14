import type { AcademicSystemType, ParseResult } from '../types.js';
import type { AcademicParserAdapter, ParserInput } from './types.js';
import { zhengfangNewParser } from './zhengfang-new.js';
import { zhengfangOldParser } from './zhengfang-old.js';
import { qiangzhiParser } from './qiangzhi.js';
import { qingguoParser } from './qingguo.js';
import { shuweiParser } from './shuwei.js';
import { urpParser, wiseduParser } from './urp-wisedu.js';
import { genericTableParser } from './generic-table.js';
import { icsParser } from './ics.js';

export class ParserRegistry {
  private adapters = new Map<AcademicSystemType, AcademicParserAdapter>();

  constructor() {
    this.register(zhengfangNewParser);
    this.register(zhengfangOldParser);
    this.register(qiangzhiParser);
    this.register(qingguoParser);
    this.register(shuweiParser);
    this.register(wiseduParser);
    this.register(urpParser);
    this.register(icsParser);
    this.register(genericTableParser);
  }

  register(adapter: AcademicParserAdapter): void {
    this.adapters.set(adapter.systemType, adapter);
  }

  getAdapter(type: AcademicSystemType): AcademicParserAdapter | undefined {
    return this.adapters.get(type);
  }

  listAdapters(): Array<{ systemType: AcademicSystemType; displayName: string; version: string }> {
    return Array.from(this.adapters.values()).map((a) => ({
      systemType: a.systemType,
      displayName: a.displayName,
      version: a.version,
    }));
  }

  /**
   * Auto-detect the best matching academic parser adapter for arbitrary payload.
   */
  detectBestAdapter(input: ParserInput): { adapter: AcademicParserAdapter; confidence: number } {
    let best: AcademicParserAdapter = genericTableParser;
    let bestScore = -1;

    for (const adapter of this.adapters.values()) {
      let score = adapter.detect(input);
      if (input.hintSystemType && adapter.systemType === input.hintSystemType && score > 0) {
        score = Math.min(1, score + 0.12);
      }
      if (score > bestScore) {
        bestScore = score;
        best = adapter;
      }
    }

    return { adapter: best, confidence: Math.max(0, bestScore) };
  }

  /**
   * Parse any academic payload automatically:
   *  1) Try hinted or highest-confidence adapter first
   *  2) If it yields 0 courses, transparently cascade through fallback adapters
   */
  parseAuto(input: ParserInput): ParseResult {
    const { adapter } = this.detectBestAdapter(input);
    const primaryResult = adapter.parse(input);
    if (primaryResult.success && primaryResult.courses.length > 0) {
      return primaryResult;
    }

    // Try hinted adapter explicitly if different
    if (input.hintSystemType && input.hintSystemType !== adapter.systemType) {
      const hinted = this.adapters.get(input.hintSystemType);
      if (hinted) {
        const res = hinted.parse(input);
        if (res.success && res.courses.length > 0) return res;
      }
    }

    // Cascade fallback across remaining adapters
    for (const candidate of this.adapters.values()) {
      if (candidate.systemType === adapter.systemType) continue;
      if (candidate.detect(input) > 0) {
        const res = candidate.parse(input);
        if (res.success && res.courses.length > 0) {
          return res;
        }
      }
    }

    return primaryResult;
  }
}

export const defaultParserRegistry = new ParserRegistry();
