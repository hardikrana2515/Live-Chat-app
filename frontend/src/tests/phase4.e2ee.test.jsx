import { describe, it, expect, vi, beforeEach } from 'vitest';
import CryptoJS from 'crypto-js';

const testKey = CryptoJS.enc.Utf8.parse('0123456789abcdef0123456789abcdef');

vi.mock('../utils/cryptoKeys.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    ensureChatKey: vi.fn(async () => testKey),
    getCachedChatKey: vi.fn(() => testKey),
  };
});

import { encryptMessage, decryptMessage } from '../utils/EncryptionUtils.js';
import { decryptIdentityVault } from '../utils/keyVault.js';

describe('Phase 4 E2EE Key Integrity & Security QA Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects 2-part unauthenticated E2: ciphertexts (HMAC-stripping downgrade)', async () => {
    const chat = { _id: 'chat_hmac_test' };
    const encrypted3Part = await encryptMessage('Top Secret', chat);
    const [ivB64, body] = encrypted3Part.slice(3).split('.');
    const downgraded2Part = `E2:${ivB64}.${body}`;

    const result = decryptMessage(downgraded2Part, chat._id);
    expect(result).toBe('[Unable to decrypt message]');
  });

  it('rejects vault envelopes with unsupported cipher, kdf, or formatVersion < 1', async () => {
    await expect(
      decryptIdentityVault(
        {
          formatVersion: 0,
          cipher: 'AES-256-GCM',
          kdf: 'PBKDF2-HMAC-SHA256',
          salt: 'AAAA',
          nonce: 'AAAA',
          ciphertext: 'AAAA',
        },
        'secret'
      )
    ).rejects.toThrow();

    await expect(
      decryptIdentityVault(
        {
          formatVersion: 1,
          cipher: 'RC4',
          kdf: 'PBKDF2-HMAC-SHA256',
          salt: 'AAAA',
          nonce: 'AAAA',
          ciphertext: 'AAAA',
        },
        'secret'
      )
    ).rejects.toThrow();

    await expect(
      decryptIdentityVault(
        {
          formatVersion: 1,
          cipher: 'AES-256-GCM',
          kdf: 'MD5',
          salt: 'AAAA',
          nonce: 'AAAA',
          ciphertext: 'AAAA',
        },
        'secret'
      )
    ).rejects.toThrow();
  });
});
