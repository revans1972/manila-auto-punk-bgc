// t('key', { n: 3 }) -> the line in the chosen language (menu switch, remembered); a missing / TODO-JEN Tagalog line falls back to English.
import { STRINGS } from '../data/strings.js';
import { data, commit } from './save.js';   // the chosen language is part of the save (save.js), with the old 'manila-lang' key read once as a fallback
const KEY = 'manila-lang';
let lang = 'en'; try { lang = (data.lang || localStorage.getItem(KEY)) === 'tl' ? 'tl' : 'en'; } catch (e) { /* ignore */ }
const q = new URLSearchParams(location.search).get('lang'); if (q === 'tl' || q === 'en') lang = q;
const subs = [];
export const getLang = () => lang;
export function setLang(l) { lang = l === 'tl' ? 'tl' : 'en'; data.lang = lang; commit(); try { localStorage.setItem(KEY, lang); } catch (e) { /* ignore */ } for (const f of subs) f(lang); }
export const onLang = fn => { subs.push(fn); };
export function t(key, vars) {
  let s = STRINGS[lang][key]; if (s == null || /^TODO-JEN/.test(s)) s = STRINGS.en[key]; if (s == null) return key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  return s;
}
/** hook for the optional spoken clip of a line (none shipped yet): audio/<lang>/<key>.mp3 */
export const voiceUrl = key => 'audio/' + lang + '/' + key + '.mp3';
/** short alias: tr('key') is t('key'); used where a local variable called t would hide t */
export const tr = t;
/** like t() but a missing key gives the data file's own English text (shop items, vehicle notes) */
export const tx = (key, fallback) => (STRINGS.en[key] != null ? t(key) : fallback);
/** fill every [data-t] (text) and [data-t-title] (tooltip) element of the page from the strings file */
export function translateDom(root = document) {
  for (const e of root.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t);
  for (const e of root.querySelectorAll('[data-t-title]')) e.title = t(e.dataset.tTitle);
}
