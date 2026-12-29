// t('key', { n: 3 }) -> the line in the chosen language (menu switch, remembered); a missing / TODO-JEN Tagalog line falls back to English.
import { STRINGS } from '../data/strings.js';
const KEY = 'manila-lang';
let lang = 'en'; try { lang = localStorage.getItem(KEY) === 'tl' ? 'tl' : 'en'; } catch (e) { /* ignore */ }
const q = new URLSearchParams(location.search).get('lang'); if (q === 'tl' || q === 'en') lang = q;
const subs = [];
export const getLang = () => lang;
export function setLang(l) { lang = l === 'tl' ? 'tl' : 'en'; try { localStorage.setItem(KEY, lang); } catch (e) { /* ignore */ } for (const f of subs) f(lang); }
export const onLang = fn => { subs.push(fn); };
export function t(key, vars) {
  let s = STRINGS[lang][key]; if (s == null || /^TODO-JEN/.test(s)) s = STRINGS.en[key]; if (s == null) return key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
  return s;
}
/** hook for the optional spoken clip of a line (none shipped yet): audio/<lang>/<key>.mp3 */
export const voiceUrl = key => 'audio/' + lang + '/' + key + '.mp3';
