import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import Message from '../models/Message.model.js';
import ChatRoom from '../models/Chatroom.model.js';
import User from '../models/user.model.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_vitest';

describe('Phase 3 Idempotency, Indexes & Server-Authoritative Socket QA Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Unique Indexes for Idempotency & 1-to-1 Chat Deduplication', () => {
    it('defines compound unique partial index on Message (Sender, chatId, idempotencyKey) and pagination index (chatId, _id)', () => {
      const indexes = Message.schema.indexes();
      const hasIdempotencyUnique = indexes.some(
        ([fields, opts]) =>
          fields.Sender === 1 &&
          fields.chatId === 1 &&
          fields.idempotencyKey === 1 &&
          opts.unique === true
      );
      const hasPaginationIndex = indexes.some(
        ([fields]) => fields.chatId === 1 && fields._id === -1
      );

      expect(hasIdempotencyUnique).toBe(true);
      expect(hasPaginationIndex).toBe(true);
    });

    it('defines unique partial index on ChatRoom.directKey and (members, updatedAt)', () => {
      const indexes = ChatRoom.schema.indexes();
      const hasDirectKeyUnique = indexes.some(
        ([fields, opts]) => fields.directKey === 1 && opts.unique === true
      );
      const hasMembersIndex = indexes.some(
        ([fields]) => fields.members === 1 && fields.updatedAt === -1
      );

      expect(hasDirectKeyUnique).toBe(true);
      expect(hasMembersIndex).toBe(true);
    });
  });

  describe('2. votePoll Non-Integer & NaN Option Index Validation', () => {
    it('rejects NaN and float optionIndex (1.5) with 400', async () => {
      vi.spyOn(Message, 'findById').mockResolvedValue({
        _id: '507f1f77bcf86cd799439021',
        chatId: '507f1f77bcf86cd799439031',
        isDeleted: false,
        poll: {
          question: 'Q?',
          options: [{ text: 'A', votes: [] }, { text: 'B', votes: [] }],
        },
      });

      const { votePoll } = await import('../controller/message.controller.js');
      const app = express();
      app.use(express.json());
      app.put(
        '/vote',
        (req, res, next) => {
          req.user = { _id: '507f1f77bcf86cd799439011' };
          next();
        },
        votePoll
      );

      const resFloat = await request(app)
        .put('/vote')
        .send({ messageId: '507f1f77bcf86cd799439021', optionIndex: 1.5 });
      expect(resFloat.status).toBe(400);

      const resNull = await request(app)
        .put('/vote')
        .send({ messageId: '507f1f77bcf86cd799439021', optionIndex: null });
      expect(resNull.status).toBe(400);
    });
  });

  describe('3. Server-Authoritative Socket.IO Broadcasts from HTTP Controllers', () => {
    it('emits "message received" from sendMessage controller to other chat members', async () => {
      const emitMock = vi.fn();
      const toMock = vi.fn(() => ({ emit: emitMock }));

      const senderId = '507f1f77bcf86cd799439011';
      const peerId = '507f1f77bcf86cd799439012';
      const chatId = '507f1f77bcf86cd799439031';

      vi.spyOn(Message, 'findOne').mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockResolvedValue(null),
        }),
      });
      vi.spyOn(ChatRoom, 'findById').mockResolvedValue({
        _id: chatId,
        isGroup: false,
        members: [senderId, peerId],
      });
      vi.spyOn(User, 'findById').mockResolvedValue({ _id: peerId, blockedUsers: [] });
      vi.spyOn(ChatRoom, 'findByIdAndUpdate').mockResolvedValue({});
      vi.spyOn(Message, 'create').mockResolvedValue({ _id: '507f1f77bcf86cd799439099' });

      const populatedDoc = {
        _id: '507f1f77bcf86cd799439099',
        Sender: { _id: senderId, name: 'Alice' },
        message: 'hi',
        chatId: {
          _id: chatId,
          members: [{ _id: senderId }, { _id: peerId }],
        },
        toObject() {
          return { ...this };
        },
      };
      vi.spyOn(Message, 'findById').mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockResolvedValue(populatedDoc),
        }),
      });

      const { sendMessage } = await import('../controller/message.controller.js');
      const app = express();
      app.use(express.json());
      app.set('io', { to: toMock });
      app.post(
        '/send',
        (req, res, next) => {
          req.user = { _id: senderId };
          next();
        },
        sendMessage
      );

      const res = await request(app)
        .post('/send')
        .send({ chatId, message: 'hi', idempotencyKey: 'idem-1' });

      expect(res.status).toBe(200);
      expect(toMock).toHaveBeenCalledWith(peerId);
      expect(emitMock).toHaveBeenCalledWith('message received', expect.objectContaining({ _id: '507f1f77bcf86cd799439099' }));
    });
  });
});
