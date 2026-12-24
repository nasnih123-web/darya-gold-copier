/**
 * Identity of this extension — deliberately different from the old `darya-gold-bot`
 * (name, gecko id, DOM prefix, storage, native host) so both can be installed side by side.
 */
export const PRODUCT_NAME = "DaryaGold Smart Copier";
export const GECKO_ID = "darya-gold-copier@local";
export const DOM_PREFIX = "dgsc-";
export const DB_NAME = "dgsc-copier";
export const STORAGE_PREFIX = "dgsc.";
export const NATIVE_HOST_NAME = "ir.dgsc.copier_host";
export const VERSION = "0.4.1";
/**
 * Chrome extension id of the master, fixed by the public `key` in extensions/chrome-master/manifest.json
 * (id = first 32 hex of SHA-256(DER public key), 0-f ⇒ a-p). The native-host manifest's allowed_origins uses it.
 * The private key is not kept anywhere: it is only needed to sign a .crx, which we do not do.
 */
export const CHROME_EXTENSION_ID = "biimiiinclpppkfchbngoddhflnbndib";
