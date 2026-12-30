'use strict';

/**
 * Attachment understanding for MineBots AI.
 *
 * Turns Discord attachments (current message, replied message, recent channel) into:
 *  - images: data URLs that are sent to the vision-language model as image_url parts
 *  - notes: text extracted from text/code files + audio transcripts + metadata
 *
 * Images       -> vision input (base64 data URL)
 * Video        -> frames extracted with ffmpeg -> vision input (+ optional audio transcript)
 * Audio/voice  -> transcoded with ffmpeg -> NVIDIA ASR transcript -> text note
 * Text/code    -> inlined (capped) into the prompt
 * Other files  -> metadata note (name/type/size)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const IMG_EXT = /\.(png|jpe?g|webp|gif|bmp|tiff?|avif)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac|webm|wma)$/i;
const VIDEO_EXT = /\.(mp4|mov|mkv|webm|avi|m4v|mpeg|mpg|3gp)$/i;
const TEXT_EXT = /\.(txt|md|markdown|json|jsonc|js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|cs|go|rs|rb|php|html?|css|scss|xml|ya?ml|toml|ini|cfg|conf|env|log|csv|tsv|srt|vtt|sql|sh|bat|ps1|gitignore)$/i;

const DEFAULTS = {
  maxImages: 6,
  maxImageBytes: 8 * 1024 * 1024,
  maxMediaBytes: 20 * 1024 * 1024,
  maxTextBytes: 512 * 1024,
  maxTextCharsPerFile: 6000,
  maxTotalTextChars: 12000,
};

function safeName(att) {
  return String((att && (att.name || att.filename)) || 'file').slice(0, 120);
}

function mimeOf(att) {
  return String((att && att.contentType) || '').split(';')[0].trim().toLowerCase();
}

function kindOf(att) {
  const mime = mimeOf(att);
  const name = safeName(att);
  if ((mime && mime.startsWith('image/')) || IMG_EXT.test(name)) return 'image';
  if ((mime && mime.startsWith('audio/')) || AUDIO_EXT.test(name)) return 'audio';
  if ((mime && mime.startsWith('video/')) || VIDEO_EXT.test(name)) return 'video';
  if (
    (mime && (mime.startsWith('text/') || /(json|xml|javascript|yaml|x-sh|sql|csv)/i.test(mime))) ||
    TEXT_EXT.test(name)
  ) {
    return 'text';
  }
  return 'file';
}

function humanSize(n) {
  const v = Number(n) || 0;
  if (v >= 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(2)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

function collectAttachments(...messages) {
  const out = [];
  const seen = new Set();
  for (const msg of messages) {
    if (!msg || !msg.attachments) continue;
    const list = typeof msg.attachments.values === 'function' ? [...msg.attachments.values()] : Array.isArray(msg.attachments) ? msg.attachments : [];
    for (const att of list) {
      if (!att) continue;
      const key = att.id || att.url || `${safeName(att)}:${att.size || 0}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(att);
    }
  }
  return out;
}

function findFfmpeg() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
  try {
    // eslint-disable-next-line global-require
    const p = require('ffmpeg-static');
    if (p) candidates.push(p);
  } catch {}
  candidates.push('ffmpeg');
  for (const c of candidates) {
    if (!c) continue;
    if (c.includes(path.sep) && !fs.existsSync(c)) continue;
    return c;
  }
  return 'ffmpeg';
}

function run(cmd, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = String(stderr || '').slice(0, 600);
        reject(err);
        return;
      }
      resolve(String(stdout || ''));
    });
  });
}

async function download(url, maxBytes, timeoutMs = 25000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > maxBytes) throw new Error(`file too large (${humanSize(len)})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`file too large (${humanSize(buf.length)})`);
  return buf;
}

function extFor(mime, fallback) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('gif')) return 'gif';
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('mp4')) return 'mp4';
  if (m.includes('webm')) return 'webm';
  if (m.includes('quicktime') || m.includes('mov')) return 'mov';
  return fallback || 'bin';
}

function normalizeBaseUrl(raw) {
  return String(raw || 'https://integrate.api.nvidia.com/v1')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '');
}

async function transcribeAudio(buffer, mime, opts) {
  const { apiKey, baseUrl, asrModels } = opts;
  if (!apiKey) throw new Error('ASR key not configured');
  const base = normalizeBaseUrl(baseUrl);
  let lastErr = null;
  for (const model of asrModels) {
    try {
      const form = new FormData();
      const type = mime || 'audio/wav';
      form.append('file', new Blob([buffer], { type }), `audio.${extFor(type, 'wav')}`);
      form.append('model', model);
      form.append('response_format', 'json');
      const res = await fetch(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(45000),
      });
      const text = await res.text();
      if (!res.ok) {
        lastErr = new Error(`ASR ${model} -> ${res.status}: ${text.slice(0, 140)}`);
        continue;
      }
      let json = null;
      try { json = JSON.parse(text); } catch {}
      const transcript = String((json && (json.text || json.transcript)) || (json ? '' : text) || '').trim();
      if (transcript) return { transcript, model };
      lastErr = new Error(`ASR ${model} returned empty transcript`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('ASR failed');
}

/**
 * @param {Array} attachments Discord attachment-like objects ({url, name, contentType, size})
 * @param {Object} opts { apiKey, baseUrl, asrModels, maxImages, ... }
 * @returns {Promise<{images:Array<{name:string,url:string}>, notes:string[], files:Array, summary:string}>}
 */
