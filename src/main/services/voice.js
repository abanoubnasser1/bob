// Talk to Bob: Gemini Live (native audio) over a WebSocket.
// The renderer streams the mic as 16 kHz PCM, Gemini answers with 24 kHz PCM audio,
// and can call the same tools as the chat (football, music, focus, notes...).
// Free key: https://aistudio.google.com/apikey  ->  config.json "gemini": { "apiKey": "..." }
const EventEmitter = require('events');
const WebSocket = require('ws');
const { config } = require('../config');
const brain = require('./brain');

const URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const key = () => config.gemini?.apiKey || process.env.GEMINI_API_KEY || '';
const IDLE_MS = () => (config.voice?.idleSeconds || 25) * 1000; // hang up after this much quiet

// Claude-style JSON schema -> Gemini OpenAPI schema (uppercase types)
function schema(s) {
  if (!s || typeof s !== 'object') return s;
  const out = {};
  if (s.type) out.type = String(s.type).toUpperCase();
  if (s.description) out.description = s.description;
  if (s.enum) out.enum = s.enum;
  if (s.items) out.items = schema(s.items);
  if (s.properties) {
    out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, schema(v)]));
    if (s.required?.length) out.required = s.required;
  }
  return out;
}
const declarations = () => [...brain.TOOLS.map((t) => {
  const d = { name: t.name, description: t.description };
  if (Object.keys(t.input_schema.properties || {}).length) d.parameters = schema(t.input_schema);
  return d;
}), { name: 'end_call', description: 'اقفل المكالمة الصوتية. استخدمها لما المستخدم يشكرك أو يودّعك أو يقول خلاص/كفاية/اقفل/سلام/باي أو أي حاجة معناها إنه خلّص كلام.' }];

