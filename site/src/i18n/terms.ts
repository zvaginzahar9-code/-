/**
 * Product words in English and Kazakh, with the Russian words the catalogue uses for them.
 * The catalogue exists only in Russian: a visitor who writes «crossarm» or «найзағай қағар»
 * is searching for «траверса» or «молниеотвод». The search swaps such words for Russian ones
 * before it matches names; marks are left untouched.
 *
 * Longer phrases go first: «floodlight mast» must win over «mast».
 */
const TERMS: [string, string[]][] = [
  // phrases
  ['прожекторная мачта', ['floodlight mast', 'flood light mast', 'floodlighting mast', 'lighting mast', 'high mast', 'прожекторлық мачта', 'прожекторлық діңгек', 'прожектор мачтасы']],
  ['молниеотвод', ['lightning rod', 'lightning rods', 'lightning conductor', 'lightning conductors', 'lightning protection', 'lightning mast', 'air terminal', 'найзағай қағар', 'найзағайқағар', 'найзағайдан қорғау', 'найзагай кагар']],
  ['анкерно-угловая опора', ['anchor angle', 'angle tension', 'dead end', 'dead-end', 'анкерлік-бұрыштық', 'анкерлік бұрыштық']],
  ['промежуточная опора', ['suspension tower', 'suspension pole', 'tangent tower', 'intermediate tower', 'intermediate pole', 'аралық тірек', 'аралық тіреу', 'аралык тирек']],
  ['консольная опора контактной сети', ['catenary pole', 'catenary mast', 'catenary support', 'overhead contact line', 'contact line', 'cantilever pole', 'түйіспелі желі', 'түйіспелі желінің тірегі', 'контакт желісі']],
  ['опора сотовой связи', ['cell tower', 'cellular tower', 'telecom tower', 'mobile tower', 'communication tower', 'ұялы байланыс', 'байланыс мұнарасы', 'байланыс тірегі']],
  ['опора радиорелейной связи', ['radio relay', 'microwave tower', 'радиорелелік']],
  ['опора двойного назначения', ['dual purpose', 'dual-purpose', 'қос мақсатты', 'екі мақсатты']],
  ['антенная мачта', ['antenna mast', 'antenna tower', 'antenna pole', 'антенналық мачта', 'антенналық тірек', 'антенна мачтасы']],
  ['свайный фундамент', ['pile foundation', 'pile foundations', 'қадалы іргетас']],
  ['ростверк', ['pile cap', 'pile caps', 'grillage', 'ростверктер']],
  ['наголовник', ['pile head', 'pile helmet', 'pile cushion']],
  ['опорная плита', ['base plate', 'base plates', 'anchor plate', 'anchor plates', 'foundation plate', 'тірек плитасы', 'тірек тақтасы']],
  ['узел крепления укоса', ['brace fastening', 'strut fastening', 'brace bracket', 'strut bracket']],
  ['стойка жесткой поперечины', ['rigid cross-span', 'rigid crossbeam', 'portal post']],
  ['железобетонная опора', ['reinforced concrete', 'concrete pole', 'concrete tower', 'темірбетон тірек', 'темірбетонды тірек']],
  ['опора ЛЭП', ['power line tower', 'power line pole', 'transmission tower', 'transmission line tower', 'transmission pole', 'electricity pylon', 'power pylon', 'pylon', 'pylons', 'ЭБЖ тірегі', 'ЭБЖ тіректері', 'электр беру желісі', 'электр желісі тірегі']],
  ['ЛЭП', ['power line', 'power lines', 'transmission line', 'transmission lines', 'overhead line', 'overhead lines', 'ЭБЖ']],
  ['металлоконструкции', ['steel structures', 'steel structure', 'metal structures', 'steelwork', 'металл конструкциялар', 'металл конструкциялары']],
  ['многогранная опора', ['polygonal pole', 'polygonal tower', 'multifaceted pole', 'tubular pole', 'көпқырлы тірек']],
  // single words
  ['траверса', ['crossarm', 'crossarms', 'cross-arm', 'cross-arms', 'cross arm', 'cross arms', 'traverse', 'traverses', 'траверсалар']],
  ['мачта', ['mast', 'masts', 'мачталар', 'діңгек', 'діңгектер']],
  ['портал', ['portal', 'portals', 'gantry', 'gantries', 'порталдар']],
  ['оголовок', ['pole top', 'pole-top', 'top bracket', 'pole cap', 'head piece', 'headpiece']],
  ['кронштейн', ['bracket', 'brackets', 'кронштейндер']],
  ['хомут', ['clamp', 'clamps', 'collar', 'collars', 'u-bolt', 'u-bolts', 'қамыт', 'қамыттар']],
  ['оттяжка', ['guy wire', 'guy wires', 'guy', 'guys', 'stay', 'stays', 'тартпа', 'тартпалар']],
  ['стяжка', ['tie rod', 'tie rods', 'tie', 'ties', 'turnbuckle', 'тартқыш']],
  ['накладка', ['splice plate', 'cover plate', 'overlay', 'overlays', 'төсем', 'жапсырма']],
  ['надставка', ['extension', 'extensions', 'extension piece', 'ұзартқыш']],
  ['крюк', ['hook', 'hooks', 'ілмек', 'ілгек']],
  ['балка', ['beam', 'beams', 'girder', 'girders', 'арқалық', 'арқалықтар']],
  ['стойка', ['post', 'posts', 'column', 'columns', 'бағана', 'тіреуіш']],
  ['плита', ['plate', 'plates', 'slab', 'slabs', 'тақта', 'плиталар']],
  ['фундамент', ['foundation', 'foundations', 'footing', 'footings', 'іргетас', 'іргетастар']],
  ['промежуточная', ['intermediate', 'suspension', 'tangent', 'аралық']],
  ['анкерная', ['anchor', 'tension', 'анкерлік']],
  ['угловая', ['angle', 'corner', 'бұрыштық']],
  ['унифицированная', ['unified', 'standardised', 'standardized', 'біріздендірілген']],
  ['многогранная', ['polygonal', 'multifaceted', 'multi-faceted', 'көпқырлы']],
  ['телескопическая', ['telescopic', 'telescoping', 'телескопиялық']],
  ['алюминиевая', ['aluminium', 'aluminum', 'алюминий']],
  ['стальная', ['steel', 'болат']],
  ['оцинкованная', ['galvanized', 'galvanised', 'zinc-coated', 'мырышталған']],
  ['фермная', ['lattice', 'truss', 'фермалық']],
  ['консольная', ['cantilever', 'консольды', 'консольдық']],
  ['антенная', ['antenna', 'антенналық']],
  ['подстанция', ['substation', 'substations', 'қосалқы станция']],
  ['опора', ['tower', 'towers', 'pole', 'poles', 'support', 'supports', 'тірек', 'тіректер', 'тіреу', 'тирек']],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// every foreign phrase, longest first, each with the Russian words it stands for
const PHRASES = TERMS.flatMap(([ru, foreign]) => foreign.map(f => [f.toLowerCase(), ru] as const)).sort((a, b) => b[0].length - a[0].length);
const PATTERN = new RegExp(`(?<![\\p{L}\\d])(${PHRASES.map(([f]) => escape(f).replace(/[ -]/g, '[\\s-]+')).join('|')})(?![\\p{L}\\d])`, 'giu');
const RU = new Map(PHRASES.map(([f, ru]) => [f.replace(/[\s-]+/g, ' '), ru]));

/**
 * The text with English and Kazakh product words replaced by the catalogue's Russian ones.
 * Marks, numbers and Russian words stay as they are.
 */
export function toRussianTerms(text: string): string {
  return text.replace(PATTERN, m => RU.get(m.toLowerCase().replace(/[\s-]+/g, ' ')) ?? m);
}
