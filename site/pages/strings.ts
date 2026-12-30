/**
 * Text of the product pages that the main page does not have. Everything the pages share with the
 * page and the catalogue (labels of the figures, captions of the drawings, the address) is taken
 * from src/i18n/ui.<lang>.json and public/i18n/data.<lang>.json, so one phrase is translated once.
 */
export const PAGE_TEXT: Record<string, { kk: string; en: string }> = {
  'Главная': { kk: 'Басты бет', en: 'Home' },
  'Каталог': { kk: 'Каталог', en: 'Catalogue' },
  'Весь каталог': { kk: 'Толық каталог', en: 'Full catalogue' },
  'Стальные опоры ВЛ': { kk: 'ӘЖ болат тіректері', en: 'Steel OHL towers' },
  'Опоры ВЛ {kv} кВ': { kk: '{kv} кВ ӘЖ тіректері', en: '{kv} kV OHL towers' },
  'Другие опоры {kv} кВ': { kk: '{kv} кВ басқа тіректер', en: 'Other {kv} kV towers' },
  'Другие изделия серии': { kk: 'Сериядағы басқа бұйымдар', en: 'Other products in the series' },
  'Характеристики': { kk: 'Сипаттамалары', en: 'Specifications' },
  'Состав и размеры': { kk: 'Құрамы мен өлшемдері', en: 'Composition and dimensions' },
  'Посмотреть в интерактивном каталоге': { kk: 'Интерактивті каталогта қарау', en: 'View in the interactive catalogue' },
  'Предыдущая': { kk: 'Алдыңғы', en: 'Previous' },
  'Следующая': { kk: 'Келесі', en: 'Next' },
  'Цена и сроки — по запросу: рассчитаем поставку под ваш объект.': {
    kk: 'Бағасы мен мерзімі сұраныс бойынша: нысаныңызға жеткізуді есептейміз.',
    en: 'Price and lead time on request: we will calculate the supply for your project.',
  },
  'высота {v} м': { kk: 'биіктігі {v} м', en: 'height {v} m' },
  'масса {v} кг': { kk: 'массасы {v} кг', en: 'weight {v} kg' },
  'типовой проект {v}': { kk: 'үлгілік жоба {v}', en: 'standard design {v}' },
  'чертёж {v}': { kk: 'сызба {v}', en: 'drawing {v}' },
  'Изготовление и поставка — ТОО «Энергоконструкция», Караганда. Цена по запросу.': {
    kk: 'Дайындау және жеткізу: «Энергоконструкция» ЖШС, Қарағанды. Бағасы сұраныс бойынша.',
    en: 'Manufactured and supplied by Energokonstruktsiya LLP, Karaganda. Price on request.',
  },
  'Каталог опор ЛЭП и металлоконструкций — {n} изделий': {
    kk: 'ЭБЖ тіректері мен металл конструкциялар каталогы: {n} бұйым',
    en: 'Catalogue of transmission towers and steel structures: {n} products',
  },
  'Полный список: {towers} стальных опор ВЛ 35–500 кВ и {items} изделий — прожекторные мачты, молниеотводы, порталы ОРУ, металлоконструкции 0,4–35 кВ. У каждого своя страница с чертежом и характеристиками.': {
    kk: 'Толық тізім: 35–500 кВ ӘЖ-нің {towers} болат тірегі және {items} бұйым: прожектор мачталары, найзағайқағарлар, ТАҚ порталдары, 0,4–35 кВ металл конструкциялар. Әрқайсысының сызбасы мен сипаттамалары бар өз беті бар.',
    en: 'Full list: {towers} steel OHL towers 35–500 kV and {items} products: floodlight masts, lightning rods, switchyard portals, 0.4–35 kV steelwork. Each has its own page with a drawing and specifications.',
  },
  'Директор': { kk: 'Директор', en: 'Director' },
  'БИН': { kk: 'БСН', en: 'BIN' },
  'Язык страницы': { kk: 'Беттің тілі', en: 'Page language' },
  'Входит в группу компаний ELTO': { kk: 'ELTO компаниялар тобына кіреді', en: 'Part of the ELTO group of companies' },
};
