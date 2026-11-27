import { SkinJson } from '../engine/skin/types';

export interface SampleChapter {
  index: number;
  title: string;
  paragraphs: string[];
}

export const SAMPLE_BOOK_NAME = 'Những Ký Ức Ở Bến Đò Xưa';

const CHAPTER_7_TEXT = `Đêm cuối tháng Chạp, sương muối phủ trắng xóa mặt sông Hồng, làm nhòe đi ánh đèn vàng vọt hắt ra từ những con thuyền neo đậu ven bờ. Gió bấc thổi từng đợt buốt giá qua khe cửa gỗ mục nát, mang theo mùi bùn ngái nồng đặc trưng của vùng bãi bồi mùa nước cạn.

— Ông Tư vẫn chưa nghỉ tay sao? Khuya lắm rồi, sương xuống ướt đẫm cả áo bông kia kìa!

Lão thợ rèn già ngẩng đầu khỏi đống than hồng đang tàn dần, đôi mắt nheo lại sau cặp kính lão trễ xuống sống mũi. Trên mặt bàn gỗ sồi sứt mẻ, chiếc đồng hồ quả lắc bằng đồng thau vừa điểm đúng 02:45 sáng — khoảnh khắc tĩnh lặng nhất trong ngày trước khi phiên chợ sớm bắt đầu nhóm họp.

"Còn nốt mẻ đinh tán này cho kịp chuyến phà 05:30 sáng mai," lão đáp, giọng khàn đặc như tiếng gió lùa qua rặng tre khô. "Mùa lũ năm nay nước dâng cao hơn năm ngoái gần 1,8 mét; ván thuyền mà không gia cố kỹ thì khó lòng trụ vững trước những đợt sóng ngầm."

Bên ngoài hiên nhà, ngọn đèn bão treo lủng lẳng đung đưa theo nhịp gió, hắt những vệt sáng loang lổ lên bức tường vôi đã bong tróc từng mảng lớn. Ở góc sân, cây bàng cổ thụ trơ trụi lá vươn những cành khẳng khiu lên nền trời đen thẫm, nơi vài ngôi sao muộn vẫn cố le lói xuyên qua lớp mây mù dày đặc.

Những con số ghi chép trong cuốn sổ bìa nâu cũ kỹ — từ tọa độ 21°02' Bắc, kích thước 12×18 cm đến sai số thủy triều ±0,45m (đạt 95% độ chính xác) — đều được nắn nót bằng thứ mực tím đã phai màu… Dù thời thế đổi thay, nhịp sống ở bến đò nhỏ này vẫn lặng lẽ trôi đi, bền bỉ và trầm mặc như chính dòng chảy của con sông trước mặt.`;

const BASE_PARAGRAPHS = CHAPTER_7_TEXT.split(/\n\n+/);

export const SAMPLE_CHAPTERS: SampleChapter[] = [
  {
    index: 6,
    title: 'Chương VI: Con Nước Đêm Đông Và Tiếng Chày Giã Gạo',
    paragraphs: [
      ...BASE_PARAGRAPHS,
      'Tiếng chày giã gạo từ xóm trên vọng lại đều đặn, hòa cùng nhịp sóng vỗ mạn thuyền tạo nên thứ âm thanh quen thuộc của những đêm giáp Tết.',
    ],
  },
  {
    index: 7,
    title: 'Chương VII: Ánh Đèn Khuya Trên Bến Sông Hồng Và Bản Ghi Chép Đã Thất Lạc',
    paragraphs: BASE_PARAGRAPHS,
  },
  {
    index: 8,
    title: 'Chương VIII: Chuyến Phà Sớm Trong Màn Sương Bạc',
    paragraphs: [
      'Khi tiếng gà gáy đầu tiên cất lên từ bên kia bãi bồi, mặt sông vẫn còn chìm trong lớp sương trắng đục.',
      ...BASE_PARAGRAPHS,
    ],
  },
];

