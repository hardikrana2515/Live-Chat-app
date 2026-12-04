import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import User from '../models/user.model.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_vitest';

const mockUserFindById = vi.fn();
const mockUserFindByIdAndUpdate = vi.fn();

vi.mock('../utils/cloudinary.js', () => ({
  uploadToCloudinary: vi.fn(async () => 'https://example.com/avatar.png'),
  default: { config: vi.fn() },
}));

describe('Phase 2 Account, 2FA & Data Privacy QA Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUserFindById.mockReset();
    mockUserFindByIdAndUpdate.mockReset();
  });

  describe('1. User Model Sensitive Field Protection (select: false)', () => {
    it('marks resetPasswordToken, resetPasswordExpire, twoFactor.backupCodes, twoFactor.lastUsedTimeStep, and identity.vault as select: false', () => {
      expect(User.schema.path('resetPasswordToken').options.select).toBe(false);
      expect(User.schema.path('resetPasswordExpire').options.select).toBe(false);
      expect(User.schema.path('twoFactor.backupCodes').options.select).toBe(false);
      expect(User.schema.path('twoFactor.lastUsedTimeStep').options.select).toBe(false);
      expect(User.schema.path('identity.vault.ciphertext').options.select).toBe(false);
      expect(User.schema.path('identity.vault.salt').options.select).toBe(false);
      expect(User.schema.path('identity.vault.nonce').options.select).toBe(false);
    });
  });

  describe('2. 2FA Setup & Disable Hardening', () => {
    it('rejects setupTwoFactor if 2FA is already enabled', async () => {
      vi.spyOn(User, 'findById').mockResolvedValue({
        _id: 'u1',
        email: 'a@b.com',
        twoFactor: { enabled: true },
      });

      const { setupTwoFactor } = await import('../controller/user.controller.js');
      const app = express();
      app.use(express.json());
      app.post('/2fa/setup', (req, res, next) => { req.user = { _id: 'u1' }; next(); }, setupTwoFactor);
      app.use((err, req, res, _next) => res.status(err.statuscode || 500).json({ message: err.message }));

      const res = await request(app).post('/2fa/setup').send({});
      expect(res.status).toBe(400);
    });

    it('rejects disableTwoFactor when TOTP/backup code is missing even if password is provided', async () => {
      const mockUser = {
        _id: 'u1',
        twoFactor: { enabled: true, secret: 'iv:tag:ct', backupCodes: [] },
        comparePassword: vi.fn(async () => true),
        save: vi.fn(async () => {}),
      };
      vi.spyOn(User, 'findById').mockReturnValue({
        select: vi.fn().mockResolvedValue(mockUser),
      });

      const { disableTwoFactor } = await import('../controller/user.controller.js');
      const app = express();
      app.use(express.json());
      app.post('/2fa/disable', (req, res, next) => { req.user = { _id: 'u1' }; next(); }, disableTwoFactor);
      app.use((err, req, res, _next) => res.status(err.statuscode || 500).json({ message: err.message }));

      const res = await request(app).post('/2fa/disable').send({ password: 'ValidPassword1' });
      expect(res.status).toBe(400);
      expect(mockUser.save).not.toHaveBeenCalled();
    });
  });

  describe('3. uploadImage Projection Sanitization', () => {
    it('projects out password and sensitive fields on uploadImage', async () => {
      const selectMock = vi.fn().mockResolvedValue({
        _id: 'u1',
        name: 'Alice',
        avtar: 'https://example.com/avatar.png',
      });
      vi.spyOn(User, 'findByIdAndUpdate').mockReturnValue({ select: selectMock });

      const { uploadImage } = await import('../controller/user.controller.js');
      const app = express();
      app.put(
        '/image',
        (req, res, next) => {
          req.user = { _id: 'u1' };
          req.file = { path: 'dummy', filename: 'avatar.png' };
          next();
        },
        uploadImage
      );
      app.use((err, req, res, _next) => res.status(err.statuscode || 500).json({ message: err.message }));

      const res = await request(app).put('/image');
      expect(res.status).toBe(200);
      expect(selectMock).toHaveBeenCalled();
    });
  });

  describe('4. Blocked User Enforcement in sendRequest & resetIdentity Null Guard', () => {
    it('rejects sendRequest with 403 if target user has blocked the sender', async () => {
      vi.spyOn(User, 'findById').mockResolvedValue({
        _id: '507f1f77bcf86cd799439012',
        blockedUsers: ['507f1f77bcf86cd799439011'],
        friends: [],
        friendRequests: [],
      });

      const { sendRequest } = await import('../controller/user.controller.js');
      const app = express();
      app.use(express.json());
      app.post(
        '/request/send',
        (req, res, next) => {
          req.user = { _id: '507f1f77bcf86cd799439011', blockedUsers: [], friends: [], friendRequests: [] };
          next();
        },
        sendRequest
      );
      app.use((err, req, res, _next) => res.status(err.statuscode || 500).json({ message: err.message }));

      const res = await request(app)
        .post('/request/send')
        .send({ userId: '507f1f77bcf86cd799439012' });

      expect(res.status).toBe(403);
    });

    it('returns 400 (not 500) on resetIdentity when password is missing', async () => {
      const { resetIdentity } = await import('../controller/user.controller.js');
      const app = express();
      app.use(express.json());
      app.post(
        '/identity/reset',
        (req, res, next) => {
          req.user = { _id: 'u1' };
          next();
        },
        resetIdentity
      );
      app.use((err, req, res, _next) => res.status(err.statuscode || 500).json({ message: err.message }));

      const res = await request(app).post('/identity/reset').send({});
      expect(res.status).toBe(400);
    });
  });
});
