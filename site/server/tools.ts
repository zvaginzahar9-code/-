import type Anthropic from '@anthropic-ai/sdk';
import { SECTIONS, VOLTAGES, type SectionId, type ServerEvent } from '../src/assistant/protocol.ts';
import { compareTowers, resolveTower, searchCatalog, suggest, toDetails, type SearchInput } from './catalog.ts';
import { findGoods, isAmbiguous, resolveGood, toGoodCard, toGoodDetails, type Good } from './products.ts';
import { normalizeSpoken } from './speech-norm.ts';
import { searchSite } from './site.ts';
import { browse, catalogContents } from './browse.ts';

/**
 * The assistant's tools. Each one is read-only against the catalogue or produces a
 * UI command for the visitor's own page; none can write data, call the network or
 * submit the request form. Inputs come from the model and are validated here.
 */

export interface ToolOutcome {
  /** what the model reads back */
  result: unknown;
  isError?: boolean;
  /** what the visitor's page receives */
  events?: ServerEvent[];
}

interface ToolSpec {
  definition: Anthropic.Tool;
  /** short status line shown while the tool runs */
  label: string;
  run(input: Record<string, unknown>): ToolOutcome;
}

const fail = (message: string, extra: Record<string, unknown> = {}): ToolOutcome => ({ result: { error: message, ...extra }, isError: true });

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const isNullish = (v: unknown) => v === null || v === undefined;

const nullable = (type: string, extra: Record<string, unknown> = {}) => ({ type: [type, 'null'], ...extra });
const object = (properties: Record<string, unknown>): Anthropic.Tool['input_schema'] => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** Resolves 2–3 distinct marks; reports the ones that are not in the catalogue. */
function resolveMany(input: unknown) {
  if (!Array.isArray(input) || input.length < 2 || input.length > 3) return { error: fail('Нужно от 2 до 3 марок опор.') };
  const found = [];
  const unknown: string[] = [];
  for (const ref of input) {
    const t = typeof ref === 'string' ? resolveTower(ref) : null;
    if (t) found.push(t);
    else unknown.push(String(ref).slice(0, 40));
  }
  if (unknown.length) {
    return { error: fail('Этих марок нет в каталоге.', { unknown, similar: Object.fromEntries(unknown.map(u => [u, suggest(u)])) }) };
  }
  const unique = [...new Map(found.map(t => [t.slug, t])).values()];
  if (unique.length < 2) return { error: fail('Для сравнения нужны разные опоры.') };
  return { towers: unique };
}

/** A product named by the model: the one product, or the candidates to ask the visitor about. */
function resolveRef(ref: string | null): { good: Good } | { error: ToolOutcome } {
  if (!ref) return { error: fail('Нужна марка изделия.') };
  const direct = resolveGood(ref);
  if (direct) return { good: direct };
  const m = findGoods(ref, { limit: 6 });
  if (m.length && !isAmbiguous(m)) return { good: m[0].good };
  if (!m.length) return { error: fail('Такого изделия в каталоге нет.', { asked: ref }) };
  return {
    error: fail('По этой марке несколько вариантов — спроси пользователя, какой нужен.', {
      asked: ref,
      candidates: m.map(x => ({ mark: x.good.mark, name: x.good.name, group: x.good.group, match: x.kind })),
    }),
  };
}

const UNITS = ['шт', 'компл', 'т', 'кг', 'м', 'п.м', 'м2', 'м3'] as const;
const unitOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const u = v.trim().toLowerCase().replace(/\.$/, '');
  if (/^(шт|штук|штуки|штука|pcs|pc|pieces|дана)$/.test(u)) return 'шт';
  if (/^(компл|комплект|комплекта|комплектов|set|sets)$/.test(u)) return 'компл';
  if (/^(т|тн|тонн|тонна|тонны|t|ton|tons|tonnes)$/.test(u)) return 'т';
  if (/^(кг|kg)$/.test(u)) return 'кг';
  if (/^(м|метр|метров|m|п\.?\s?м)$/.test(u)) return 'м';
  return (UNITS as readonly string[]).includes(u) ? u : null;
};

