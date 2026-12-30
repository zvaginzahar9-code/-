// Runs before the page is drawn (index.html): in Kazakh or English the Russian text stays hidden
// until src/i18n has swapped it, and the document says its language from the start.
(function () {
  var l = new URLSearchParams(location.search).get('lang');
  try { l = l || localStorage.getItem('lang'); } catch (e) {}
  if (l === 'kk' || l === 'en') {
    var h = document.documentElement;
    h.lang = l;
    h.classList.add('i18n-wait');
    setTimeout(function () { h.classList.remove('i18n-wait'); }, 4000);
  }
})();
