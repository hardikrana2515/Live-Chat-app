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
        res.status(err.statuscode || err.statusCode || 500).json({ message: err.message });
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
        res.status(err.statuscode || err.statusCode || 500).json({ message: err.message });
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
        res.status(err.statuscode || err.statusCode || 500).json({ message: err.message });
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

      const r1 = await request(app).get('/login').set('X-Forwarded-For', '1.1.1.1, 203.0.113.5');
      const r2 = await request(app).get('/login').set('X-Forwarded-For', '2.2.2.2, 203.0.113.5');
      const r3 = await request(app).get('/login').set('X-Forwarded-For', '3.3.3.3, 203.0.113.5');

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
        res.status(err.statuscode || err.statusCode || 500).json({ message: err.message });
      });

      const res = await request(app)
        .post('/api/ChatApp/user/password/forgot')
        .send({ email: { $ne: null } });

      expect(res.status).toBe(400);
      expect(mockUserFindOne).not.toHaveBeenCalled();
    });
  });

  describe('5. CORS, Body Size Limit & /media/:filename Fail-Closed Checks', () => {
    it('rejects arbitrary *.vercel.app origins in corsOptions', async () => {
      const { corsOptions } = await import('../server.js');
      const result = await new Promise((resolve) => {
        corsOptions.origin('https://evil-phishing-app.vercel.app', (err, allowed) => {
          resolve({ err, allowed });
        });
      });

      expect(result.err).toBeInstanceOf(Error);
      expect(result.allowed).toBeUndefined();
    });

    it('rejects oversized >1MB JSON payloads', async () => {
      const { app } = await import('../server.js');
      const hugePayload = { data: 'a'.repeat(1_200_000) };

      const res = await request(app)
        .post('/api/ChatApp/user/password/forgot')
        .send(hugePayload);

      expect(res.status).toBe(413);
    });

    it('rejects query-string tokens on /media/:filename', async () => {
      const { app } = await import('../server.js');
      const token = jwt.sign(
        { _id: 'user123', tokenType: 'auth', tokenVersion: 0 },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      // Even if a file exists or doesn't, if we test an existing file or check auth order:
      // Let's create a temporary file in public/media for this test and clean it up
      const fs = await import('fs');
      const path = await import('path');
      const mediaDir = path.join(process.cwd(), 'public', 'media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const testFile = path.join(mediaDir, 'vitest_dummy_file.txt');
      fs.writeFileSync(testFile, 'secret');

      try {
        const res = await request(app).get(`/media/vitest_dummy_file.txt?token=${token}`);
        expect(res.status).toBe(401);
      } finally {
        fs.unlinkSync(testFile);
      }
    });

    it('fails closed (404) on /media/:filename when no Message record links to the file', async () => {
      const fs = await import('fs');
      const path = await import('path');
      const { default: Message } = await import('../models/Message.model.js');
      vi.spyOn(Message, 'findOne').mockReturnValue({
        select: vi.fn().mockResolvedValue(null),
      });
      mockUserFindById.mockResolvedValue({ _id: 'user123', tokenVersion: 0 });

      const { app } = await import('../server.js');
      const token = jwt.sign(
        { _id: 'user123', tokenType: 'auth', tokenVersion: 0 },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const mediaDir = path.join(process.cwd(), 'public', 'media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const testFile = path.join(mediaDir, 'vitest_orphan_file.txt');
      fs.writeFileSync(testFile, 'deleted-secret');

      try {
        const res = await request(app)
          .get('/media/vitest_orphan_file.txt')
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(404);
      } finally {
        fs.unlinkSync(testFile);
      }
    });
  });
});
