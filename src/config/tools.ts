export type ToolCategory = 'install_guide' | 'donate_premium' | 'other_tools';

export interface ToolItem {
  id: string;
  title: string;
  tag: string;
  description: string;
  author: string;
  route: string;
  category: ToolCategory;
  iconName: 'HeartHandshake' | 'Palette' | 'BookOpen' | 'Download' | 'Code2' | 'Boxes' | 'Layers' | 'Type' | 'FolderDown' | 'Library';
  isExternal?: boolean;
  externalUrl?: string;
}

export interface CategoryGroup {
  id: ToolCategory;
  title: string;
}

export const CATEGORY_GROUPS: CategoryGroup[] = [
  {
    id: 'install_guide',
    title: 'Cài đặt và hướng dẫn sử dụng',
  },
  {
    id: 'donate_premium',
    title: 'Tài khoản và Premium',
  },
  {
    id: 'other_tools',
    title: 'Công cụ khác',
  },
];

export const TOOLS_CONFIG: ToolItem[] = [
  // 1. CÀI ĐẶT VÀ HƯỚNG DẪN SỬ DỤNG
  {
    id: 'download',
    title: 'Tải Ứng Dụng vBook',
    tag: 'Cài đặt',
    category: 'install_guide',
    author: 'vBook Team',
    description: 'Tổng hợp link tải chính thức từ Google Play, App Store và các gói cài đặt cho máy tính.',
    route: '/download',
    iconName: 'Download',
  },
  {
    id: 'hdsd',
    title: 'Hướng Dẫn Sử Dụng',
    tag: 'Tài liệu',
    category: 'install_guide',
    author: 'duongden, ngatngay',
    description: 'Tài liệu hướng dẫn sử dụng toàn bộ tính năng của app vBook từ cơ bản đến nâng cao.',
    route: '/hdsd',
    iconName: 'BookOpen',
    isExternal: true,
    externalUrl: 'https://vbookapp.gitbook.io/huong-dan-su-dung',
  },

  // 2. TÀI KHOẢN VÀ PREMIUM
  {
    id: 'premium',
    title: 'Nâng Cấp Premium (Hướng Dẫn)',
    tag: 'Tài khoản',
    category: 'donate_premium',
    author: 'vBook Community',
    description: 'Hướng dẫn kích hoạt đặc quyền Premium trực tiếp trên ứng dụng qua Google Play và App Store.',
    route: '/premium',
    iconName: 'HeartHandshake',
  },

  // 3. CÔNG CỤ KHÁC
  {
    id: 'font-preview',
    title: 'Thử Font & Nền',
    tag: 'Xem trước',
    category: 'other_tools',
    author: 'duongden',
    description: 'Thử nghiệm trực quan font chữ và hình nền đọc truyện trước khi cài đặt.',
    route: '/font-preview',
    iconName: 'Type',
  },
  {
    id: 'preview-skin',
    title: 'Xem Trước Skin Đọc',
    tag: 'Xem trước',
    category: 'other_tools',
    author: 'kychitoge',
    description: 'Nhập gói skin trình đọc vBook và xem trước toàn màn hình theo giờ, chế độ tối và thiết bị.',
    route: '/preview-skin',
    iconName: 'Palette',
  },
  {
    id: 'rule-tester',
    title: 'vBook Rule Tester',
    tag: 'Dịch thuật',
    category: 'other_tools',
    author: 'duongden',
    description: 'Soát lỗi cú pháp quy tắc QuickTranslate và thử nghiệm dịch trực tiếp câu tiếng Trung.',
    route: '/rule-tester',
    iconName: 'Code2',
  },
  {
    id: 'get-name',
    title: 'Get Names (Tải Names)',
    tag: 'Từ điển QT',
    category: 'other_tools',
    author: 'duongden, mol',
    description: 'Bóc tách và tải từ điển tên riêng QuickTranslate từ Wikidich, Sangtacviet, Chiasename.',
    route: '/get-name',
    iconName: 'FolderDown',
  },
  {
    id: 'extension',
    title: 'Danh Sách Nguồn Mở Rộng',
    tag: 'Nguồn truyện',
    category: 'other_tools',
    author: 'kychi',
    description: 'Kho extension nguồn đọc truyện phong phú dành cho ứng dụng vBook.',
    route: '/extension',
    iconName: 'Boxes',
    isExternal: true,
    externalUrl: 'https://www.vbookext.me',
  },
  {
    id: 'qt',
    title: 'Data QT Collection',
    tag: 'Dữ liệu QT',
    category: 'other_tools',
    author: 'kychi',
    description: 'Bộ sưu tập dữ liệu và từ điển QuickTranslate tổng hợp cho cộng đồng.',
    route: '/qt',
    iconName: 'Layers',
    isExternal: true,
    externalUrl: 'https://qt.vbookext.me/collections',
  },
  {
    id: 'opds',
    title: 'Kho Sách Điện Tử OPDS',
    tag: 'Thư viện',
    category: 'other_tools',
    author: 'vBook Community',
    description: 'Kho sách điện tử chuẩn OPDS cho vBook. Hướng dẫn kết nối chi tiết tại Discord và diễn đàn vBook.',
    route: '/opds',
    iconName: 'Library',
    isExternal: true,
    externalUrl: 'https://opds.vbookext.me/',
  },
];
