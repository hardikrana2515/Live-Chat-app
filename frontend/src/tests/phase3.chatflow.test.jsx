import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useContext } from 'react';
import MessageState from '../contexts/MessageContext/MessageState.jsx';
import messageContext from '../contexts/MessageContext/messageContext.js';
import UserContext from '../contexts/UserContext/userContext.js';
import SocketContext from '../contexts/Socket.io.Context/socket.Context.js';
import API from '../contexts/Api.js';

vi.mock('../contexts/Api.js', () => ({
  default: {
    post: vi.fn(),
    put: vi.fn(),
  },
  getApiBaseUrl: () => 'http://localhost:4000',
  getSafeMediaUrl: (u) => u,
}));

vi.mock('../utils/EncryptionUtils.js', () => ({
  decryptMessage: (m) => m,
}));

vi.mock('../utils/cryptoKeys.js', () => ({
  ensureChatKey: vi.fn(async () => null),
}));

describe('Phase 3 Frontend Chat Flow & Race Guard QA Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const wrapper = ({ children }) => (
    <UserContext.Provider value={{ user: { _id: 'u1' } }}>
      <SocketContext.Provider value={{ socket: { current: null } }}>
        <MessageState>{children}</MessageState>
      </SocketContext.Provider>
    </UserContext.Provider>
  );

  it('deduplicates message in Send when Socket.IO echo already added the same _id', async () => {
    API.post.mockResolvedValueOnce({
      data: {
        data: { _id: 'm1', message: 'hello', chatId: 'c1' },
      },
    });

    const { result } = renderHook(() => useContext(messageContext), { wrapper });

    // Simulate Socket.IO "message received" arriving before HTTP Send resolves
    act(() => {
      result.current.setAllmsg([{ _id: 'm1', message: 'hello', chatId: 'c1' }]);
    });

    await act(async () => {
      await result.current.Send('hello', null, 'c1', null, 'idem-1');
    });

    expect(result.current.Allmsg).toHaveLength(1);
    const [, sentFormData] = API.post.mock.calls[0];
    expect(sentFormData.get('idempotencyKey')).toBe('idem-1');
  });

  it('ignores stale AllMessages response when user switches to another chat', async () => {
    let resolveChatA;
    API.post.mockImplementation((_url, body) => {
      if (body?.chatId === 'chatA') {
        return new Promise((resolve) => {
          resolveChatA = resolve;
        });
      }
      return Promise.resolve({
        data: {
          data: {
            messages: [{ _id: 'msgB', message: 'From B', chatId: 'chatB' }],
            hasMore: false,
          },
        },
      });
    });

    const { result } = renderHook(() => useContext(messageContext), { wrapper });

    let promiseA;
    await act(async () => {
      promiseA = result.current.AllMessages('chatA');
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.AllMessages('chatB');
    });

    expect(result.current.Allmsg.map((m) => m._id)).toEqual(['msgB']);

    if (resolveChatA) {
      await act(async () => {
        resolveChatA({
          data: {
            data: {
              messages: [{ _id: 'msgA', message: 'From A', chatId: 'chatA' }],
              hasMore: false,
            },
          },
        });
        await promiseA;
      });
    }

    // Chat B's messages must NOT be overwritten by stale Chat A response
    expect(result.current.Allmsg.map((m) => m._id)).toEqual(['msgB']);
  });
});
