import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IUserDoc extends Document {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}

const UserSchema = new Schema<IUserDoc>({
  id: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, index: true },
  passwordHash: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

export interface IMeetingDoc extends Document {
  id: string;
  ownerId: string;
  title: string;
  language: string;
  status: 'idle' | 'recording' | 'processing' | 'completed' | 'failed';
  startedAt: Date | null;
  endedAt: Date | null;
  durationSeconds: number;
  audioFilename: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const MeetingSchema = new Schema<IMeetingDoc>(
  {
    id: { type: String, required: true, unique: true, index: true },
    ownerId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    language: { type: String, default: 'en' },
    status: { type: String, default: 'idle' },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: 0 },
    audioFilename: { type: String, default: null },
  },
  { timestamps: true }
);

export interface ITranscriptSegmentDoc extends Document {
  id: string;
  meetingId: string;
  speakerKey: string;
  source: 'mic' | 'tab';
  text: string;
  startTime: number;
  endTime: number;
  confidence?: number;
  isFinal: boolean;
  createdAt: Date;
}

const TranscriptSegmentSchema = new Schema<ITranscriptSegmentDoc>({
  id: { type: String, required: true, unique: true, index: true },
  meetingId: { type: String, required: true, index: true },
  speakerKey: { type: String, required: true },
  source: { type: String, enum: ['mic', 'tab'], default: 'mic' },
  text: { type: String, required: true },
  startTime: { type: Number, required: true },
  endTime: { type: Number, required: true },
  confidence: { type: Number },
  isFinal: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

export interface ISpeakerDoc extends Document {
  id: string;
  meetingId: string;
  speakerKey: string;
  displayName: string;
  source: 'mic' | 'tab';
  color: string;
}

const SpeakerSchema = new Schema<ISpeakerDoc>({
  id: { type: String, required: true, unique: true, index: true },
  meetingId: { type: String, required: true, index: true },
  speakerKey: { type: String, required: true },
  displayName: { type: String, required: true },
  source: { type: String, enum: ['mic', 'tab'], default: 'mic' },
  color: { type: String, required: true },
});
SpeakerSchema.index({ meetingId: 1, speakerKey: 1 }, { unique: true });

export interface IMeetingNoteDoc extends Document {
  id: string;
  meetingId: string;
  summary: string;
  keyPoints: string[];
  decisions: unknown[];
  actionItems: unknown[];
  provider: string;
  generatedAt: Date;
}

const MeetingNoteSchema = new Schema<IMeetingNoteDoc>({
  id: { type: String, required: true, unique: true, index: true },
  meetingId: { type: String, required: true, unique: true, index: true },
  summary: { type: String, default: '' },
  keyPoints: [{ type: String }],
  decisions: [{ type: Schema.Types.Mixed }],
  actionItems: [{ type: Schema.Types.Mixed }],
  provider: { type: String, default: 'local-extractive' },
  generatedAt: { type: Date, default: Date.now },
});

export interface IHighlightDoc extends Document {
  id: string;
  meetingId: string;
  timestamp: number;
  note: string;
  segmentId?: string;
  createdAt: Date;
}

const HighlightSchema = new Schema<IHighlightDoc>({
  id: { type: String, required: true, unique: true, index: true },
  meetingId: { type: String, required: true, index: true },
  timestamp: { type: Number, required: true },
  note: { type: String, default: '' },
  segmentId: { type: String },
  createdAt: { type: Date, default: Date.now },
});

export interface IShareDoc extends Document {
  id: string;
  meetingId: string;
  tokenHash: string;
  includeAudio: boolean;
  isActive: boolean;
  expiresAt: Date | null;
  createdAt: Date;
}

const ShareSchema = new Schema<IShareDoc>({
  id: { type: String, required: true, unique: true, index: true },
  meetingId: { type: String, required: true, index: true },
  tokenHash: { type: String, required: true, unique: true, index: true },
  includeAudio: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  expiresAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

export const UserModel: Model<IUserDoc> =
  (mongoose.models.User as Model<IUserDoc>) || mongoose.model<IUserDoc>('User', UserSchema);
export const MeetingModel: Model<IMeetingDoc> =
  (mongoose.models.Meeting as Model<IMeetingDoc>) || mongoose.model<IMeetingDoc>('Meeting', MeetingSchema);
export const TranscriptSegmentModel: Model<ITranscriptSegmentDoc> =
  (mongoose.models.TranscriptSegment as Model<ITranscriptSegmentDoc>) ||
  mongoose.model<ITranscriptSegmentDoc>('TranscriptSegment', TranscriptSegmentSchema);
export const SpeakerModel: Model<ISpeakerDoc> =
  (mongoose.models.Speaker as Model<ISpeakerDoc>) || mongoose.model<ISpeakerDoc>('Speaker', SpeakerSchema);
export const MeetingNoteModel: Model<IMeetingNoteDoc> =
  (mongoose.models.MeetingNote as Model<IMeetingNoteDoc>) ||
  mongoose.model<IMeetingNoteDoc>('MeetingNote', MeetingNoteSchema);
export const HighlightModel: Model<IHighlightDoc> =
  (mongoose.models.Highlight as Model<IHighlightDoc>) ||
  mongoose.model<IHighlightDoc>('Highlight', HighlightSchema);
export const ShareModel: Model<IShareDoc> =
  (mongoose.models.Share as Model<IShareDoc>) || mongoose.model<IShareDoc>('Share', ShareSchema);
