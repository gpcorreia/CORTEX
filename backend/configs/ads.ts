import { env } from "./env.js";
/** Destination account settings, independent from the product's currency. */
export function adsAccountSettings() {
  const currency = env.adsAccountCurrency;
  const timeZone = env.adsAccountTimeZone;
  if (!/^[A-Z]{3}$/.test(currency))
    throw Error("ADS_ACCOUNT_CURRENCY inválida.");
  new Intl.DateTimeFormat("en", { timeZone }).format();
  return { currency, timeZone };
}