const SECTION_NAMES: Record<SectionId, string> = {
  top: 'начало страницы',
  production: 'Производство',
  catalog: 'Каталог опор',
  items: 'Изделия: мачты, молниеотводы, порталы, опоры контактной сети, узлы',
  experience: 'Опыт',
  request: 'Заявка на расчёт',
  contacts: 'Контакты',
};

const SHOWN = 'Эти данные уже показаны пользователю на экране карточками. Не перечисляй характеристики заново: ответь одним-двумя предложениями по сути вопроса.';
const UI_NOTE = 'Команда передана странице пользователя. Итог выполнения виден пользователю в интерфейсе.';

const specs: ToolSpec[] = [
  {
    label: 'Ищу изделие в каталоге',
    definition: {
      name: 'find_products',
      description:
        'Находит любые изделия сайта — опоры ЛЭП, мачты, молниеотводы, порталы ОРУ, опоры контактной сети, сваи, металлоконструкции 0,4–35 кВ (траверсы, оголовки, кронштейны и т. п.), железобетонные изделия — по марке или словам названия и показывает их пользователю карточками. Главный инструмент, когда пользователь называет или диктует товар: передавай его слова как есть, даже если марка искажена распознаванием речи («пэ эс сто десять пять вэ», «траверса тм пятьдесят шесть») — сопоставление марок делает сервер. Результат: items с полем match (exact — точная марка; family — марки названного семейства; fuzzy — похожая марка, возможна ошибка; words — совпадение по названию) и ambiguous: если true — не выбирай сам, спроси пользователя, какой вариант нужен.',
      input_schema: object({
        query: { type: 'string', description: 'Слова пользователя о товаре: марка и/или название, как сказано.' },
        kind: nullable('string', { enum: ['tower', 'item', null], description: 'tower — только опоры ЛЭП, item — только раздел «Изделия», null — всё.' }),
        limit: nullable('integer', { description: 'Сколько записей показать, 1–12. null — 6.' }),
      }),
    },
    run(input) {
      const query = str(input.query, 200);
      if (!query) return fail('Нужен текст запроса: марка или название изделия.');
      const kind = input.kind === 'tower' || input.kind === 'item' ? input.kind : null;
      const limit = num(input.limit, 1, 12) ?? 6;
      const all = findGoods(query, { kind, limit: 40 });
      const ambiguous = isAmbiguous(all);
      // a sure match is shown alone: the rest of its family would only crowd the answer
      const items = (ambiguous ? all : all.filter(m => m.kind === 'exact')).slice(0, limit);
      const cards = items.map(m => ({ ...toGoodCard(m.good), match: m.kind }));
      if (!items.length) {
        return { result: { total: 0, items: [], heard_as: normalizeSpoken(query), hint: 'Ничего не найдено. Скажи об этом и попроси уточнить марку (можно продиктовать по буквам) или назвать изделие словами.' }, events: [{ t: 'goods', items: [], total: 0, ambiguous: false }] };
      }
      return {
        result: {
          total: all.length,
          shown: items.length,
          ambiguous,
          heard_as: normalizeSpoken(query),
          items: cards.map(({ image, illustration, ...rest }) => rest),
          how_to_answer: ambiguous
            ? 'Карточки показаны. Вариантов несколько или марка распознана неточно: коротко назови варианты и спроси, какой нужен. Не выбирай сам.'
            : SHOWN,
        },
        events: [{ t: 'goods', items: cards, total: all.length, ambiguous }],
      };
    },
  },
  {
    label: 'Ищу в каталоге',
    definition: {
      name: 'search_catalog',
      description:
        'Подбирает опоры ЛЭП (только опоры, 112 марок) по характеристикам — классу напряжения, высоте, массе — и показывает карточками. Для поиска любого товара по марке или названию используй find_products. query сопоставляется с маркой опоры, маркой провода, номером типового проекта и текстом характеристик. Возвращает до limit записей и общее число подходящих (total).',
      input_schema: object({
        query: nullable('string', { description: 'Марка или её часть («П110», «У220-2»), марка провода («АС-150») либо номер типового проекта. null — без текстового условия.' }),
        voltage_kv: nullable('integer', { enum: [...VOLTAGES, null], description: 'Класс напряжения, кВ.' }),
        height_min_m: nullable('number', { description: 'Минимальная высота опоры H, м.' }),
        height_max_m: nullable('number', { description: 'Максимальная высота опоры H, м.' }),
        mass_max_kg: nullable('number', { description: 'Максимальная масса опоры с цинком, кг.' }),
        sort: nullable('string', { enum: ['height_asc', 'height_desc', 'mass_asc', 'mass_desc', null], description: 'Сортировка; null — по порядку каталога.' }),
        limit: nullable('integer', { description: 'Сколько записей вернуть, 1–12. null — 6.' }),
      }),
    },
    run(input) {
      const voltage = input.voltage_kv;
      if (!isNullish(voltage) && !VOLTAGES.includes(voltage as (typeof VOLTAGES)[number])) {
        return fail('В каталоге нет такого класса напряжения.', { available_kv: VOLTAGES });
      }
      const sort = input.sort;
      const sorts = ['height_asc', 'height_desc', 'mass_asc', 'mass_desc'];
      if (!isNullish(sort) && !sorts.includes(sort as string)) return fail('Неизвестная сортировка.');
      for (const key of ['height_min_m', 'height_max_m', 'mass_max_kg', 'limit'] as const) {
        if (!isNullish(input[key]) && num(input[key], 0, 1e6) === null) return fail(`Некорректное значение ${key}.`);
      }
      if (!isNullish(input.query) && (typeof input.query !== 'string' || input.query.length > 80)) return fail('Запрос слишком длинный или некорректный: нужна марка, провод или номер проекта.');
      const args: SearchInput = {
        query: str(input.query, 80),
        voltage_kv: (voltage as number | null) ?? null,
        height_min_m: num(input.height_min_m, 0, 1e6),
        height_max_m: num(input.height_max_m, 0, 1e6),
        mass_max_kg: num(input.mass_max_kg, 0, 1e6),
        sort: (sort as SearchInput['sort']) ?? null,
        limit: num(input.limit, 1, 12),
      };
      const { items, total } = searchCatalog(args);
      if (!total) {
        return { result: { total: 0, items: [], hint: 'Ничего не найдено. Сообщи об этом пользователю и предложи ослабить условия.' }, events: [{ t: 'products', items: [], total: 0 }] };
      }
      return { result: { total, shown: items.length, items: items.map(({ image, ...rest }) => rest), how_to_answer: SHOWN }, events: [{ t: 'products', items, total }] };
    },
  },
  {
    label: 'Открываю характеристики',
    definition: {
      name: 'get_product_details',
      description:
        'Возвращает полную таблицу характеристик одного изделия (опоры ЛЭП или любого изделия каталога) и показывает её пользователю карточкой. Вызывай перед тем, как называть характеристики конкретного изделия.',
      input_schema: object({ mark: { type: 'string', description: 'Марка изделия, например «П110-2» или «ТМ-56».' } }),
    },
    run(input) {
      const ref = str(input.mark, 80);
      const tower = ref ? resolveTower(ref) : null;
      if (tower) {
        const item = toDetails(tower);
        const { image, ...forModel } = item;
        return { result: { ...forModel, how_to_answer: SHOWN }, events: [{ t: 'details', item }] };
      }
      const r = resolveRef(ref);
      if ('error' in r) return r.error;
      const item = toGoodDetails(r.good);
      const { image, illustration, ...forModel } = item;
      return { result: { ...forModel, how_to_answer: SHOWN }, events: [{ t: 'good', item }] };
    },
  },
  {
    label: 'Сравниваю опоры',
    definition: {
      name: 'compare_towers',
      description:
        'Сравнивает 2–3 опоры по всем характеристикам каталога и показывает пользователю таблицу сравнения в чате. В values значение null означает, что характеристика в каталоге не указана.',
      input_schema: object({ marks: { type: 'array', items: { type: 'string' }, description: 'От 2 до 3 марок опор.' } }),
    },
    run(input) {
      const r = resolveMany(input.marks);
      if (r.error) return r.error;
      const { items, rows } = compareTowers(r.towers);
      return {
        result: { marks: items.map(i => i.mark), rows, notes: items.filter(i => i.note).map(i => ({ mark: i.mark, note: i.note })), how_to_answer: 'Таблица сравнения уже показана пользователю. Не пересказывай её: назови одним-двумя предложениями главные отличия.' },
        events: [{ t: 'compare', items, rows }],
      };
    },
  },
  {
    label: 'Открываю лист изделия',
    definition: {
      name: 'open_product_sheet',
      description:
        'Открывает на сайте лист изделия на весь экран: чертёж или изображение и таблицу характеристик. Работает для опор ЛЭП и для любых изделий каталога. Вызывай, когда пользователь просит открыть, показать чертёж или перейти к конкретному изделию.',
      input_schema: object({ mark: { type: 'string', description: 'Марка изделия.' } }),
    },
    run(input) {
      const ref = str(input.mark, 80);
      const t = ref ? resolveTower(ref) : null;
      if (t) return { result: { status: UI_NOTE, opening: t.mark }, events: [{ t: 'action', action: { kind: 'open_tower', slug: t.slug, mark: t.mark } }] };
      const r = resolveRef(ref);
      if ('error' in r) return { ...r.error, result: { ...(r.error.result as object), note: 'Лист не открыт.' } };
      const g = r.good;
      return { result: { status: UI_NOTE, opening: g.mark }, events: [{ t: 'action', action: { kind: 'open_item', slug: g.slug, mark: g.mark } }] };
    },
  },
  {
    label: 'Перехожу к разделу',
    definition: {
      name: 'go_to_section',
      description:
        'Прокручивает страницу к разделу сайта: production — производство и оборудование, catalog — линейка опор ЛЭП, items — изделия: прожекторные мачты, молниеотводы, порталы ОРУ, опоры контактной сети, детали свайных фундаментов, траверсы и другие металлоконструкции 0,4–35 кВ, experience — опыт партнёра по ВЛ в Казахстане, request — форма заявки на расчёт, contacts — адрес и телефон, top — начало страницы.',
      input_schema: object({ section: { type: 'string', enum: [...SECTIONS] } }),
    },
    run(input) {
      const section = input.section as SectionId;
      if (!SECTIONS.includes(section)) return fail('Такого раздела на сайте нет.', { available: SECTIONS });
      return { result: { status: UI_NOTE, section: SECTION_NAMES[section] }, events: [{ t: 'action', action: { kind: 'section', section } }] };
    },
  },
  {
    label: 'Открываю раздел каталога',
    definition: {
      name: 'browse_catalog',
      description:
        `Оглавление каталога: что есть в разделе или серии. Отвечая про ассортимент, всегда вызывай этот инструмент, даже если ответ виден в перечне ниже: только вызов с show_on_page: true открывает раздел у пользователя на странице. Возвращает число позиций, примеры марок, список марок серии с массой и высотой. Вызывай, когда спрашивают, что у вас есть, какой ассортимент, какие изделия бывают для чего-то («что есть для подстанции», «какие траверсы есть», «покажите молниеотводы»), — и когда просят открыть раздел каталога. С show_on_page: true страница сама открывает этот раздел на нужной вкладке и серии, пользователю не нужно искать. Для конкретной марки — find_products, для подбора опор по высоте и массе — search_catalog.\nКоды разделов и серий (в скобках — число позиций):\n${catalogContents}`,
      input_schema: object({
        section: nullable('string', { description: 'Код раздела или серии из списка: «portals», «hardware-1», «lineup-110». null — всё оглавление.' }),
        show_on_page: { type: 'boolean', description: 'true — открыть этот раздел на странице; false — только прочитать.' },
      }),
    },
    run(input) {
      if (!isNullish(input.section) && typeof input.section !== 'string') return fail('Нужен код раздела или серии.');
      const ref = typeof input.section === 'string' && input.section.trim() ? input.section.trim().slice(0, 80) : null;
      const found = browse(ref);
      if (!found) return fail('Такого раздела или серии в каталоге нет. Возьми код из списка в описании инструмента.', { asked: ref });
      const show = input.show_on_page === true;
      return {
        result: { ...found.result, ...(show ? { status: UI_NOTE } : {}), how_to_answer: 'Ответь коротко: что есть в разделе, 2–4 примера марок. Не перечисляй всё — полный список открыт на странице или его можно открыть.' },
        events: show ? [{ t: 'action', action: found.action }] : [],
      };
    },
  },
  {
    label: 'Ищу на сайте',
    definition: {
      name: 'search_site',
      description:
        'Ищет по тексту страниц сайта: о компании, партнёрах-основателях, производстве и оборудовании, цинковании, продукции и услугах (КМД, техподдержка, доставка), преимуществах (сроки, качество, сертификаты, цена), опыте по ВЛ, заявке, контактах и реквизитах. Возвращает найденные фрагменты текста с разделом. Если show_on_page — true, страница прокручивается к лучшему фрагменту и подсвечивает его, чтобы пользователь сам увидел ответ на сайте. Для изделий и марок не используй — для них find_products.',
      input_schema: object({
        query: { type: 'string', description: 'Ключевые слова по-русски, даже если пользователь пишет на другом языке: «горячее цинкование ГОСТ», «адрес», «оборудование резка», «сертификаты».' },
        show_on_page: { type: 'boolean', description: 'true — показать найденное место на странице; false — только прочитать текст.' },
      }),
    },
    run(input) {
      const query = str(input.query, 200);
      if (!query) return fail('Нужны ключевые слова для поиска по сайту.');
      const hits = searchSite(query, 4);
      if (!hits.length) {
        return { result: { found: 0, hint: 'На сайте об этом не сказано. Скажи пользователю, что этих сведений на сайте нет, и предложи позвонить или оставить заявку на расчёт.' } };
      }
      const [best] = hits;
      const show = input.show_on_page === true;
      return {
        result: {
          found: hits.length,
          parts: hits.map(h => ({ section: h.part.section, heading: h.part.heading, text: h.part.text })),
          ...(show ? { shown_on_page: best.inText ? `${best.part.section}: ${best.part.heading}` : best.part.section, status: UI_NOTE } : {}),
          how_to_answer: 'Отвечай только по найденному тексту, коротко, своими словами. Если в тексте ответа на вопрос нет — так и скажи.',
        },
        // a block that holds the query's words is marked itself; a match by its section shows the section
        events: show ? [{ t: 'action', action: { kind: 'spot', anchor: best.part.anchor, sel: best.inText ? best.part.sel : null, n: best.inText ? best.part.n : 0, label: best.inText ? best.part.heading : best.part.section } }] : [],
      };
    },
  },
  {
    label: 'Настраиваю каталог',
    definition: {
      name: 'filter_catalog',
      description:
        'Переходит к каталогу на странице сайта и применяет его фильтры: класс напряжения, поиск по марке, вид «линейка» или «таблица». Вызывай только когда пользователь прямо просит открыть, показать или отфильтровать сам каталог на странице. На просьбы найти, подобрать или показать опоры отвечай через search_catalog — он показывает карточки в чате. Поиск в каталоге сайта работает только по марке.',
      input_schema: object({
        voltage_kv: nullable('integer', { enum: [...VOLTAGES, null], description: 'null — все классы.' }),
        mark_query: nullable('string', { description: 'Часть марки; null — без поиска.' }),
        view: nullable('string', { enum: ['line', 'table', null], description: 'null — не менять вид.' }),
      }),
    },
    run(input) {
      const kv = input.voltage_kv;
      if (!isNullish(kv) && !VOLTAGES.includes(kv as (typeof VOLTAGES)[number])) return fail('В каталоге нет такого класса напряжения.', { available_kv: VOLTAGES });
      const view = input.view;
      if (!isNullish(view) && view !== 'line' && view !== 'table') return fail('Неизвестный вид каталога.');
      if (!isNullish(input.mark_query) && typeof input.mark_query !== 'string') return fail('Некорректный запрос.');
      const query = str(input.mark_query, 40);
      const matching = searchCatalog({ query: null, voltage_kv: (kv as number | null) ?? null, height_min_m: null, height_max_m: null, mass_max_kg: null, sort: null, limit: 1 }).total;
      return {
        result: { status: UI_NOTE, towers_in_voltage_class: matching },
        events: [{ t: 'action', action: { kind: 'filter', kv: (kv as number | null) ?? null, query, view: (view as 'line' | 'table' | null) ?? null } }],
      };
    },
  },
  {
    label: 'Открываю сравнение',
    definition: {
      name: 'open_comparison',
      description:
        'Открывает на сайте полноэкранное сравнение 2–3 опор: силуэты в общем масштабе и таблица различий. Вызывай, когда пользователь просит открыть сравнение на странице; для сравнения прямо в чате используй compare_towers.',
      input_schema: object({ marks: { type: 'array', items: { type: 'string' }, description: 'От 2 до 3 марок опор.' } }),
    },
    run(input) {
      const r = resolveMany(input.marks);
      if (r.error) return r.error;
      const marks = r.towers.map(t => t.mark);
      return { result: { status: UI_NOTE, comparing: marks }, events: [{ t: 'action', action: { kind: 'compare', slugs: r.towers.map(t => t.slug), marks } }] };
    },
  },
  {
    label: 'Готовлю черновик заявки',
    definition: {
      name: 'prepare_inquiry',
      description:
        'Показывает пользователю черновик заявки на расчёт: позиции каталога (опоры и любые изделия) с количеством и единицей, и комментарий. Ничего не отправляет: пользователь сам переносит черновик в форму на сайте, вписывает контакты и отправляет. Вызывай, когда пользователь хочет запросить расчёт, коммерческое предложение или назвал, что ему нужно, с количеством. Список передавай целиком одним вызовом, без предварительного find_products: инструмент сам найдёт марки. Марки — как их назвал пользователь. Ясные позиции сразу попадут в черновик; неоднозначные и ненайденные инструмент вернёт с вариантами — спроси про них.',
      input_schema: object({
        items: {
          type: 'array',
          description: 'Позиции. Может быть пустым, если пользователь ещё не выбрал изделия.',
          items: object({
            mark: { type: 'string', description: 'Марка изделия, как сказал пользователь.' },
            quantity: nullable('number', { description: 'Количество — только если пользователь сам назвал число; иначе null. Не подставляй 1.' }),
            unit: nullable('string', { description: 'Единица со слов пользователя: шт, компл, т, кг, м. null — не называлась.' }),
          }),
        },
        note: nullable('string', { description: 'Комментарий со слов пользователя: объект, регион, класс ВЛ, сроки. Без личных данных.' }),
      }),
    },
    run(input) {
      if (!Array.isArray(input.items) || input.items.length > 60) return fail('В заявке может быть до 60 позиций.');
      const items = [];
      const unknown: string[] = [];
      const unclear: Record<string, unknown> = {};
      /** the positions left out, with what the visitor said of them: they go to the draft's comment */
      const left: { mark: string; qty: string; why: 'choose' | 'missing' }[] = [];
      const qtyText = (q: unknown, u: unknown) => (typeof q === 'number' && Number.isFinite(q) ? ` — ${q} ${unitOf(u) ?? 'шт'}` : '');
      for (const raw of input.items as Record<string, unknown>[]) {
        const ref = str(raw?.mark, 80);
        const r = resolveRef(ref);
        if ('error' in r) {
          const res = r.error.result as { candidates?: unknown };
          if (res.candidates) unclear[String(ref)] = res.candidates;
          else unknown.push(String(raw?.mark).slice(0, 80));
          left.push({ mark: String(ref ?? raw?.mark ?? '').slice(0, 80), qty: qtyText(raw?.quantity, raw?.unit), why: res.candidates ? 'choose' : 'missing' });
          continue;
        }
        const g = r.good;
        const q = raw.quantity;
        const unit = unitOf(raw.unit);
        // pieces and sets are whole; tonnes, kilograms and metres may be fractional
        const whole = unit === null || unit === 'шт' || unit === 'компл';
        if (!isNullish(q) && (num(q, whole ? 1 : 0.001, 1_000_000) === null || (whole && !Number.isInteger(q)))) return fail(`Некорректное количество для ${g.mark}.`);
        items.push({ slug: g.slug, mark: g.mark, name: g.name, quantity: (q as number | null) ?? null, unit });
      }
      const pending = {
        ...(unknown.length ? { not_found: unknown } : {}),
        ...(Object.keys(unclear).length ? { choose_one: unclear } : {}),
      };
      // nothing certain to put in a draft: ask first
      if (left.length && !items.length) return fail('Черновик не создан: позиции не найдены или неоднозначны. Спроси пользователя и вызови снова.', pending);
      if (!isNullish(input.note) && typeof input.note !== 'string') return fail('Некорректный комментарий.');
      const said = typeof input.note === 'string' ? input.note.trim().slice(0, 600) || null : null;
      // the positions still open stay in the draft as a line of its comment, so none is lost if the
      // visitor moves the draft into the form before answering
      const open = [
        left.some(l => l.why === 'choose') ? `Уточнить исполнение: ${left.filter(l => l.why === 'choose').map(l => `${l.mark}${l.qty}`).join('; ')}.` : '',
        left.some(l => l.why === 'missing') ? `Нет в каталоге сайта: ${left.filter(l => l.why === 'missing').map(l => `${l.mark}${l.qty}`).join('; ')}.` : '',
      ].filter(Boolean).join(' ');
      const note = [said, open].filter(Boolean).join('\n') || null;
      if (!items.length && !note) return fail('Черновик пуст: нужна хотя бы одна позиция или комментарий.');
      return {
        result: {
          status: 'Черновик показан пользователю. В форму он попадёт только после нажатия «Перенести в форму»; заявку отправляет сам пользователь.',
          items: items.map(({ mark, quantity, unit }) => ({ mark, quantity, unit })),
          note,
          ...(left.length
            ? {
                ...pending,
                how_to_answer: 'Черновик показан с найденными позициями; неясные записаны в его комментарий. Коротко спроси про каждую неясную позицию (назови варианты). Когда пользователь ответит — вызови prepare_inquiry снова со всеми позициями.',
              }
            : { how_to_answer: 'Если количество надиктовано голосом — коротко повтори позиции с количеством, чтобы пользователь проверил.' }),
        },
        events: [{ t: 'inquiry', draft: { items, note } }],
      };
    },
  },
];

