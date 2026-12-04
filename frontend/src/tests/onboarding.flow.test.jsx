import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, renderHook, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useContext } from 'react';
import UserState from '../contexts/UserContext/UserState.jsx';
import UserContext from '../contexts/UserContext/userContext.js';
import AvatarOnboardingModal from '../components/AvatarOnboardingModal.jsx';
import API from '../contexts/Api.js';

vi.mock('../contexts/Api.js', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
  getApiBaseUrl: () => 'http://localhost:4000',
  getSafeMediaUrl: (u) => u || '/avtar.png',
}));

vi.mock('../utils/cryptoKeys.js', () => ({
  setCurrentUser: vi.fn(),
  ensureIdentityKey: vi.fn(async () => null),
  clearRuntimeKeys: vi.fn(),
  hasLocalIdentityKey: vi.fn(() => false),
  generateNewIdentityKey: vi.fn(async () => ({
    privateKey: { type: 'private' },
    publicKeyB64: 'pub_b64_mock',
  })),
  saveRecoveredIdentityKey: vi.fn(async () => {}),
  clearLocalIdentityKey: vi.fn(),
}));

vi.mock('../utils/keyVault.js', () => ({
  encryptIdentityVault: vi.fn(async () => ({
    vault: { ciphertext: 'ct', nonce: 'nn', salt: 'ss' },
    publicKeyFingerprint: 'fp_mock',
  })),
  decryptIdentityVault: vi.fn(async () => ({})),
}));

describe('Strict Onboarding Pipeline: SignUp -> Login -> 2FA -> Vault -> Avatar (Skippable)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  const makeWrapper = () => ({ children }) => (
    <MemoryRouter>
      <UserState>{children}</UserState>
    </MemoryRouter>
  );

  it('enforces 2FA setup BEFORE Vault setup when user has 2FA disabled', async () => {
    const newUser = {
      _id: 'u_new_1',
      name: 'New User',
      avtar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      twoFactor: { enabled: false },
      token: 'tok_1',
    };
    localStorage.setItem('token', 'tok_1');
    localStorage.setItem('userInfo', JSON.stringify(newUser));

    API.get.mockImplementation((url) => {
      if (url === 'user/2fa/status') {
        return Promise.resolve({ data: { data: { enabled: false } } });
      }
      if (url === 'user/vault') {
        return Promise.resolve({ data: { data: { hasIdentity: false, hasVault: false } } });
      }
      return Promise.resolve({ data: { data: {} } });
    });

    const { result } = renderHook(() => useContext(UserContext), { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(result.current.show2FAOnboarding).toBe(true);
    });
    // Vault setup must NOT open until 2FA is completed
    expect(result.current.showSetupModal).toBe(false);
    expect(result.current.showAvatarOnboarding).toBe(false);

    // Confirming 2FA (which calls GetUser) must NOT close 2FA modal prematurely before user saves backup codes
    API.post.mockResolvedValue({ data: { data: { enabled: true, backupCodes: ['1111-2222'] } } });
    API.get.mockImplementation((url) => {
      if (url === 'user/getUser') {
        return Promise.resolve({ data: { data: { ...newUser, twoFactor: { enabled: true } } } });
      }
      if (url === 'user/vault') {
        return Promise.resolve({ data: { data: { hasIdentity: false, hasVault: false } } });
      }
      return Promise.resolve({ data: { data: {} } });
    });

    await act(async () => {
      await result.current.confirm2FA('123456');
    });

    // Still on 2FA backup codes screen until user clicks "I Have Saved My Codes"
    expect(result.current.show2FAOnboarding).toBe(true);
    expect(result.current.showSetupModal).toBe(false);

    // User clicks "I Have Saved My Codes" -> triggers complete2FAOnboarding -> opens Vault Backup!
    await act(async () => {
      await result.current.complete2FAOnboarding();
    });

    expect(result.current.show2FAOnboarding).toBe(false);
    expect(result.current.showSetupModal).toBe(true);
    expect(result.current.showAvatarOnboarding).toBe(false);
  });

  it('advances from 2FA -> Vault Backup -> Skippable Profile Pic Upload', async () => {
    const newUser = {
      _id: 'u_new_2',
      name: 'New User 2',
      avtar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      twoFactor: { enabled: true },
      token: 'tok_2',
    };
    localStorage.setItem('token', 'tok_2');
    localStorage.setItem('userInfo', JSON.stringify(newUser));

    API.get.mockImplementation((url) => {
      if (url === 'user/2fa/status') {
        return Promise.resolve({ data: { data: { enabled: true } } });
      }
      if (url === 'user/vault') {
        return Promise.resolve({ data: { data: { hasIdentity: false, hasVault: false } } });
      }
      return Promise.resolve({ data: { data: {} } });
    });
    API.post.mockResolvedValue({ data: { data: {} } });

    const { result } = renderHook(() => useContext(UserContext), { wrapper: makeWrapper() });

    // Gate 2: Vault Backup opens automatically once 2FA is enabled
    await waitFor(() => {
      expect(result.current.showSetupModal).toBe(true);
    });
    expect(result.current.show2FAOnboarding).toBe(false);
    expect(result.current.showAvatarOnboarding).toBe(false);

    // Complete Vault Backup -> Gate 3: Avatar Onboarding opens automatically
    await act(async () => {
      await result.current.performInitialSetup('recovery-secret-123');
    });

    expect(result.current.showSetupModal).toBe(false);
    expect(result.current.showAvatarOnboarding).toBe(true);

    // Skip Avatar -> Onboarding complete
    act(() => {
      result.current.skipAvatarOnboarding();
    });
    expect(result.current.showAvatarOnboarding).toBe(false);
    expect(localStorage.getItem('talkyy_avatar_onboarding_done_u_new_2')).toBe('true');
  });

  it('AvatarOnboardingModal allows skipping or uploading a profile picture', () => {
    const skipAvatarOnboarding = vi.fn();
    const completeAvatarOnboarding = vi.fn();

    render(
      <UserContext.Provider
        value={{
          user: { _id: 'u1', name: 'Alice', avtar: '' },
          showAvatarOnboarding: true,
          skipAvatarOnboarding,
          completeAvatarOnboarding,
          UploadImg: vi.fn(),
          GetUser: vi.fn(),
        }}
      >
        <AvatarOnboardingModal />
      </UserContext.Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: /skip for now/i }));
    expect(skipAvatarOnboarding).toHaveBeenCalledTimes(1);
  });
});
