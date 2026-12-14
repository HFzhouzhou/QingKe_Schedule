import type { AcademicSystemType, ParseResult } from '../types.js';

export interface ParserInput {
  content: string;
  url?: string;
  hintSystemType?: AcademicSystemType;
  schoolName?: string;
}

export interface AcademicParserAdapter {
  readonly systemType: AcademicSystemType;
  readonly displayName: string;
  readonly version: string;
  /**
   * Return confidence score [0..1] indicating whether this adapter recognizes the payload.
   */
  detect(input: ParserInput): number;
  /**
   * Parse raw JSON/HTML/CSV/ICS content into canonical ParsedCourseInput[].
   */
  parse(input: ParserInput): ParseResult;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}
