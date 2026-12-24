/**
 * Native host manifests for Chrome and Firefox (Windows registry points at these JSON files):
 *   HKCU\Software\Google\Chrome\NativeMessagingHosts\ir.dgsc.copier_host
 *   HKCU\Software\Mozilla\NativeMessagingHosts\ir.dgsc.copier_host
 * Registry writing is not implemented yet (planned: `dgsc-host.exe --install`).
 */
import { GECKO_ID, NATIVE_HOST_NAME } from "../../packages/core/src/constants";

export const REGISTRY_KEYS = {
  chrome: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
  firefox: `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
} as const;

const DESCRIPTION = "DaryaGold Smart Copier local bridge";

export function chromeHostManifest(exePath: string, chromeExtensionId: string) {
  if (!/^[a-p]{32}$/.test(chromeExtensionId)) throw new Error("invalid Chrome extension id");
  return { name: NATIVE_HOST_NAME, description: DESCRIPTION, path: exePath, type: "stdio", allowed_origins: [`chrome-extension://${chromeExtensionId}/`] };
}

export function firefoxHostManifest(exePath: string) {
  return { name: NATIVE_HOST_NAME, description: DESCRIPTION, path: exePath, type: "stdio", allowed_extensions: [GECKO_ID] };
}
