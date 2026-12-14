/**
 * The seasonal scene at the foot of the page. The calendar is Kazakhstan's (Asia/Almaty), not
 * the visitor's clock, so the scene changes for everyone at the same midnight: 1 December winter,
 * 1 February spring, 1 April the classic page, 1 June summer, 1 September autumn.
 * Only seasons that have a scene change anything; the rest of the year the page is as it is.
 */
import { whenNear } from '../core/env';

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export const SEASONS: Season[] = ['winter', 'spring', 'summer', 'autumn'];

/** The season on a date, by the month in Kazakhstan; null is the classic page. */
export function seasonOn(date: Date): Season | null {
  const month = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Almaty', month: 'numeric' }).format(date));
  if (month === 12 || month === 1) return 'winter';
  if (month === 2 || month === 3) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return null;
}

/** ?season=winter shows any season on any day (for checking); ?season=none shows the classic page. */
export function seasonNow(search = location.search, now = new Date()): Season | null {
  const asked = new URLSearchParams(search).get('season');
  if (asked === 'none') return null;
  if (asked && (SEASONS as string[]).includes(asked)) return asked as Season;
  return seasonOn(now);
}

const SCENES: Partial<Record<Season, () => Promise<{ mount(footer: HTMLElement): void }>>> = {
  winter: () => import('./winter'),
  spring: () => import('./spring'),
  summer: () => import('./summer'),
  autumn: () => import('./autumn'),
};

export function initSeason() {
  const season = seasonNow();
  const scene = season && SCENES[season];
  const footer = document.querySelector<HTMLElement>('.ftr');
  if (!scene || !footer) return;
  // the scene and its pictures load only when the visitor gets near the end of the page
  whenNear(footer, () => void scene().then(m => m.mount(footer)).catch(() => undefined), '600px');
}
