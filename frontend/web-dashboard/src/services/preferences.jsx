import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const TRANSLATIONS = {
  en: {
    brand: 'Pharmacy',
    brandSubtitle: 'AI Multi-Branch Inventory System',
    skipIntro: 'Continue',
    introTagline: 'Intelligent Supply, Zero Waste',
    setupTitle: 'First-Time Admin Setup',
    setupSubtitle: 'Create the initial System Administrator account to unlock full control.',
    setupSecret: 'Setup Secret',
    fullName: 'Full Name',
    email: 'Email Address',
    password: 'Password',
    createAdminBtn: 'Create Admin & Enter',
    switchToLogin: 'Already have a branch account? Sign in',
    switchToSetup: 'First time? Set up System Admin',
    signInTitle: 'Sign In',
    signInSubtitle: 'Access your pharmacy branch or central dashboard',
    signInBtn: 'Sign In',
    signingIn: 'Signing in...',
    settingUp: 'Creating admin...',
    darkMode: 'Dark Mode',
    lightMode: 'Light Mode',
    arabic: 'العربية',
    english: 'EN',
    mainMenu: 'MAIN MENU',
    operations: 'OPERATIONS',
    insights: 'INSIGHTS',
    adminSection: 'ADMINISTRATION',
    dashboard: 'Dashboard',
    inventory: 'Inventory',
    medicines: 'Medicines',
    branches: 'Branches',
    alerts: 'Alerts',
    transfersOrders: 'Transfers & Orders',
    recommendations: 'Recommendations',
    reports: 'Reports',
    salesAnalytics: 'Sales Analytics',
    assistant: 'AI Assistant',
    users: 'Users & Roles',
    aiMonitoring: 'AI Agents Monitoring Center',
    changePassword: 'Change Password',
    logout: 'Sign Out',
    searchPlaceholder: 'Search medicines or batches...',
    currentPassword: 'Current Password',
    newPassword: 'New Password',
    confirmPassword: 'Confirm New Password',
    savePassword: 'Update Password',
    passwordUpdated: 'Password updated and encrypted in database.',
    cancel: 'Cancel',
    createUser: 'Create User',
    role: 'Role',
    branch: 'Branch',
    centralAllBranches: 'Central (All Branches)',
    status: 'Status',
    actions: 'Actions',
    approve: 'Approve',
    reject: 'Reject',
    activate: 'Activate',
    deactivate: 'Deactivate',
    askPlaceholder: 'Ask in Arabic or English about stock, alerts, or batches...',
    send: 'Send',
    thinking: 'Analyzing...',
    selectBranch: 'Target Branch',
    existingBranchMode: 'Assign to Existing Branch',
    newBranchMode: 'Create New Branch + User',
    branchName: 'New Branch Name',
    branchCode: 'Branch Code',
    branchAddress: 'Branch Address',
    branchPhone: 'Branch Phone',
  },
  ar: {
    brand: 'صيدليتي الذكية',
    brandSubtitle: 'نظام إدارة مخزون الفروع بالذكاء الاصطناعي',
    skipIntro: 'تخطي للدخول',
    introTagline: 'إدارة ذكية للمخزون، صفر هدر',
    setupTitle: 'إعداد مدير النظام لأول مرة',
    setupSubtitle: 'أنشئ حساب مدير النظام الرئيسي (System Admin) للحصول على التحكم الكامل.',
    setupSecret: 'مفتاح الإعداد السري (Setup Secret)',
    fullName: 'الاسم الكامل',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    createAdminBtn: 'إنشاء حساب الأدمن والدخول',
    switchToLogin: 'لديك حساب فرع بالفعل؟ تسجيل الدخول',
    switchToSetup: 'أول مرة؟ إعداد حساب الأدمن',
    signInTitle: 'تسجيل الدخول',
    signInSubtitle: 'ادخل إلى لوحة تحكم الفرع أو الإدارة المركزية',
    signInBtn: 'دخول',
    signingIn: 'جاري تسجيل الدخول...',
    settingUp: 'جاري إنشاء الحساب...',
    darkMode: 'الوضع الداكن',
    lightMode: 'الوضع الفاتح',
    arabic: 'العربية',
    english: 'EN',
    mainMenu: 'القائمة الرئيسية',
    operations: 'العمليات',
    insights: 'التقارير والذكاء',
    adminSection: 'الإدارة',
    dashboard: 'لوحة التحكم',
    inventory: 'المخزون',
    medicines: 'الأدوية',
    branches: 'الفروع',
    alerts: 'التنبيهات',
    transfersOrders: 'التحويلات والطلبات',
    recommendations: 'توصيات الذكاء الاصطناعي',
    reports: 'التقارير',
    salesAnalytics: 'تحليل المبيعات',
    assistant: 'المساعد الذكي',
    users: 'المستخدمون والصلاحيات',
    aiMonitoring: 'مركز مراقبة الوكلاء',
    changePassword: 'تغيير كلمة المرور',
    logout: 'تسجيل الخروج',
    searchPlaceholder: 'ابحث عن دواء أو تشغيلة...',
    currentPassword: 'كلمة المرور الحالية',
    newPassword: 'كلمة المرور الجديدة',
    confirmPassword: 'تأكيد كلمة المرور الجديدة',
    savePassword: 'حفظ كلمة المرور',
    passwordUpdated: 'تم تحديث كلمة المرور وتشفيرها في قاعدة البيانات.',
    cancel: 'إلغاء',
    createUser: 'إضافة مستخدم',
    role: 'الصلاحية',
    branch: 'الفرع',
    centralAllBranches: 'مركزي (كل الفروع)',
    status: 'الحالة',
    actions: 'الإجراءات',
    approve: 'موافقة',
    reject: 'رفض',
    activate: 'تفعيل',
    deactivate: 'تعطيل',
    askPlaceholder: 'اسأل بالعربي أو الإنجليزي عن المخزون أو النواقص أو التشغيلات...',
    send: 'إرسال',
    thinking: 'جاري التحليل...',
    selectBranch: 'الفرع المستهدف',
    existingBranchMode: 'تعيين لفرع موجود',
    newBranchMode: 'إنشاء فرع جديد + مستخدم',
    branchName: 'اسم الفرع الجديد',
    branchCode: 'كود الفرع',
    branchAddress: 'عنوان الفرع',
    branchPhone: 'هاتف الفرع',
  },
};

