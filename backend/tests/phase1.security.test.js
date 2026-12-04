import { describe, it, expect, vi, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import express from 'express';
import request from 'supertest';

// Ensure test JWT secret is set
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_vitest';

const mockUserFindById = vi.fn();
const mockUserFindOne = vi.fn();

vi.mock('../models/user.model.js', () => ({
  default: {
    findById: (...args) => ({
      select: (...selArgs) => mockUserFindById(...args, ...selArgs),
    }),
    findOne: (...args) => mockUserFindOne(...args),
  },
}));

describe('Phase 1 Security QA Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. 2FA Token Bypass & tokenVersion Enforcement (Auth middleware)', () => {
    it('rejects a twoFactorToken (action: "2fa_verify") on Auth-protected routes', async () => {
      const { Auth } = await import('../middleware/Auth.js');
      const app = express();
      app.get('/protected', Auth, (req, res) => res.json({ ok: true }));
      app.use((err, req, res, _next) => {
        res.status(err.statusCode || 500).json({ message: err.message });
      });

      mockUserFindById.mockResolvedValue({ _id: 'user123', tokenVersion: 0 });

      const twoFactorToken = jwt.sign(
        { _id: 'user123', action: '2fa_verify' },
        process.env.JWT_SECRET,
        { expiresIn: '5m' }
      );

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${twoFactorToken}`);

      expect(res.status).toBe(401);
    });

    it('rejects tokens missing tokenVersion claim', async () => {
      const { Auth } = await import('../middleware/Auth.js');
      const app = express();
      app.get('/protected', Auth, (req, res) => res.json({ ok: true }));
      app.use((err, req, res, _next) => {
        res.status(err.statusCode || 500).json({ message: err.message });
      });

      mockUserFindById.mockResolvedValue({ _id: 'user123', tokenVersion: 0 });

      const legacyToken = jwt.sign(
        { _id: 'user123', tokenType: 'auth' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${legacyToken}`);

      expect(res.status).toBe(401);
    });

    it('accepts valid auth tokens with matching tokenVersion', async () => {
      const { Auth } = await import('../middleware/Auth.js');
      const app = express();
      app.get('/protected', Auth, (req, res) => res.json({ ok: true, uid: req.user._id }));
      app.use((err, req, res, _next) => {
        res.status(err.statusCode || 500).json({ message: err.message });
      });

      mockUserFindById.mockResolvedValue({ _id: 'user123', tokenVersion: 1 });

      const validToken = jwt.sign(
        { _id: 'user123', tokenType: 'auth', tokenVersion: 1 },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const res = await request(app)
        .get('/protected')
        .set('Authorization', `Bearer ${validToken}`);

      expect(res.status).toBe(200);
      expect(res.body.uid).toBe('user123');
    });
  });

  describe('2. Rate Limiter X-Forwarded-For Spoofing Prevention', () => {
    it('cannot be bypassed by spoofing X-Forwarded-For headers', async () => {
      const { rateLimit } = await import('../middleware/rateLimiter.js');
      const limiter = rateLimit({ windowMs: 60_000, max: 2, message: 'Rate limited' });

      const app = express();
      app.set('trust proxy', 1);
      app.get('/login', limiter, (req, res) => res.json({ ok: true }));

      const r1 = await request(app).get('/login').set('X-Forwarded-For', '1.1.1.1');
      const r2 = await request(app).get('/login').set('X-Forwarded-For', '2.2.2.2');
      const r3 = await request(app).get('/login').set('X-Forwarded-For', '3.3.3.3');

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
    });
  });

  describe('3. Hardcoded Cloudinary Credentials Removal', () => {
    it('does not fall back to hardcoded production Cloudinary credentials', async () => {
      const prevName = process.env.CLOUDINARY_CLOUD_NAME;
      const prevKey = process.env.CLOUDINARY_API_KEY;
      const prevSecret = process.env.CLOUDINARY_API_SECRET;

      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;

      vi.resetModules();
      const { default: cloudinary } = await import('../utils/cloudinary.js');
      const cfg = cloudinary.config();

      expect(cfg.cloud_name).not.toBe('dchfzng55');
      expect(cfg.api_key).not.toBe('931117663675283');
      expect(cfg.api_secret).not.toBe('F1d6mBUdpRShhZgIfGfFMP9U_Os');

      if (prevName !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevName;
      if (prevKey !== undefined) process.env.CLOUDINARY_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.CLOUDINARY_API_SECRET = prevSecret;
    });
  });

  describe('4. NoSQL Injection Prevention in forgotPassword', () => {
    it('rejects non-string / operator injection payloads like { email: { $ne: null } }', async () => {
      mockUserFindOne.mockResolvedValue(null);
      const { default: UserRoutes } = await import('../routes/user.routes.js');
      const app = express();
      app.use(express.json());
      app.use('/api/ChatApp/user', UserRoutes);
      app.use((err, req, res, _next) => {
        res.status(err.statusCode || 500).json({ message: err.message });
      });

      const res = await request(app)
        .post('/api/ChatApp/user/password/forgot')
        .send({ email: { $ne: null } });

      expect(res.status).toBe(400);
      expect(mockUserFindOne).not.toHaveBeenCalled();
    });
  });
});
