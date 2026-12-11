import { NativeModules, Platform } from 'react-native';

const native = Platform.OS === 'android' ? NativeModules.NetSecrets : undefined;

export interface HttpReply {
  status: number;
  body: string;
  url: string;
}

/**
 * Private HTTP (no cookies, no cache) and API keys kept encrypted by the
 * Android Keystore. Off Android it falls back to fetch / memory for tests.
 */
const memorySecrets: Record<string, string> = {};

export const NetSecrets = {
  /** The phone's country from its SIM ("IN"), or "" if unknown. */
  async getCountry(): Promise<string> {
    if (!native?.getCountry) return '';
    try {
      return String((await native.getCountry()) ?? '');
    } catch {
      return '';
    }
  },

  async httpGet(url: string, headers: Record<string, string> = {}): Promise<HttpReply> {
    if (native) return native.httpGet(url, headers);
    const res = await fetch(url, { headers, credentials: 'omit' });
    return { status: res.status, body: await res.text(), url };
  },

  async setSecret(name: string, value: string): Promise<void> {
    if (native) {
      await native.setSecret(name, value);
      return;
    }
    memorySecrets[name] = value;
  },

  async getSecret(name: string): Promise<string | null> {
    if (native) return native.getSecret(name);
    return memorySecrets[name] ?? null;
  },

  async deleteSecret(name: string): Promise<void> {
    if (native) {
      await native.deleteSecret(name);
      return;
    }
    delete memorySecrets[name];
  },
};

export const SECRET_BRAVE_KEY = 'brave_search_key';
export const SECRET_CLOUD_KEY = 'cloud_api_key';
export const SECRET_MESH_CLIENT_TOKEN = 'dex_mesh_client_token';
export const SECRET_MESH_HOST_TOKEN = 'dex_mesh_host_token';
