/**
 * تنظیمات اصلی وب‌اپلیکیشن اتاق جلسه صوتی
 *
 * راهنما:
 * ۱. پس از انتشار فایل gas/Code.gs به عنوان Web App در Google Apps Script،
 *    آدرس URL آن را در فیلد GAS_WEB_APP_URL قرار دهید.
 * ۲. اگر GAS_WEB_APP_URL خالی بماند، برنامه به صورت خودکار در حالت آزمایشی (DEMO_MODE)
 *    با استفاده از localStorage اجرا می‌شود.
 */
window.APP_CONFIG = {
  // آدرس Web App منتشرشده در Google Apps Script (مثلاً: 'https://script.google.com/macros/s/.../exec')
  GAS_WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbym9Ko0Gg16QnkaabuAS-UMBhgXVXUxAXNoYTihKtrEp6pomx_4fwlKAmrRpB6jFESu/exec',

  // بازه زمانی دریافت وضعیت جدید اتاق و ارسال Heartbeat (بر حسب میلی‌ثانیه)
  POLL_INTERVAL_MS: 3000,

  // حداکثر زمان غیرفعال بودن کاربر پیش از حذف خودکار از لیست آنلاین‌ها (هماهنگ با بک‌اند)
  HEARTBEAT_TIMEOUT_MS: 30000,

  // حداکثر طول مجاز پیام متنی
  MAX_MESSAGE_LENGTH: 500,

  // تنظیمات WebRTC (ICE / STUN / TURN) برای استفاده در مرحله دوم (بخش صوتی زنده)
  RTC_CONFIG: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
      // برای محیط‌های دارای فایروال سخت‌گیرانه، سرور TURN خود را اینجا اضافه کنید:
      // {
      //   urls: 'turn:your-turn-server.example.com:3478',
      //   username: 'your-username',
      //   credential: 'your-password'
      // }
    ],
    iceCandidatePoolSize: 4
  }
};
