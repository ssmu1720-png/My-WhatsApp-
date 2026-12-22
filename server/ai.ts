import { GoogleGenAI } from '@google/genai';

const TEXT_MODEL = 'gemini-helium';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

let cachedAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;
let cachedKey = '';

function getApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    throw new Error(
      'AI features require GEMINI_API_KEY to be configured in Settings → Secrets.'
    );
  }
  return key;
}

function getAiClient(): GoogleGenAI {
  const key = getApiKey();
  if (!cachedAi || cachedKey !== key) {
    cachedKey = key;
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

function getAudioAiClient(): GoogleGenAI {
  getAiClient();
  return cachedAudioAi!;
}

function extractAiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err || 'AI request failed.');
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return new Error(
      'GEMINI_API_KEY looks invalid or lacks permission. Please verify it in Settings → Secrets.'
    );
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return new Error('AI rate limit reached. Please wait a moment and try again.');
  }
  return new Error(raw.slice(0, 260));
}

export interface ChatLineInput {
  sender: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
}

export interface SummaryResult {
  summary: string;
  keyPoints: string[];
  actionItems: string[];
}

export async function summarizeMessages(
  chatName: string,
  messages: ChatLineInput[]
): Promise<SummaryResult> {
  const cleanLines = messages
    .filter((m) => m.text && m.text.trim().length > 0)
    .slice(-80)
    .map((m) => `${m.fromMe ? 'Me' : m.sender}: ${m.text.trim().slice(0, 500)}`);

  if (cleanLines.length === 0) {
    throw new Error('There are no recent text messages in this chat to summarize.');
  }

  const ai = getAiClient();
  const prompt = `Summarize this WhatsApp conversation with "${chatName.slice(0, 80)}".
Return a clear concise summary paragraph, up to 5 key bullet points, and up to 4 action items/decisions (empty array if none).

Conversation:
${cleanLines.join('\n')}`;

  try {
    const interaction = await ai.interactions.create({
      model: TEXT_MODEL,
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            actionItems: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'keyPoints', 'actionItems'],
        },
      },
    } as never);

    const outText = String((interaction as { output_text?: string }).output_text ?? '').trim();
    const parsed = JSON.parse(outText) as Partial<SummaryResult>;
    return {
      summary: typeof parsed.summary === 'string' ? parsed.summary : outText,
      keyPoints: Array.isArray(parsed.keyPoints)
        ? parsed.keyPoints.map(String).filter(Boolean).slice(0, 6)
        : [],
      actionItems: Array.isArray(parsed.actionItems)
        ? parsed.actionItems.map(String).filter(Boolean).slice(0, 6)
        : [],
    };
  } catch (err) {
    throw extractAiError(err);
  }
}

export async function generateSmartReplies(
  chatName: string,
  messages: ChatLineInput[]
): Promise<string[]> {
  const cleanLines = messages
    .filter((m) => m.text && m.text.trim().length > 0)
    .slice(-12)
    .map((m) => `${m.fromMe ? 'Me' : m.sender}: ${m.text.trim().slice(0, 300)}`);

  if (cleanLines.length === 0) return [];

  const ai = getAiClient();
  const prompt = `Suggest 3 natural, short WhatsApp reply messages I can tap to send next in this chat with "${chatName.slice(0, 60)}". Each reply should be under 10 words, distinct in tone (e.g., affirmative, follow-up question, brief acknowledgment), and match the language of the latest message.

Recent messages:
${cleanLines.join('\n')}`;

  try {
    const interaction = await ai.interactions.create({
      model: TEXT_MODEL,
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            replies: { type: 'array', items: { type: 'string' } },
          },
          required: ['replies'],
        },
      },
    } as never);

    const outText = String((interaction as { output_text?: string }).output_text ?? '').trim();
    const parsed = JSON.parse(outText) as { replies?: unknown[] };
    if (!Array.isArray(parsed.replies)) return [];
    return parsed.replies
      .map((r) => String(r).trim())
      .filter((r) => r.length > 0 && r.length <= 120)
      .slice(0, 3);
  } catch (err) {
    throw extractAiError(err);
  }
}

export async function translateText(text: string, targetLanguage: string): Promise<string> {
  const clean = text.trim().slice(0, 4000);
  const lang = targetLanguage.trim().slice(0, 40) || 'English';
  if (!clean) throw new Error('Text is required for translation.');

  const ai = getAiClient();
  const prompt = `Translate the following WhatsApp message naturally into ${lang}. Preserve emojis, line breaks, and tone. Output ONLY the translated text with no quotes or preamble.

Message:
${clean}`;

  try {
    const interaction = await ai.interactions.create({
      model: TEXT_MODEL,
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'minimal' },
    } as never);

    const outText = String((interaction as { output_text?: string }).output_text ?? '').trim();
    if (!outText) throw new Error('Empty translation returned.');
    return outText;
  } catch (err) {
    throw extractAiError(err);
  }
}

export async function transcribeAudioBuffer(
  audioBuffer: Buffer,
  mimetype: string
): Promise<string> {
  if (!audioBuffer || audioBuffer.length === 0) {
    throw new Error('Voice note audio is empty.');
  }
  if (audioBuffer.length > MAX_AUDIO_BYTES) {
    throw new Error('Voice note is too large to transcribe (max 10 MB).');
  }

  const normalizedMime = (mimetype || 'audio/ogg').split(';')[0].trim().toLowerCase();
  const allowedMime = normalizedMime.startsWith('audio/') ? normalizedMime : 'audio/ogg';
  const audioAi = getAudioAiClient();

  try {
    const interaction = await audioAi.interactions.create({
      model: TRANSCRIBE_MODEL,
      store: false,
      input: [
        { type: 'text', text: 'Transcribe this voice message accurately in plain text.' },
        {
          type: 'audio',
          data: audioBuffer.toString('base64'),
          mime_type: allowedMime,
        },
      ],
    } as never);

    const outText = String((interaction as { output_text?: string }).output_text ?? '').trim();
    if (!outText) {
      throw new Error('No speech was detected in this voice note.');
    }
    return outText;
  } catch (err) {
    throw extractAiError(err);
  }
}
