/* Country defaults for currency and document language. They are suggestions made at registration;
   the organisation can change both afterwards. A country not listed falls back to US dollars and English. */
export interface CountryLocale { currency: string; language: string }
const L = (currency: string, language = 'en'): CountryLocale => ({ currency, language });
export const COUNTRY_LOCALE: Record<string, CountryLocale> = {
  NG: L('NGN'), GH: L('GHS'), SL: L('SLL'), LR: L('LRD'), GM: L('GMD'), KE: L('KES', 'sw'), TZ: L('TZS', 'sw'), UG: L('UGX'), RW: L('RWF', 'fr'), BI: L('BIF', 'fr'),
  ZA: L('ZAR'), ZW: L('USD'), ZM: L('ZMW'), BW: L('BWP'), NA: L('NAD'), MW: L('MWK'), ET: L('ETB'), SD: L('SDG'), EG: L('EGP'), MA: L('MAD', 'fr'), DZ: L('DZD', 'fr'), TN: L('TND', 'fr'),
  CM: L('XAF', 'fr'), GA: L('XAF', 'fr'), CG: L('XAF', 'fr'), TD: L('XAF', 'fr'), CF: L('XAF', 'fr'), GQ: L('XAF', 'es'),
  SN: L('XOF', 'fr'), CI: L('XOF', 'fr'), BJ: L('XOF', 'fr'), TG: L('XOF', 'fr'), BF: L('XOF', 'fr'), ML: L('XOF', 'fr'), NE: L('XOF', 'fr'), GW: L('XOF', 'pt'),
  CD: L('CDF', 'fr'), AO: L('AOA', 'pt'), MZ: L('MZN', 'pt'), CV: L('CVE', 'pt'), ST: L('STN', 'pt'),
  GB: L('GBP'), IE: L('EUR'), US: L('USD'), CA: L('CAD'), AU: L('AUD'), NZ: L('NZD'), IN: L('INR'), PK: L('PKR'), BD: L('BDT'), AE: L('AED'), SA: L('SAR'), JP: L('JPY'), CN: L('CNY'),
  FR: L('EUR', 'fr'), BE: L('EUR', 'fr'), DE: L('EUR', 'de'), AT: L('EUR', 'de'), CH: L('CHF', 'de'), ES: L('EUR', 'es'), IT: L('EUR'), NL: L('EUR'), PT: L('EUR', 'pt'),
  BR: L('BRL', 'pt'), MX: L('MXN', 'es'), AR: L('ARS', 'es'), CO: L('COP', 'es'), CL: L('CLP', 'es'), PE: L('PEN', 'es'),
};
const SYMBOLS: Record<string, string> = {
  NGN: '₦', GHS: 'GH₵', KES: 'KSh', UGX: 'USh', TZS: 'TSh', ZAR: 'R', GBP: '£', EUR: '€', USD: '$', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', INR: '₹', BRL: 'R$', MXN: 'MX$',
  XAF: 'FCFA', XOF: 'FCFA', EGP: 'E£', JPY: '¥', CNY: 'CN¥', CHF: 'CHF', AED: 'AED', RWF: 'FRw', ETB: 'Br', MAD: 'MAD', CDF: 'FC',
};
/** The symbol printed with amounts. Codes without a widely understood symbol print as the three letters. */
export const currencySymbol = (code: string): string => SYMBOLS[code] ?? code;
export const localeForCountry = (iso2?: string): CountryLocale => COUNTRY_LOCALE[(iso2 ?? '').toUpperCase()] ?? L('USD');