async function prepareAttachments(attachments, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const asrModels = Array.from(
    new Set(
      (o.asrModels || [
        process.env.NVIDIA_ASR_MODEL,
        'nvidia/parakeet-ctc-1.1b-asr',
        'openai/whisper-large-v3',
        'whisper-large-v3',
      ].filter(Boolean))
    )
  );
  const list = Array.isArray(attachments) ? attachments.filter(Boolean) : [];
  const result = { images: [], notes: [], files: [], summary: '', hadAttachments: list.length > 0 };
  if (!list.length) return result;

  const ffmpeg = findFfmpeg();
  let tmpDir = null;
  const tmp = () => {
    if (!tmpDir) tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mb-att-'));
    return tmpDir;
  };
  let textBudget = o.maxTotalTextChars;

  try {
    for (const att of list.slice(0, 10)) {
      const name = safeName(att);
      const kind = kindOf(att);
      const size = Number(att.size) || 0;
      const mime = mimeOf(att);
      const meta = { name, kind, size, type: mime || 'unknown' };
      result.files.push(meta);
      const label = `[${kind.toUpperCase()}] ${name} (${mime || 'unknown type'}${size ? `, ${humanSize(size)}` : ''})`;

      if (!att.url) {
        result.notes.push(`${label}: no download URL available.`);
        continue;
      }

      try {
        if (kind === 'image') {
          if (result.images.length >= o.maxImages) {
            result.notes.push(`${label}: attached (image limit reached, not opened).`);
            continue;
          }
          if (size && size > o.maxImageBytes) {
            result.notes.push(`${label}: image too large to open (${humanSize(size)}).`);
            continue;
          }
          const buf = await download(att.url, o.maxImageBytes);
          const type = mime && mime.startsWith('image/') ? mime : `image/${extFor(mime, 'png')}`;
          result.images.push({ name, url: `data:${type};base64,${buf.toString('base64')}` });
          result.notes.push(`${label}: image attached and visible to you.`);
          continue;
        }

        if (kind === 'text') {
          if (size && size > o.maxTextBytes) {
            result.notes.push(`${label}: text file too large to read.`);
            continue;
          }
          const buf = await download(att.url, o.maxTextBytes);
          let text = buf.toString('utf8').replace(/\u0000/g, '').trim();
          const cap = Math.min(o.maxTextCharsPerFile, Math.max(0, textBudget));
          if (cap <= 0) {
            result.notes.push(`${label}: text attached (prompt text budget reached).`);
            continue;
          }
          const clipped = text.length > cap ? `${text.slice(0, cap)}\n…(truncated)` : text;
          textBudget -= Math.min(text.length, cap);
          result.notes.push(`${label} contents:\n"""\n${clipped}\n"""`);
          continue;
        }

        if (kind === 'audio') {
          if (size && size > o.maxMediaBytes) {
            result.notes.push(`${label}: audio too large to process.`);
            continue;
          }
          const buf = await download(att.url, o.maxMediaBytes);
          const dir = tmp();
          const inFile = path.join(dir, `in-${Date.now()}-${Math.random().toString(36).slice(2)}.${extFor(mime, 'ogg')}`);
          const outFile = path.join(dir, `out-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`);
          fs.writeFileSync(inFile, buf);
          try {
            await run(ffmpeg, ['-y', '-i', inFile, '-vn', '-t', '180', '-ar', '16000', '-ac', '1', '-b:a', '48k', outFile], 60000);
          } catch (convErr) {
            // Try transcribing the original buffer directly (some formats work as-is).
            fs.copyFileSync(inFile, outFile.replace(/\.mp3$/, `.${extFor(mime, 'ogg')}`));
          }
          let audioBuf = null;
          let audioMime = 'audio/mpeg';
          if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) {
            audioBuf = fs.readFileSync(outFile);
            audioMime = 'audio/mpeg';
          } else {
            const direct = outFile.replace(/\.mp3$/, `.${extFor(mime, 'ogg')}`);
            if (fs.existsSync(direct)) {
              audioBuf = fs.readFileSync(direct);
              audioMime = mime || 'audio/ogg';
            } else {
              audioBuf = buf;
              audioMime = mime || 'audio/ogg';
            }
          }
          try {
            const { transcript, model } = await transcribeAudio(audioBuf, audioMime, { apiKey: o.apiKey, baseUrl: o.baseUrl, asrModels });
            result.notes.push(`${label}: audio transcript (${model}):\n"""\n${transcript.slice(0, 4000)}\n"""`);
          } catch (asrErr) {
            result.notes.push(`${label}: audio attached, but transcription failed (${String(asrErr.message || asrErr).slice(0, 180)}).`);
          }
          continue;
        }

        if (kind === 'video') {
          if (size && size > o.maxMediaBytes) {
            result.notes.push(`${label}: video too large to process.`);
            continue;
          }
          const buf = await download(att.url, o.maxMediaBytes);
          const dir = tmp();
          const inFile = path.join(dir, `vid-${Date.now()}-${Math.random().toString(36).slice(2)}.${extFor(mime, 'mp4')}`);
          fs.writeFileSync(inFile, buf);
          const framePattern = path.join(dir, `frame-${Date.now()}-%02d.jpg`);
          let frameFiles = [];
          try {
            await run(ffmpeg, ['-y', '-i', inFile, '-vf', 'fps=1/2,scale=640:-2', '-frames:v', '4', '-q:v', '4', framePattern], 60000);
            const d = path.dirname(framePattern);
            const base = path.basename(framePattern).replace('%02d', '');
            frameFiles = fs.readdirSync(d).filter((f) => f.startsWith(base) && f.endsWith('.jpg')).sort().map((f) => path.join(d, f));
          } catch (frameErr) {
            result.notes.push(`${label}: video frame extraction failed (${String(frameErr.message || frameErr).slice(0, 120)}).`);
          }
          for (const f of frameFiles) {
            if (result.images.length >= o.maxImages) break;
            const imgBuf = fs.readFileSync(f);
            result.images.push({ name: `${name} frame`, url: `data:image/jpeg;base64,${imgBuf.toString('base64')}` });
          }
          if (frameFiles.length) {
            result.notes.push(`${label}: video attached — ${frameFiles.length} frame(s) visible to you (sampled every ~2s).`);
          } else {
            result.notes.push(`${label}: video attached.`);
          }
          // Best-effort audio transcript from the video.
          const outAudio = path.join(dir, `vidaudio-${Date.now()}.mp3`);
          try {
            await run(ffmpeg, ['-y', '-i', inFile, '-vn', '-t', '120', '-ar', '16000', '-ac', '1', '-b:a', '48k', outAudio], 45000);
            if (fs.existsSync(outAudio) && fs.statSync(outAudio).size > 0) {
              const { transcript, model } = await transcribeAudio(fs.readFileSync(outAudio), 'audio/mpeg', { apiKey: o.apiKey, baseUrl: o.baseUrl, asrModels });
              result.notes.push(`${label}: video audio transcript (${model}):\n"""\n${transcript.slice(0, 3000)}\n"""`);
            }
          } catch {
            // Video has no audio or ASR unavailable — frames are still enough.
          }
          continue;
        }

        result.notes.push(`${label}: attached (${kind} file, contents not opened).`);
      } catch (err) {
        result.notes.push(`${label}: could not process (${String(err.message || err).slice(0, 160)}).`);
      }
    }
  } finally {
    if (tmpDir) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }

  if (result.files.length) {
    result.summary = `Attachments (${result.files.length}): ${result.files.map((f) => `${f.name} [${f.kind}]`).join(', ')}`;
  }
  return result;
}

