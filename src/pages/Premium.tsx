import React from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  Check,
  X,
  Info,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';

interface ComparisonFeature {
  name: string;
  free: string | boolean;
  freeNote?: string;
  premium: string | boolean;
  premiumNote?: string;
}

const COMPARISON_FEATURES: ComparisonFeature[] = [
  {
    name: 'Đọc truyện trực tuyến',
    free: true,
    premium: true,
  },
  {
    name: 'Tải truyện offline',
    free: 'Tối đa 3 bộ/ngày',
    freeNote: 'Tự động reset sau 24h',
    premium: 'Không giới hạn',
    premiumNote: 'Tải không giới hạn số lượng & dung lượng',
  },
  {
    name: 'Xuất file eBook (EPUB, PDF)',
    free: false,
    premium: true,
    premiumNote: 'Hỗ trợ xuất định dạng EPUB/PDF đọc máy đọc sách',
  },
  {
    name: 'Màu nick hiển thị',
    free: 'Màu mặc định',
    premium: 'Tùy biến màu nick',
    premiumNote: 'Đổi màu nickname nổi bật trong cộng đồng',
  },
  {
    name: 'Huy hiệu Tick Xanh',
    free: false,
    premium: true,
    premiumNote: 'Có tick xanh chính chủ vBook',
  },
  {
    name: 'Thời hạn sở hữu',
    free: 'Vĩnh viễn',
    premium: 'Vĩnh viễn',
    premiumNote: 'Kích hoạt 1 lần, sở hữu vĩnh viễn theo Email',
  },
];