// "thanks", "bye", "that's it"... said on its own = hang up (even if the model forgets to call end_call)
const BYE = /(شكر|متشكر|ميرسي|تسلم|سلام|باي|خلاص|كفاي[هة]|اقفل|مع السلام|thanks?|thank you|bye|goodbye|that'?s all)/i;
const isBye = (t) => BYE.test(t) && t.trim().split(/\s+/).length <= 4;

const SYSTEM = () => `${brain.system()}
انت دلوقتي بتتكلم بالصوت. اتكلم مصري عامي طبيعي زي صاحب، وردودك قصيرة (جملة أو اتنين)، من غير إيموجي ولا رموز ولا لينكات.
لو أداة رجعت كلام طويل، لخّصه في جملتين بالكلام. لو المستخدم شكرك أو ودّعك أو قال "خلاص" أو "شكراً" أو "سلام" أو "اقفل"، ودّعه في كلمتين ونادي end_call عشان تقفل.`;

class Voice extends EventEmitter {
  constructor() { super(); this.ws = null; this.state = 'off'; this.idle = null; this.speaking = false; this.heard = ''; this.hangup = false; }
  get active() { return this.state !== 'off'; }
  configured() { return Boolean(key()); }

  setState(s) { if (s !== this.state) { this.state = s; this.emit('state', s); } }
  touch() { clearTimeout(this.idle); this.idle = setTimeout(() => this.stop('idle'), IDLE_MS()); }

  start(handlers) {
    if (this.ws) return;
    if (!key()) { this.emit('error', 'nokey'); return; }
    this.handlers = handlers; this.heard = ''; this.hangup = false;
    this.setState('connecting');
    const ws = new WebSocket(`${URL}?key=${encodeURIComponent(key())}`);
    this.ws = ws;
    ws.on('open', () => {
      const v = config.voice || {};
      this.send({
        setup: {
          model: `models/${v.model || 'gemini-4-live'}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: v.voiceName || 'Puck' } } },
          },
          systemInstruction: { parts: [{ text: SYSTEM() }] },
          tools: [{ functionDeclarations: declarations() }],
          // music in the room shouldn't count as you talking: harder to start a turn, quicker to end it
          realtimeInputConfig: { automaticActivityDetection: { startOfSpeechSensitivity: 'START_SENSITIVITY_LOW', endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', silenceDurationMs: 600 } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: { slidingWindow: {} },
        },
      });
    });
    ws.on('message', (buf) => { let m; try { m = JSON.parse(buf.toString()); } catch { return; } this.onMessage(m); });
    ws.on('close', (code, reason) => {
      const why = reason?.toString();
      if (this.ws === ws) { this.ws = null; clearTimeout(this.idle); this.setState('off'); }
      if (code !== 1000 && why) this.emit('error', why);
    });
    ws.on('error', (e) => this.emit('error', e.message));
  }

  stop() {
    clearTimeout(this.idle);
    const ws = this.ws; this.ws = null;
    if (ws) try { ws.close(1000); } catch {}
    this.speaking = false;
    this.setState('off');
  }

  send(obj) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj)); }

  // base64 PCM16 @16 kHz from the renderer
  audio(b64) {
    if (this.state === 'off' || this.state === 'connecting') return;
    if (this.speaking && !config.voice?.bargeIn) return; // don't let Bob hear himself through the speakers
    this.send({ realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } } });
  }
  audioEnd() { this.send({ realtimeInput: { audioStreamEnd: true } }); }

  async onMessage(m) {
    if (!this.ws) return; // already hung up
    if (m.setupComplete) { this.setState('listening'); this.touch(); this.emit('ready'); return; }
    if (m.goAway) { this.emit('error', 'goaway'); return; }
    const sc = m.serverContent;
    if (sc) {
      if (sc.inputTranscription?.text) { this.touch(); this.heard += sc.inputTranscription.text; this.emit('you', sc.inputTranscription.text); }
      if (sc.outputTranscription?.text) this.emit('bob', sc.outputTranscription.text);
      for (const p of sc.modelTurn?.parts || []) {
        if (p.inlineData?.data) {
          if (!this.speaking) { this.speaking = true; this.setState('speaking'); }
          this.emit('audio', p.inlineData.data);
        }
      }
      if (sc.interrupted) { this.speaking = false; this.emit('interrupted'); this.setState('listening'); }
      if (sc.turnComplete) {
        if (isBye(this.heard)) this.hangup = true;
        this.heard = ''; this.emit('turn'); this.touch();
        if (this.hangup && !this.speaking) setTimeout(() => this.stop(), 300); // nothing left to say -> hang up now
      }
    }
    if (m.toolCall?.functionCalls?.length) {
      const onlyBye = m.toolCall.functionCalls.every((fc) => fc.name === 'end_call');
      if (!onlyBye) this.setState('thinking');
      this.touch();
      const functionResponses = [];
      for (const fc of m.toolCall.functionCalls) {
        if (fc.name === 'end_call') {
          this.hangup = true;
          functionResponses.push({ id: fc.id, name: fc.name, response: { result: 'المكالمة اتقفلت' } });
          // whatever he's still saying finishes playing (playbackDone hangs up); if he's quiet, hang up now
          setTimeout(() => { if (this.hangup && !this.speaking) this.stop(); }, 1200);
          continue;
        }
        this.emit('tool', fc.name);
        let result;
        try {
          const h = this.handlers?.[fc.name];
          result = h ? await h(fc.args || {}) : 'الأداة دي مش موجودة';
        } catch (e) { result = `حصلت مشكلة: ${e.message}`; }
        functionResponses.push({ id: fc.id, name: fc.name, response: { result: String(result).slice(0, 4000) } });
        try { require('fs').appendFileSync(require('path').join(require('../config').DATA_DIR, 'voice.log'), `${new Date().toISOString()} ${fc.name} ${JSON.stringify(fc.args || {})} -> ${String(result).slice(0, 120).replace(/\n/g, ' ')}\n`); } catch {} // which tools the voice used (debug)
      }
      this.send({ toolResponse: { functionResponses } });
    }
  }

  // the renderer tells us when the last audio chunk actually finished playing
  playbackDone() {
    if (!this.speaking) return;
    this.speaking = false;
    if (this.hangup) { this.stop(); return; } // he said bye -> hang up after the last word
    if (this.active) this.setState('listening'); this.touch();
  }
}

module.exports = new Voice();
