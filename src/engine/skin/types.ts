export type TextureName = 'paper' | 'do' | 'linen' | 'aged';
export type AnchorType = 'page' | 'body' | 'top' | 'bottom';
export type ImageFit = 'crop' | 'contain' | 'fill';
export type ShapeKind = 'rect' | 'line' | 'circle';
export type TextFont = 'serif' | 'sans' | 'mono';
export type TextAlign = 'start' | 'center' | 'end';
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export type ExprNum = number | string;

export interface LocalizedText {
  [lang: string]: string;
}

export interface RectSpec {
  left?: ExprNum;
  right?: ExprNum;
  top?: ExprNum;
  bottom?: ExprNum;
  width?: ExprNum;
  height?: ExprNum;
}

export interface BodyInsets {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  firstTop?: number;
}

export interface WhenCondition {
  pages?: 'first' | 'other';
  dark?: boolean;
  time?: string; // "HH:mm-HH:mm"
  if?: string; // Level 2 boolean expression
}

export interface TimelineStop {
  at: string; // "HH:mm"
  tokens: Record<string, string>;
}

export interface PaletteEntry {
  when?: WhenCondition;
  tokens: Record<string, string>;
}

export interface ImageSetDef {
  pattern: string;
  count: number;
}

export interface BaseLayer {
  type: string;
  anchor?: AnchorType;
  rect?: RectSpec;
  z?: number;
  opacity?: ExprNum;
  when?: WhenCondition;
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src?: string;
  fit?: ImageFit;
}

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shape?: ShapeKind;
  fill?: string;
  fillEnd?: string;
  gradient?: string;
  stroke?: string;
  strokeWidth?: ExprNum;
  radius?: ExprNum;
  progress?: string | number;
}

export interface SetLayer extends BaseLayer {
  type: 'set';
  set?: string;
  pick?: string | number;
  count?: ExprNum;
  gap?: ExprNum;
  radius?: ExprNum;
  highlight?: ExprNum | null;
  dim?: ExprNum;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  value?: string;
  size?: ExprNum;
  color?: string;
  font?: TextFont;
  weight?: ExprNum;
  italic?: boolean;
  align?: TextAlign;
  letterSpacing?: ExprNum;
  maxLines?: ExprNum;
}

export interface TextureLayer extends BaseLayer {
  type: 'texture';
  texture?: TextureName;
  radius?: ExprNum;
}

export interface GroupLayer extends BaseLayer {
  type: 'group';
  repeat?: ExprNum;
  rotate?: ExprNum;
  scale?: ExprNum;
  translateX?: ExprNum;
  translateY?: ExprNum;
  layers?: Array<SkinLayer | (BaseLayer & Record<string, unknown>)>;
}

export type SkinLayer =
  | ImageLayer
  | ShapeLayer
  | SetLayer
  | TextLayer
  | TextureLayer
  | GroupLayer;

export interface SkinJson {
  schema: number;
  minApp?: number;
  id: string;
  version?: number;
  name?: LocalizedText | string;
  description?: LocalizedText | string;
  author?: string;
  preview?: string;
  tokens?: Record<string, string>;
  timeline?: TimelineStop[];
  palettes?: PaletteEntry[];
  body?: BodyInsets;
  imageSets?: Record<string, ImageSetDef>;
  layers?: Array<SkinLayer | (BaseLayer & Record<string, unknown>)>;
}

export interface SkinPackage {
  skin: SkinJson;
  /** Map from normalized relative asset path (lowercase-preserving) to blob URL */
  assets: Map<string, string>;
  previewUrl: string | null;
  zipSizeBytes: number;
  unpackedSizeBytes: number;
}

export interface ExprContext {
  bookName: string;
  chapterTitle: string;
  chapterIndex: number;
  chapterCount: number;
  pageIndex: number;
  pageCount: number;
  chapterProgress: number;
  bookProgress: number;
  chapterSeed: number;
  first: boolean;
  dark: boolean;
  timeHour: number;
  timeMinute: number; // minutes since midnight (0..1439)
  dayProgress: number; // 0..1
  phase: DayPhase;
  /** Level 2: "HH:mm" clock text */
  timeText?: string;
  /** Level 2: battery percentage 0..100, or null/undefined when unknown */
  battery?: number | null;
  /** Level 2: 0-based copy index inside a `group` */
  i?: number;
  /** Level 2: total copies inside a `group` */
  n?: number;
}