const PreferencesContext = createContext(null);

const getSystemScheme = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

export function PreferencesProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem('pharmacy_lang') === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });

  const [schemeOverride, setSchemeOverride] = useState(() => {
    try {
      const saved = localStorage.getItem('color-scheme');
      return saved === 'light' || saved === 'dark' ? saved : null;
    } catch {
      return null;
    }
  });

  const [systemScheme, setSystemScheme] = useState(getSystemScheme);

  const [uiTheme, setUiThemeState] = useState(() => {
    try {
      const saved = localStorage.getItem('pharmacy_ui_theme');
      if (saved === 'light') return 'pink';
      return saved === 'pink' || saved === 'dark' || saved === 'blue' || saved === 'glass' ? saved : 'glass';
    } catch {
      return 'glass';
    }
  });

  const setUiTheme = (next) => {
    const valid = next === 'pink' || next === 'dark' || next === 'blue' ? next : 'glass';
    setUiThemeState(valid);
    try {
      localStorage.setItem('pharmacy_ui_theme', valid);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme;
    document.documentElement.style.colorScheme = 'dark';
  }, [uiTheme]);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = (e) => setSystemScheme(e.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === 'color-scheme') {
        setSchemeOverride(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : null);
      }
      if (e.key === 'pharmacy_lang') {
        setLang(e.newValue === 'ar' ? 'ar' : 'en');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = schemeOverride ?? 'light dark';
    }
  }, [schemeOverride]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('pharmacy_lang', lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const resolvedTheme = schemeOverride ?? systemScheme;

  const toggleTheme = () => {
    const target = resolvedTheme === 'dark' ? 'light' : 'dark';
    const nextOverride = target === systemScheme ? null : target;
    setSchemeOverride(nextOverride);
    try {
      if (nextOverride === null) localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', nextOverride);
    } catch {
      // ignore
    }
  };

  const toggleLang = () => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'));

  const value = useMemo(
    () => ({
      lang,
      isRtl: lang === 'ar',
      setLang,
      toggleLang,
      resolvedTheme,
      isDark: resolvedTheme === 'dark',
      toggleTheme,
      uiTheme,
      setUiTheme,
      t: (key) => TRANSLATIONS[lang]?.[key] ?? TRANSLATIONS.en[key] ?? key,
      tr: (en, ar) => (lang === 'ar' ? ar : en),
    }),
    [lang, resolvedTheme, systemScheme, uiTheme],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
