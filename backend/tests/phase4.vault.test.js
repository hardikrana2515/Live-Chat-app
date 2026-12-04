import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import User from '../models/user.model.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_vitest';

describe('Phase 4 Backend Vault Validation QA Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects updateIdentityVault when expectedVersion is missing or envelope is invalid', async () => {
    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockResolvedValue({
        _id: 'u1',
        identity: { version: 1, vault: {} },
      }),
    });

    const { updateIdentityVault } = await import('../controller/user.controller.js');
    const app = express();
    app.use(express.json());
    app.put('/vault', (req, res, next) => { req.user = { _id: 'u1' }; next(); }, updateIdentityVault);

    const missingVer = await request(app)
      .put('/vault')
      .send({
        vault: { ciphertext: 'abc', nonce: 'def', salt: 'ghi' },
      });
    expect(missingVer.status).toBe(400);

    const badCipher = await request(app)
      .put('/vault')
      .send({
        expectedVersion: 1,
        vault: { ciphertext: 'abc', nonce: 'def', salt: 'ghi', cipher: 'DES' },
      });
    expect(badCipher.status).toBe(400);

    const hugeCiphertext = await request(app)
      .put('/vault')
      .send({
        expectedVersion: 1,
        vault: { ciphertext: 'x'.repeat(9000), nonce: 'def', salt: 'ghi' },
      });
    expect(hugeCiphertext.status).toBe(400);
  });
});
