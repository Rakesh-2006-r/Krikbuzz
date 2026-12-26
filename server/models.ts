import mongoose, { Schema } from 'mongoose';
import type {
  BallEvent,
  ChatMessage,
  InningsSummary,
  MatchInfo,
  PredictionRecord,
  StoredUser,
} from '../src/lib/types';

const UserSchema = new Schema<StoredUser>(
  {
    id: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan', required: true },
    passwordHash: { type: String, required: true },
    passwordChangedAt: { type: String, required: false },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);

const TeamSchema = new Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    color: { type: String, required: true },
    players: { type: [String], required: true },
    bowlers: { type: [String], required: true },
  },
  { _id: false },
);

const MatchSchema = new Schema<MatchInfo>(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    series: { type: String, required: true },
    venue: { type: String, required: true },
    format: { type: String, required: true },
    totalOvers: { type: Number, required: true },
    teamA: { type: TeamSchema, required: true },
    teamB: { type: TeamSchema, required: true },
    status: { type: String, enum: ['live', 'completed', 'upcoming'], required: true },
    toss: { type: String, required: true },
    isSimulated: { type: Boolean, default: false },
    seasonCycle: { type: Number, default: 1 },
    paused: { type: Boolean, default: false },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false },
);

const BallSchema = new Schema<BallEvent>(
  {
    seq: { type: Number, required: true },
    matchId: { type: String, required: true, index: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    overDisplay: { type: String, required: true },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    runsOffBat: { type: Number, required: true },
    extraRuns: { type: Number, required: true },
    totalRuns: { type: Number, required: true },
    extraType: { type: String, enum: ['none', 'wide', 'no_ball', 'bye', 'leg_bye'], required: true },
    isLegal: { type: Boolean, required: true },
    isWicket: { type: Boolean, required: true },
    wicketType: {
      type: String,
      enum: ['bowled', 'caught', 'lbw', 'run_out', 'stumped'],
      required: false,
    },
    dismissedBatter: { type: String, required: false },
    fielder: { type: String, required: false },
    commentary: { type: String, required: true },
    commentarySource: { type: String, enum: ['pending', 'ai', 'system'], required: true },
    timestamp: { type: String, required: true },
  },
  { versionKey: false },
);
BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });

const PredictionSchema = new Schema<PredictionRecord>(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    status: { type: String, enum: ['pending', 'scored'], default: 'pending', required: true },
    actualRuns: { type: Number, required: false },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+'], required: false },
    pointsAwarded: { type: Number, required: false },
    createdAt: { type: String, required: true },
    scoredAt: { type: String, required: false },
  },
  { versionKey: false },
);
// Guarantees at most one prediction per fan per over at the database level
PredictionSchema.index({ matchId: 1, innings: 1, over: 1, userId: 1 }, { unique: true });

const ChatMessageSchema = new Schema<ChatMessage>(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], required: true },
    text: { type: String, required: true },
    timestamp: { type: String, required: true },
  },
  { versionKey: false },
);
ChatMessageSchema.index({ matchId: 1, timestamp: -1 });

const InningsSummarySchema = new Schema<InningsSummary>(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, required: true },
    finalScore: { type: String, required: true },
    headline: { type: String, required: true },
    highlights: { type: [String], required: true },
    source: { type: String, enum: ['ai', 'system'], required: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false },
);
InningsSummarySchema.index({ matchId: 1, innings: 1 }, { unique: true });

export const UserModel =
  (mongoose.models.User as mongoose.Model<StoredUser>) ||
  mongoose.model<StoredUser>('User', UserSchema);

export const MatchModel =
  (mongoose.models.Match as mongoose.Model<MatchInfo>) ||
  mongoose.model<MatchInfo>('Match', MatchSchema);

export const BallModel =
  (mongoose.models.Ball as mongoose.Model<BallEvent>) ||
  mongoose.model<BallEvent>('Ball', BallSchema);

export const PredictionModel =
  (mongoose.models.Prediction as mongoose.Model<PredictionRecord>) ||
  mongoose.model<PredictionRecord>('Prediction', PredictionSchema);

export const ChatMessageModel =
  (mongoose.models.ChatMessage as mongoose.Model<ChatMessage>) ||
  mongoose.model<ChatMessage>('ChatMessage', ChatMessageSchema);

export const InningsSummaryModel =
  (mongoose.models.InningsSummary as mongoose.Model<InningsSummary>) ||
  mongoose.model<InningsSummary>('InningsSummary', InningsSummarySchema);
