export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}
export interface PlainSubtitleCue extends SubtitleCue {
  textFormat: 'plain';
}
export interface TTMLTimingInput {
  frameRate?: number | null;
  subFrameRate?: number | null;
  tickRate?: number | null;
}
export interface TTMLTimingParameters {
  frameRate: number | null;
  subFrameRate: number;
  tickRate: number;
}
export interface XMLAttributeLike {
  localName?: string | null;
  name?: string;
  value?: string;
}
export interface TTMLAttributeSource {
  getAttribute?(name: string): string | null | undefined;
  attributes?: ArrayLike<XMLAttributeLike> | Iterable<XMLAttributeLike> | null;
}
export interface XMLParserOptions {
  onError?: (...details: unknown[]) => void;
}
export interface XMLParserLike {
  parseFromString(source: string, mimeType: string): object;
}
export type DOMParserConstructor = new (options?: XMLParserOptions) => XMLParserLike;
export interface SubtitleXMLOptions {
  frameRate?: number | null;
  DOMParser?: DOMParserConstructor;
}
export type HorizontalAlign = 'left' | 'center' | 'right';
export type VerticalAlign = 'top' | 'center' | 'bottom';
export interface DCSubtitleLayout {
  horizontalAlign: HorizontalAlign;
  verticalAlign: VerticalAlign;
  verticalPosition: number;
}
export interface DCSubtitleOutputCue {
  startFrame: number;
  endFrame: number;
  text: string;
}
export interface DCSubtitleXMLOptions {
  cues: DCSubtitleOutputCue[];
  timeCodeRate: number;
  subtitleId: string;
  title: string;
  language: string;
  issueDate: string;
  layout: DCSubtitleLayout;
}
export function resolveTTMLTimingParameters(
  rootElement: TTMLAttributeSource | null | undefined,
  fallbackFrameRate?: number | null,
): TTMLTimingParameters;
export function parseTTMLTimeExpression(
  value: string | null | undefined,
  timing?: TTMLTimingInput,
): number;
export function parseTimestampToSeconds(
  value: string | null | undefined,
  frameRate?: number | null,
): number;
export function parseSRT(content: string): SubtitleCue[];
export function parseVTT(content: string): SubtitleCue[];
export function parseDCSubtitleXML(
  content: string,
  options?: SubtitleXMLOptions,
): PlainSubtitleCue[];
export function parseTTML(content: string, options?: SubtitleXMLOptions): PlainSubtitleCue[];
export function parseSubtitleContent(
  content: string,
  filename: string,
  options?: SubtitleXMLOptions,
): SubtitleCue[] | PlainSubtitleCue[];
export function secondsToFrames(seconds: number, frameRate: number): number;
export function framesToSeconds(frames: number, frameRate: number): number;
export function formatFrameTimecode(frame: number, timeCodeRate: number): string;
export function generateDCSubtitleXML(options: DCSubtitleXMLOptions): string;
export class SubtitleFrameRateRequiredError extends Error {
  constructor();
}