const byName = new Map(specs.map(s => [s.definition.name, s]));

export const toolDefinitions: Anthropic.Tool[] = specs.map(s => s.definition);
export const toolLabel = (name: string) => byName.get(name)?.label ?? 'Обрабатываю запрос';

/** The longest message still read as "naming a product" for the instant answer; longer ones are lists or questions. */
const INSTANT_MAX_CHARS = 160;

/**
 * The instant answer: when the visitor's message names a catalogue mark, the server finds it
 * before the model is asked, so the cards appear at once instead of after the model's first round.
 * Only sure matches qualify — the exact mark or a whole named family. A near spelling or a match by
 * words is left to the model, which may ask what was meant.
 */
export function instantGoods(text: string): { input: Record<string, unknown>; outcome: ToolOutcome } | null {
  const query = text.trim();
  if (!query || query.length > INSTANT_MAX_CHARS) return null;
  const input = { query, kind: null, limit: null };
  const outcome = runTool('find_products', input);
  const items = (outcome.result as { items?: { match: string }[] } | null)?.items;
  if (outcome.isError || !items?.length || !items.every(i => i.match === 'exact' || i.match === 'family')) return null;
  return { input, outcome };
}

/** Runs one tool call. Never throws: failures come back as an error result for the model. */
export function runTool(name: string, input: unknown): ToolOutcome {
  const spec = byName.get(name);
  if (!spec) return fail('Такого инструмента нет.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('Аргументы инструмента должны быть объектом.');
  try {
    return spec.run(input as Record<string, unknown>);
  } catch (e) {
    console.error(JSON.stringify({ evt: 'assistant_tool_error', tool: name, name: e instanceof Error ? e.name : 'unknown' }));
    return fail('Инструмент не сработал. Сообщи пользователю, что данные сейчас недоступны.');
  }
}
