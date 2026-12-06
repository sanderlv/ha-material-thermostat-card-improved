import type { HomeAssistant } from 'custom-card-helpers';
import type { HassEntity } from 'home-assistant-js-websocket';
import { prettyLabel } from './theme';
import type { LocalizedText } from './types';

/** Structured or plain name config, as accepted by HA's `name:` card option. */
export type EntityNameConfig = string | Record<string, unknown> | Array<string | Record<string, unknown>>;

// Keep newer frontend APIs local: custom-card-helpers may describe an older HA.
type FormattingHass = {
  language?: string;
  locale?: { language?: string; number_format?: string };
  formatEntityState?: (stateObj: HassEntity, state?: string) => string;
  formatEntityAttributeValue?: (stateObj: HassEntity, attribute: string, value?: unknown) => string;
  formatEntityAttributeName?: (stateObj: HassEntity, attribute: string) => unknown;
  localize?: (key: string) => unknown;
  formatEntityName?: (stateObj: HassEntity, name?: EntityNameConfig) => unknown;
};

/**
 * Format an entity state using HA, with prettyLabel fallback when HA is absent
 * or returns the raw state unchanged (no translation).
 * @param hass the Home Assistant connection, if available
 * @param stateObj the entity whose state is being displayed
 * @param state an optional state override
 */
export function formatEntityState(hass: HomeAssistant | undefined, stateObj: HassEntity, state?: string): string {
  const formatter = hass as FormattingHass | undefined;
  if (typeof formatter?.formatEntityState === 'function') {
    const result = formatter.formatEntityState(stateObj, state);
    const raw = state ?? stateObj.state;
    return typeof result === 'string' && result === raw ? prettyLabel(raw) : result;
  }
  return prettyLabel(state ?? stateObj.state);
}

/**
 * Format an entity attribute value using HA, with prettyLabel fallback when HA
 * is absent or returns the raw value unchanged (no translation).
 * @param hass the Home Assistant connection, if available
 * @param stateObj the entity owning the attribute
 * @param attribute the attribute key
 * @param value an optional value override
 */
export function formatAttributeValue(hass: HomeAssistant | undefined, stateObj: HassEntity, attribute: string, value?: unknown): string {
  const formatter = hass as FormattingHass | undefined;
  if (typeof formatter?.formatEntityAttributeValue === 'function') {
    const result = formatter.formatEntityAttributeValue(stateObj, attribute, value);
    const raw = value === undefined ? stateObj.attributes[attribute] : value;
    return typeof result === 'string' && result === raw ? prettyLabel(result) : result;
  }
  return prettyLabel(String(value ?? stateObj.attributes[attribute] ?? ''));
}

/**
 * Format an attribute label using HA when a translation is available.
 * @param hass the Home Assistant connection, if available
 * @param stateObj the entity owning the attribute
 * @param attribute the attribute key
 * @param fallback the English label
 */
export function formatAttributeName(hass: HomeAssistant | undefined, stateObj: HassEntity, attribute: string, fallback: string): string {
  const formatter = hass as FormattingHass | undefined;
  if (typeof formatter?.formatEntityAttributeName === 'function') {
    const result = formatter.formatEntityAttributeName(stateObj, attribute);
    if (typeof result === 'string' && result) return result;
  }
  return fallback;
}

/**
 * Resolve an HA translation key or return its English fallback.
 * @param hass the Home Assistant connection, if available
 * @param key the frontend translation key
 * @param fallback the English text
 */
export function localizeKey(hass: HomeAssistant | undefined, key: string, fallback: string): string {
  const formatter = hass as FormattingHass | undefined;
  if (typeof formatter?.localize === 'function') {
    const result = formatter.localize(key);
    if (typeof result === 'string' && result) return result;
  }
  return fallback;
}

/**
 * Map HA number-format preferences to Intl locales.
 * @param hass the Home Assistant connection, if available
 */
export function numberLocale(hass: HomeAssistant | undefined): string | string[] | undefined {
  const formatter = hass as FormattingHass | undefined;
  switch (formatter?.locale?.number_format) {
    case 'system': return undefined;
    case 'comma_decimal': return ['en-US', 'en'];
    case 'decimal_comma': return ['de', 'es', 'it'];
    case 'space_comma': return ['fr', 'sv', 'cs'];
    case 'language':
    case 'none':
    default: return formatter?.locale?.language ?? formatter?.language;
  }
}

