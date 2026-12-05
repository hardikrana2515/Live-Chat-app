import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import ChatRoom from '../models/Chatroom.model.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_vitest';

describe('Phase 6 Group Admin, ObjectId & Query Bound QA Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects addtoGroup when UserIdlist contains an invalid ObjectId (400 instead of 500)', async () => {
    vi.spyOn(ChatRoom, 'findById').mockResolvedValue({
      _id: '507f1f77bcf86cd799439031',
      isGroup: true,
      admins: ['507f1f77bcf86cd799439011'],
      creator: '507f1f77bcf86cd799439011',
      members: ['507f1f77bcf86cd799439011'],
    });

    const { addtoGroup } = await import('../controller/Chat.controller.js');
    const app = express();
    app.use(express.json());
    app.put('/addtoGroup', (req, res, next) => { req.user = { _id: '507f1f77bcf86cd799439011' }; next(); }, addtoGroup);
    app.use((err, req, res, _next) => res.status(500).json({ message: err.message }));

    const res = await request(app)
      .put('/addtoGroup')
      .send({ chatId: '507f1f77bcf86cd799439031', UserIdlist: ['not-an-object-id'] });

    expect(res.status).toBe(400);
  });

  it('allows group creator in RemovefromGroup even if omitted from admins array', async () => {
    const creatorId = '507f1f77bcf86cd799439011';
    const memberId = '507f1f77bcf86cd799439012';
    const chatId = '507f1f77bcf86cd799439031';

    const mockChat = {
      _id: chatId,
      isGroup: true,
      creator: creatorId,
      admins: [],
      members: [creatorId, memberId],
      save: vi.fn(async () => {}),
    };

    const populatedChat = {
      _id: chatId,
      isGroup: true,
      creator: { _id: creatorId },
      admins: [],
      members: [{ _id: creatorId }],
    };

    const findByIdSpy = vi.spyOn(ChatRoom, 'findById');
    findByIdSpy.mockResolvedValueOnce(mockChat);
    findByIdSpy.mockReturnValueOnce({
      populate: vi.fn().mockReturnValue({
        populate: vi.fn().mockReturnValue({
          populate: vi.fn().mockResolvedValue(populatedChat),
        }),
      }),
    });

    const { RemovefromGroup } = await import('../controller/Chat.controller.js');
    const app = express();
    app.use(express.json());
    app.put('/remove', (req, res, next) => { req.user = { _id: creatorId }; next(); }, RemovefromGroup);

    const res = await request(app)
      .put('/remove')
      .send({ chatId, UserId: memberId });

    expect(res.status).toBe(200);
  });

  it('rejects UpdateGroupKeys non-merge overwrite when groupKeys already exist without rotate: true', async () => {
    const adminId = '507f1f77bcf86cd799439011';
    const chatId = '507f1f77bcf86cd799439031';

    vi.spyOn(ChatRoom, 'findById').mockResolvedValue({
      _id: chatId,
      isGroup: true,
      creator: adminId,
      admins: [adminId],
      members: [adminId],
      groupKeys: { [adminId]: { by: adminId, byKey: 'pk', key: 'wrapped' } },
    });

    const { UpdateGroupKeys } = await import('../controller/Chat.controller.js');
    const app = express();
    app.use(express.json());
    app.put('/groupkey', (req, res, next) => { req.user = { _id: adminId }; next(); }, UpdateGroupKeys);

    const res = await request(app)
      .put('/groupkey')
      .send({
        chatId,
        merge: false,
        groupKeys: { [adminId]: { by: adminId, byKey: 'pk', key: 'new_wrapped' } },
      });

    expect(res.status).toBe(409);
  });
});
