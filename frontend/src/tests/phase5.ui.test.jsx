import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatBox from '../components/Chatbox.jsx';
import ChatContext from '../contexts/ChatContext/chatcontext.js';
import SocketContext from '../contexts/Socket.io.Context/socket.Context.js';
import GroupSetting from '../components/GroupSetting.jsx';

vi.mock('../components/Message.jsx', () => ({ default: () => <div>MockMessage</div> }));
vi.mock('../components/TypingIndicator.jsx', () => ({ default: () => null }));
vi.mock('../components/Addmember.jsx', () => ({ default: () => null }));
vi.mock('../contexts/Api.js', () => ({
  default: { put: vi.fn(), post: vi.fn(), get: vi.fn() },
  getApiBaseUrl: () => 'http://localhost:4000',
  getSafeMediaUrl: (u) => u || '/avtar.png',
}));

describe('Phase 5 UI/UX & Component Reliability QA Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ChatBox sets modalType ("delete" / "leave") before opening Yesmodal for group actions', () => {
    const setYesmodal = vi.fn();
    const setModalType = vi.fn();

    render(
      <SocketContext.Provider value={{ socket: { current: null }, onlineUsers: [], isConnected: false }}>
        <ChatContext.Provider
          value={{
            user: { _id: 'u1', blockedUsers: [] },
            selectedchat: {
              _id: 'g1',
              isGroup: true,
              chatname: 'Team',
              creator: { _id: 'u1' },
              members: [{ _id: 'u1', name: 'Alice' }],
            },
            setSelectedchat: vi.fn(),
            setChatmodal: vi.fn(),
            setSettingmodal: vi.fn(),
            setYesmodal,
            handleUnblock: vi.fn(),
            setModalType,
          }}
        >
          <ChatBox onStartCall={vi.fn()} />
        </ChatContext.Provider>
      </SocketContext.Provider>
    );

    fireEvent.click(screen.getByText('Delete Group'));
    expect(setModalType).toHaveBeenCalledWith('delete');
    expect(setYesmodal).toHaveBeenCalledWith(true);
  });

  it('GroupSetting allows clearing the group name input to empty string while editing', () => {
    render(
      <ChatContext.Provider
        value={{
          user: { _id: 'u1' },
          selectedchat: {
            _id: 'g1',
            isGroup: true,
            chatname: 'Original Name',
            creator: { _id: 'u1' },
            admins: [{ _id: 'u1' }],
            members: [{ _id: 'u1', name: 'Alice' }],
          },
          setSettingmodal: vi.fn(),
          RenameGroup: vi.fn(),
          RemoveFromGroup: vi.fn(),
          AddinGroup: vi.fn(),
          MakeAdmin: vi.fn(),
          RemoveAdmin: vi.fn(),
          UploadGroupIcon: vi.fn(),
          Allchat: vi.fn(),
        }}
      >
        <GroupSetting />
      </ChatContext.Provider>
    );

    const input = screen.getByPlaceholderText('Original Name');
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
  });
});