export const PremiumPage: React.FC = () => {
  return (
    <div className="space-y-5 w-full">
      {/* Tiêu đề trang tối giản */}
      <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-500 flex-shrink-0" />
            <span>Nâng Cấp Tài Khoản Premium</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Hướng dẫn nâng cấp Premium chính thức và kích hoạt toàn bộ đặc quyền trên ứng dụng vBook
          </p>
        </div>
      </div>

      {/* Bố cục 2 Cột: Quyền Lợi (Trái) & Hướng Dẫn In-App (Phải) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* CỘT 1 (TRÁI): VERTICAL FEATURE CHECKLIST (BẢNG 3 CỘT DỌC) */}
        <div className="card-flat p-4 sm:p-5 space-y-3.5 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              1. Bảng So Sánh Quyền Lợi
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Đặc quyền tài khoản
            </span>
          </div>

          {/* Bảng Feature Checklist 3 cột dọc */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                  <th className="p-2.5 sm:p-3 w-5/12">Tính năng</th>
                  <th className="p-2.5 sm:p-3 w-3/12 border-l border-slate-200 dark:border-slate-700 text-center">
                    <div>Free</div>
                    <div className="text-[10px] font-normal text-slate-400">0đ</div>
                  </th>
                  <th className="p-2.5 sm:p-3 w-4/12 border-l border-slate-200 dark:border-slate-700 text-center bg-amber-50/50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200">
                    <div className="flex items-center justify-center gap-1">
                      <span>Premium</span>
                      <span className="text-[9px] bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 font-bold px-1 rounded">VIP</span>
                    </div>
                    <div className="text-[10px] font-normal text-amber-800 dark:text-amber-300">Nâng cấp qua App</div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {COMPARISON_FEATURES.map((item, idx) => (
                  <tr
                    key={idx}
                    className={`hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors ${
                      idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-slate-50/30 dark:bg-slate-900/50'
                    }`}
                  >
                    {/* Cột 1: Tên tính năng */}
                    <td className="p-2.5 sm:p-3 font-medium text-slate-800 dark:text-slate-200">
                      {item.name}
                    </td>

                    {/* Cột 2: Tài khoản Free */}
                    <td className="p-2.5 sm:p-3 border-l border-slate-200/80 dark:border-slate-800 text-center">
                      {typeof item.free === 'boolean' ? (
                        item.free ? (
                          <Check className="w-4 h-4 text-slate-600 dark:text-slate-400 mx-auto" />
                        ) : (
                          <X className="w-4 h-4 text-slate-300 dark:text-slate-600 mx-auto" />
                        )
                      ) : (
                        <div className="leading-tight">
                          <span className="font-semibold text-slate-700 dark:text-slate-300 block">{item.free}</span>
                          {item.freeNote && (
                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium block mt-0.5">
                              {item.freeNote}
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Cột 3: Tài khoản Premium */}
                    <td className="p-2.5 sm:p-3 border-l border-slate-200/80 dark:border-slate-800 text-center bg-amber-50/30 dark:bg-amber-950/20">
                      {typeof item.premium === 'boolean' ? (
                        item.premium ? (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mx-auto stroke-[2.5]" />
                        ) : (
                          <X className="w-4 h-4 text-slate-300 dark:text-slate-600 mx-auto" />
                        )
                      ) : (
                        <div className="leading-tight">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400 block">{item.premium}</span>
                          {item.premiumNote && (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                              {item.premiumNote}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-lg text-[11.5px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-brand-primary flex-shrink-0 mt-0.5" />
              <span>
                Tài khoản Premium được kích hoạt tự động theo <strong>Email</strong> và sở hữu vĩnh viễn trên mọi thiết bị.
              </span>
            </div>

            <div className="p-2.5 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 rounded-lg text-[11.5px] text-indigo-950 dark:text-indigo-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <svg className="w-4 h-4 text-indigo-600 dark:text-indigo-400 flex-shrink-0 fill-current" viewBox="0 0 24 24">
                  <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
                </svg>
                <span className="truncate">Nếu sau 24h chưa thấy kích hoạt, vui lòng nhắn hỗ trợ tại Discord:</span>
              </div>
              <a
                href="https://discord.gg/yXFRdG4kJq"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary text-[11px] py-1 px-2 text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 border-indigo-300 dark:border-indigo-700 flex items-center gap-1 flex-shrink-0"
              >
                <span>Vào Discord</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>

        {/* CỘT 2 (PHẢI): HƯỚNG DẪN NÂNG CẤP TRỰC TIẾP TRONG APP */}
        <div className="card-flat p-4 sm:p-5 space-y-4 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              2. Cách Nâng Cấp Premium
            </span>
            <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900">
              Không nhận STK
            </span>
          </div>

          {/* CẢNH BÁO QUAN TRỌNG: KHÔNG NHẬN STK */}
          <div className="p-3.5 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-1.5 text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-100">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0" />
              <span>Thông báo dừng nhận Donate qua STK</span>
            </div>
            <p className="leading-relaxed text-slate-700 dark:text-slate-300">
              Bản cập nhật vBook hiện tại (từ 1.1.2 trở đi) <strong>không nhận donate qua STK (ngân hàng)</strong> để lên Premium nữa. Mọi giao dịch nâng cấp hiện được tích hợp trực tiếp và an toàn bên trong ứng dụng.
            </p>
          </div>

          {/* HƯỚNG DẪN 3 BƯỚC NÂNG CẤP TRONG APP */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
              Các bước nâng cấp trong ứng dụng:
            </h3>

            <div className="space-y-2.5">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
                <div className="w-6 h-6 rounded-full bg-brand-primary text-white text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                  1
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-slate-100">Mở app vBook trên thiết bị</div>
                  <p className="text-slate-500 dark:text-slate-400">
                    Đảm bảo bạn đang sử dụng phiên bản mới nhất cài đặt từ Google Play hoặc App Store.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
                <div className="w-6 h-6 rounded-full bg-brand-primary text-white text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                  2
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-slate-100">Vào mục &quot;Cài đặt vBook&quot;</div>
                  <p className="text-slate-500 dark:text-slate-400">
                    Nhấn vào biểu tượng Cài đặt (nút thứ 4 ở thanh điều hướng dưới cùng của ứng dụng).
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800">
                <div className="w-6 h-6 rounded-full bg-brand-primary text-white text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                  3
                </div>
                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                  <div className="font-bold text-slate-900 dark:text-slate-100">Chọn Nâng cấp Premium</div>
                  <p className="text-slate-500 dark:text-slate-400">
                    Chọn gói mong muốn và xác nhận thanh toán trực tiếp qua Google Play hoặc Apple App Store.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* LỜI DẶN QUAN TRỌNG TỪ ADMIN */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl space-y-2 text-xs">
            <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <Info className="w-4 h-4 text-brand-primary flex-shrink-0" />
              <span>Lưu ý quan trọng:</span>
            </div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 list-disc list-inside text-[11.5px] leading-relaxed">
              <li>
                <strong>Bản hiện tại dùng tốt:</strong> KHÔNG cần làm gì.
              </li>
              <li>
                <strong>Muốn dùng bản mới:</strong> Tự sao lưu dữ liệu và tự chuyển đổi sang bản Store.
              </li>
              <li>
                <strong>Muốn nâng cấp Premium:</strong> Thực hiện theo 3 bước hướng dẫn ở trên.
              </li>
              <li>
                <strong>Lỡ Donate qua STK trước đây:</strong> Vui lòng liên hệ kênh Discord để được hỗ trợ kiểm tra.
              </li>
            </ul>
          </div>

          {/* NÚT ĐẾN TRANG TẢI APP */}
          <div className="pt-2">
            <Link
              to="/download"
              className="btn-primary w-full py-2.5 text-xs font-bold rounded-xl flex items-center justify-center gap-2 shadow-sm"
            >
              <span>Xem link tải ứng dụng chính thức</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
