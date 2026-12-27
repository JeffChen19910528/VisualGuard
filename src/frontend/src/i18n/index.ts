import en from './en.json';

export type Lang = 'zh-TW' | 'en';
const KEY = 'vg_lang';

function initial(): Lang {
  const saved = globalThis.localStorage?.getItem(KEY);
  if (saved === 'zh-TW' || saved === 'en') return saved;
  return !globalThis.navigator?.language || globalThis.navigator.language.startsWith('zh') ? 'zh-TW' : 'en';
}

export const lang: Lang = initial();

/** The cookie tells the service which language to answer in, including for report downloads. */
function remember(value: Lang) {
  globalThis.localStorage?.setItem(KEY, value);
  if (globalThis.document) {
    document.cookie = `${KEY}=${value}; path=/; max-age=31536000; SameSite=Strict`;
    document.documentElement.lang = value;
  }
}
remember(lang);

/** Reloads, so that every module-level label is built again in the new language. */
export function setLang(value: Lang) {
  remember(value);
  location.reload();
}

/** Traditional Chinese is the source text and the key; {0}, {1}… are filled from the arguments. */
export function t(zh: string, ...args: unknown[]): string {
  const text = lang === 'en' ? (en as Record<string, string>)[zh] ?? zh : zh;
  return args.length ? text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? '')) : text;
}
