/**
 * Press-to-talk voice commands through the browser's speech recognition (Chrome and Edge; needs the microphone).
 * A phrase is matched against simple patterns, so natural wording works: "two, engage", "cover me", "picture".
 */
const RULES = [
  [/\b(cover|help|defend|check (my )?six|on my six|bandit on me|get him off)\b/, 'cover'],
  [/\b(engage|attack|kill|take (him|them|it) out|go get|commit|shoot)\b/, 'engage'],
  [/\b(rejoin|re-join|form up|come back|join (on )?me|return to formation)\b/, 'rejoin'],
  [/\b(status|report|how are you|say state)\b/, 'status'],
  [/\b(bogey|bogie|picture|dope|where are|threat|contacts?)\b/, 'dope'],
  [/\b(land|landing|recover|rtb|return to base|inbound)\b/, 'landing'],
  [/\b(flare|flares|chaff|countermeasure)/, 'cm'],
  [/\b(gear)\b/, 'gear'],
  [/\b(autopilot|auto pilot)\b/, 'ap'],
  [/\b(fox|fire|launch|missile away)\b/, 'fire'],
  [/\b(next target|target)\b/, 'target'],
  [/\b(lock)\b/, 'lock'],
];
export function parseCommand(text) { const t = text.toLowerCase(); for (const [re, a] of RULES) if (re.test(t)) return a; return null; }

export class VoiceCommands {
  constructor(onCommand, onState) {
    const SR = window.SpeechRecognition ?? window.webkitSpeechRecognition; this.ok = !!SR; this.busy = false; this.onCommand = onCommand; this.onState = onState;
    if (!SR) return; const r = (this.r = new SR()); r.lang = 'en-IN'; r.interimResults = false; r.maxAlternatives = 4; r.continuous = false;
    r.onresult = e => { const alts = [...e.results[0]].map(a => a.transcript.trim()); const hit = alts.map(a => [a, parseCommand(a)]).find(x => x[1]); onCommand(hit?.[1] ?? null, hit?.[0] ?? alts[0] ?? ''); };
    r.onerror = e => { this.busy = false; onState('error', e.error); }; r.onend = () => { this.busy = false; onState('end'); }; r.onstart = () => onState('listening');
  }
  listen() { if (!this.ok) { this.onState('unsupported'); return; } if (this.busy) { this.r.stop(); return; } this.busy = true; try { this.r.start(); } catch { this.busy = false; } }
}
