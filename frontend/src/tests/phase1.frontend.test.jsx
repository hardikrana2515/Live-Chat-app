import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import CryptoJS from 'crypto-js';
import ProtectedRoute from '../routes/protected.routes.jsx';

const testKey = CryptoJS.enc.Utf8.parse('0123456789abcdef0123456789abcdef');

vi.mock('../utils/cryptoKeys.js', () => ({
  ensureChatKey: vi.fn(async () => testKey),
  getCachedChatKey: vi.fn(() => testKey),
}));

import { encryptMessage, decryptMessage } from '../utils/EncryptionUtils.js';

const DummyChat = () => <div>Chat Page</div>;

describe('Frontend Core & Security QA Suite', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('ProtectedRoute token validation', () => {
    it('redirects to /login when token is missing', () => {
      render(
        <MemoryRouter initialEntries={['/chat']}>
          <Routes>
            <Route path="/chat" element={<ProtectedRoute Component={DummyChat} />} />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByText('Login Page')).toBeInTheDocument();
    });

    it('redirects to /login when token is corrupted ("undefined" or "null")', () => {
      localStorage.setItem('token', 'undefined');

      render(
        <MemoryRouter initialEntries={['/chat']}>
          <Routes>
            <Route path="/chat" element={<ProtectedRoute Component={DummyChat} />} />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.getByText('Login Page')).toBeInTheDocument();
    });
  });

  describe('EncryptionUtils E2 authenticated encryption', () => {
    it('encrypts with E2: prefix (3-part iv.ct.mac) and decrypts back to plaintext', async () => {
      const chat = { _id: 'chat_123' };
      const plaintext = 'Hello secure world!';
      const encrypted = await encryptMessage(plaintext, chat);

      expect(encrypted.startsWith('E2:')).toBe(true);
      expect(encrypted.slice(3).split('.')).toHaveLength(3);
      const decrypted = decryptMessage(encrypted, chat._id);
      expect(decrypted).toBe(plaintext);
    });
  });
});