/** Prompt section describing attachments (notes + metadata). */
function attachmentPromptText(prepared) {
  if (!prepared || !prepared.notes || !prepared.notes.length) return '';
  return ['', 'ATTACHMENTS FROM THE USER (you can see/open them):', ...prepared.notes.map((n) => `- ${n}`)].join('\n');
}

/** OpenAI/NVIDIA chat content: plain string, or multimodal array when images exist. */
function makeUserContent(text, images) {
  const imgs = Array.isArray(images) ? images.filter(Boolean) : [];
  if (!imgs.length) return String(text || '');
  return [
    { type: 'text', text: String(text || '') },
    ...imgs.map((img) => ({
      type: 'image_url',
      image_url: { url: typeof img === 'string' ? img : img.url },
    })),
  ];
}

/** One-line summary of a Discord message's attachments for logs/prompts. */
function messageAttachmentSummary(message) {
  if (!message || !message.attachments || !message.attachments.size) return '';
  return [...message.attachments.values()].map((a) => `${a.name || 'file'} (${a.contentType || 'file'})`).join(', ');
}

module.exports = {
  kindOf,
  collectAttachments,
  prepareAttachments,
  attachmentPromptText,
  makeUserContent,
  messageAttachmentSummary,
  transcribeAudio,
  findFfmpeg,
};
