const VAULT_PREFIX = 'jobagent_cred_';

export class CredentialVault {
  async saveCredential(domain, credential, pin) {
    const encrypted = await encryptJson(credential, pin);
    await chrome.storage.local.set({ [VAULT_PREFIX + domain]: encrypted });
  }

  async getCredential(domain, pin) {
    const raw = await chrome.storage.local.get(VAULT_PREFIX + domain);
    const payload = raw[VAULT_PREFIX + domain];
    return payload ? decryptJson(payload, pin) : null;
  }

  async deleteCredential(domain) {
    await chrome.storage.local.remove(VAULT_PREFIX + domain);
  }
}

async function encryptJson(value, pin) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(pin, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return { iv: bytesToBase64(iv), salt: bytesToBase64(salt), cipher: bytesToBase64(new Uint8Array(cipher)) };
}

async function decryptJson(payload, pin) {
  const iv = base64ToBytes(payload.iv);
  const salt = base64ToBytes(payload.salt);
  const key = await deriveKey(pin, salt);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, base64ToBytes(payload.cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}

async function deriveKey(pin, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function bytesToBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