/**
 * Format a number with fixed precision and HA's decimal separator preference.
 * @param hass the Home Assistant connection, if available
 * @param value the numeric value
 * @param decimals the number of fractional digits
 */
export function formatNumber(hass: HomeAssistant | undefined, value: number, decimals: number): string {
  try {
    return new Intl.NumberFormat(numberLocale(hass), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: false,
    }).format(value);
  } catch (error) {
    if (error instanceof RangeError) return value.toFixed(decimals);
    throw error;
  }
}

/**
 * Resolve a plain or structured entity name using HA when supported.
 * @param hass the Home Assistant connection, if available
 * @param stateObj the entity, if available
 * @param entityId the fallback entity ID
 * @param name the optional plain or structured name configuration
 */
export function entityDisplayName(hass: HomeAssistant | undefined, stateObj: HassEntity | undefined, entityId: string, name?: EntityNameConfig): string {
  if (typeof name === 'string') return name;
  if (isLanguageMap(name)) return pickLanguage(name, hassLanguage(hass));
  const formatter = hass as FormattingHass | undefined;
  if (typeof formatter?.formatEntityName === 'function' && stateObj) {
    const result = formatter.formatEntityName(stateObj, name);
    if (typeof result === 'string' && result) return result;
  }
  return stateObj?.attributes.friendly_name ?? entityId;
}

/** Language codes as HA uses them: `en`, `nl`, `pt-BR`, `zh-Hans`, `en_GB`. */
const LANGUAGE_KEY = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i;

/**
 * Whether a config value is a per-language text map: a non-empty object whose
 * keys are all language codes and whose values are all strings. HA's structured
 * name objects (`{ type: 'entity' }`) never match, because `type` is no language code.
 * @param value the config value
 */
export function isLanguageMap(value: unknown): value is Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, text]) => LANGUAGE_KEY.test(key) && typeof text === 'string');
}

/**
 * The UI language of the logged-in Home Assistant user.
 * @param hass the Home Assistant connection, if available
 */
export function hassLanguage(hass: HomeAssistant | undefined): string | undefined {
  const formatter = hass as FormattingHass | undefined;
  return formatter?.locale?.language ?? formatter?.language;
}

/**
 * Pick the text for a language from a per-language map: the exact language
 * (`nl-BE`), then its base language (`nl`), then English, then the first entry.
 * Codes compare case-insensitively and `_` equals `-`.
 * @param map the per-language text map (non-empty)
 * @param language the user's language, if known
 */
export function pickLanguage(map: Record<string, string>, language: string | undefined): string {
  const norm = (code: string) => code.toLowerCase().replace(/_/g, '-');
  const entries = Object.entries(map).map(([code, text]) => [norm(code), text] as const);
  const find = (code: string) => entries.find(([key]) => key === code)?.[1];
  const lang = language ? norm(language) : '';
  return find(lang) ?? find(lang.split('-')[0]) ?? find('en') ?? entries[0][1];
}

/**
 * Resolve a {@link LocalizedText} to the text for the user's language; plain
 * strings and `undefined` pass through unchanged.
 * @param value the configured text
 * @param language the user's language, if known
 */
export function resolveText(value: LocalizedText | undefined, language: string | undefined): string | undefined {
  return isLanguageMap(value) ? pickLanguage(value, language) : value;
}

/**
 * Resolve every per-language text in a feature config for one language: the
 * feature's `label`/`name`, and the `label` of each entry in `options`,
 * `entities` and `items`. Returns the same object when there is nothing to
 * resolve, so plain configs keep their identity.
 * @param feature the feature config
 * @param language the user's language, if known
 */
export function localizeFeature<T extends object>(feature: T, language: string | undefined): T {
  const source = feature as Record<string, unknown>;
  let result: Record<string, unknown> | undefined;
  for (const key of ['label', 'name']) {
    if (isLanguageMap(source[key])) {
      result ??= { ...source };
      result[key] = pickLanguage(source[key], language);
    }
  }
  for (const key of ['options', 'entities', 'items']) {
    const list = source[key];
    if (!Array.isArray(list)) continue;
    const mapped = list.map((item: unknown) => {
      const entry = item as { label?: unknown } | null;
      return entry && isLanguageMap(entry.label) ? { ...entry, label: pickLanguage(entry.label, language) } : item;
    });
    if (mapped.some((item, i) => item !== list[i])) {
      result ??= { ...source };
      result[key] = mapped;
    }
  }
  return (result ?? feature) as T;
}