export const DEFAULT_CHAPTER_POS = 1; // Chương VII (index = 7)
export const TOTAL_BOOK_CHAPTERS = 12;

/**
 * Compute deterministic 32-bit FNV-1a hash of (bookName, chapterTitle) for `chapterSeed`.
 */
export function computeChapterSeed(bookName: string, chapterTitle: string): number {
  const input = `${bookName}::${chapterTitle}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Minimal skin from vBook skin contract §12.
 */
export const SAMPLE_TEMPLATE_SKIN: SkinJson = {
  schema: 1,
  minApp: 1,
  id: 'template',
  version: 1,
  name: { en: 'Template', vi: 'Mẫu' },
  description: {
    en: 'A calm paper page with a title header and a progress footer.',
    vi: 'Trang giấy dịu, tiêu đề trên, tiến độ dưới.',
  },
  author: 'vBook',
  preview: 'preview.jpg',
  tokens: {
    background: '#f4efe4',
    text: '#2a2420',
    ink: '#2a2420',
    accent: '#a0522d',
    paper: 'background',
    muted: 'ink@55%',
    faint: 'ink@14%',
  },
  timeline: [
    {
      at: '00:00',
      tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' },
    },
    {
      at: '05:15',
      tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' },
    },
    {
      at: '05:30',
      tokens: { background: '#f4efe4', text: '#2a2420', ink: '#2a2420', accent: '#a0522d' },
    },
    {
      at: '19:45',
      tokens: { background: '#f1e6d2', text: '#2a2420', ink: '#2a2420', accent: '#a0522d' },
    },
    {
      at: '20:00',
      tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' },
    },
  ],
  palettes: [
    {
      when: { dark: true },
      tokens: { background: '#1c1916', text: '#e6dccb', ink: '#e6dccb', accent: '#d98a5c' },
    },
  ],
  body: { top: 100, bottom: 64, left: 30, right: 30 },
  layers: [
    {
      type: 'texture',
      texture: 'paper',
      anchor: 'page',
      rect: {},
      opacity: 0.35,
      z: -2,
      when: { dark: false, time: '05:30-20:00' },
    },
    {
      type: 'texture',
      texture: 'paper',
      anchor: 'page',
      rect: {},
      opacity: 0.12,
      z: -2,
      when: { time: '20:00-05:30' },
    },
    {
      type: 'text',
      value: '{upper(book.name)}',
      anchor: 'top',
      rect: { left: 28, right: 28, top: 22, height: 14 },
      size: 8.5,
      color: 'accent',
      letterSpacing: 2,
      font: 'serif',
    },
    {
      type: 'text',
      value: '{chapter.title}',
      anchor: 'top',
      rect: { left: 28, right: 28, top: 40, height: 26 },
      size: 16,
      color: 'ink',
      weight: 600,
    },
    {
      type: 'shape',
      anchor: 'top',
      rect: { left: 28, top: 74, width: 48, height: 2 },
      fill: 'accent',
      z: 1,
    },
    {
      type: 'shape',
      anchor: 'bottom',
      rect: { left: 30, right: 30, top: 16, height: 1.5 },
      fill: 'faint',
      z: 1,
    },
    {
      type: 'shape',
      anchor: 'bottom',
      rect: { left: 30, right: 30, top: 16, height: 1.5 },
      fill: 'accent',
      progress: 'chapter.progress',
      z: 1,
    },
    {
      type: 'text',
      value: '{page.index} / {page.count}',
      anchor: 'bottom',
      rect: { top: 28, width: 120, height: 18 },
      size: 11,
      color: 'ink',
      align: 'center',
    },
    {
      type: 'text',
      value: '{percent(book.progress)}',
      anchor: 'bottom',
      rect: { right: 30, top: 30, width: 90, height: 14 },
      size: 9,
      color: 'muted',
      align: 'end',
    },
  ],
};
