import { $ } from '../core/env';

/**
 * Request form. When the server can deliver requests (/api/lead: the sales department's
 * Telegram chat), the form sends them there. Otherwise, or if sending fails, it assembles the
 * request and offers to call or copy it. `data-endpoint` on the form overrides the address.
 */
let delivery: Promise<string | null> | null = null;
function deliveryEndpoint(form: HTMLFormElement): Promise<string | null> {
  if (form.dataset.endpoint) return Promise.resolve(form.dataset.endpoint);
  delivery ??= fetch('/api/lead', { headers: { Accept: 'application/json' } })
    .then(r => (r.ok ? r.json() : null))
    .then((j: { configured?: boolean } | null) => (j?.configured ? '/api/lead' : null))
    .catch(() => null);
  return delivery;
}

export function initForm() {
  const form = $<HTMLFormElement>('[data-form]');
  const status = $('[data-form-status]');
  if (!form || !status) return;
  const PHONE = '+77776846070';

  form.addEventListener('submit', async e => {
    e.preventDefault();
    let ok = true;
    for (const name of ['name', 'phone']) {
      const input = form.elements.namedItem(name) as HTMLInputElement;
      const bad = !input.value.trim() || (name === 'phone' && input.value.replace(/\D/g, '').length < 10);
      input.closest('.field')!.classList.toggle('is-error', bad);
      if (bad && ok) input.focus();
      ok &&= !bad;
    }
    if (!ok) {
      status.textContent = 'Укажите имя и телефон — по ним мы свяжемся с вами.';
      return;
    }
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const text = `Запрос расчёта поставки\nИмя: ${data.name}\nКомпания: ${data.company || '—'}\nТелефон: ${data.phone}\n${data.message ? 'Задача: ' + data.message : ''}`;
    const endpoint = await deliveryEndpoint(form);
    if (endpoint) {
      status.textContent = 'Отправляем…';
      const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        const body = { ...data, source: form.dataset.source ?? 'form', page: location.href };
        const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) throw new Error(String(r.status));
        status.textContent = 'Запрос отправлен. Мы свяжемся с вами по указанному телефону.';
        form.reset();
        delete form.dataset.source;
        return;
      } catch {
        status.textContent = 'Не удалось отправить запрос. Позвоните нам или скопируйте текст запроса.';
      } finally {
        if (submit) submit.disabled = false;
      }
    }
    status.innerHTML = '';
    const call = document.createElement('a');
    call.href = `tel:${PHONE}`;
    call.textContent = 'Позвонить +7 777 684 60 70';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'скопировать текст запроса';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'текст скопирован';
      } catch {
        copy.textContent = 'не удалось скопировать';
      }
    });
    status.append('Запрос подготовлен. ', call, ' или ', copy, '.');
  });
}

/** Prefill the request with marks chosen in the catalogue (towers by default). */
export function prefillRequest(marks: string[], label = 'Опоры') {
  const ta = $<HTMLTextAreaElement>('[data-form-message]');
  if (!ta) return;
  const line = `${label}: ${marks.join(', ')} — количество: `;
  if (!ta.value.includes(line)) ta.value = (ta.value ? ta.value + '\n' : '') + line;
}
