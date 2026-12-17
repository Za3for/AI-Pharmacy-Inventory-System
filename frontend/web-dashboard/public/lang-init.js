try {
  var savedLang = localStorage.getItem('pharmacy_lang');
  if (savedLang === 'ar') {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
  }
} catch {
  // Ignore storage access errors in restricted/private contexts
}
