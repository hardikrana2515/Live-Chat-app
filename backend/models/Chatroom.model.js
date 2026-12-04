import mongoose from "mongoose";

const chatRoomSchema = mongoose.Schema(
  {
    chatname: {
      type: String,
      default: "",
      trim: true,
      maxlength: 100,
    },
    isGroup: {
      type: Boolean,
      default: false,
    },
    directKey: {
      type: String,
      default: undefined,
    },
    members: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    admins: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    creator: {
      type : mongoose.Schema.Types.ObjectId,
      ref : "User"
    },
    groupIcon: {
      type: String,
      default: "",
    },
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
    },
    groupKeys: {
      type: mongoose.Schema.Types.Mixed,
      default: undefined,
    },
  },
  {
    timestamps: true,
  }
);

chatRoomSchema.index(
  { directKey: 1 },
  { unique: true, partialFilterExpression: { isGroup: false, directKey: { $type: "string" } } }
);
chatRoomSchema.index({ members: 1, updatedAt: -1 });

const ChatRoom = mongoose.model("ChatRoom", chatRoomSchema);

export default ChatRoom;
