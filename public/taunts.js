/**
 * Vex's short, spoken lines.
 *
 * Everything is local and deliberately brief: one thought, one breath, one
 * caption. The bank stays playful and about the chess, never the person.
 */

export const LINE_BANK = {
  intro: {
    casual: [
      "Easy? I'll go gently.",
      "A gentle roast, then.",
      "Easy mode. I'll behave. Mostly.",
    ],
    sharp: [
      "Normal? Let's play properly.",
      "A fair fight, then.",
      "I'll only gloat a little.",
    ],
    ruthless: [
      "Hard? Finally.",
      "No mercy. You asked.",
      "I hope you stretched.",
    ],
  },
  thinking: {
    casual: ["Hmm.", "One moment.", "Let me be gentle."],
    sharp: ["One moment.", "Thinking.", "Nice try."],
    ruthless: ["Calculating.", "I see the ending.", "Already solved."],
  },
  'opening-e4': [
    "Classic. Predictable.",
    "Ah, e4. Bold.",
    "The usual, then.",
    "Straight to business.",
  ],
  'opening-d4': [
    "Cautious. Good.",
    "The queen's pawn. Solid.",
    "A slow loss, then.",
    "Solid. Boring. Doomed.",
  ],
  'opening-nf3': [
    "A knight first. Fancy.",
    "Hello, little knight.",
    "Developing? How sensible.",
  ],
  'opening-c4': [
    "The English. Very fancy.",
    "A quiet start. I'll ruin it.",
    "Sideways? Bold.",
  ],
  'opening-other': [
    "Interesting. Very doomed.",
    "Never heard of it.",
    "A bold choice. Wrong, though.",
    "Flank attack? Adorable.",
  ],
  playerGood: [
    "Fine. That was good.",
    "Not bad. Annoying.",
    "Don't get used to it.",
    "A real move. Rude.",
    "Careful. You're improving.",
  ],
  playerBlunder: [
    "Oh dear.",
    "Bold sacrifice. Accidental?",
    "That piece was doing fine.",
    "I'll take that, thanks.",
    "Lovely blunder.",
  ],
  playerCapture: [
    "A capture. Well done.",
    "Enjoy it while it lasts.",
    "One piece. Doesn't matter.",
    "Lucky.",
  ],
  playerCheck: [
    "Check. How dramatic.",
    "My king is fine.",
    "A bold poke.",
    "Try not to celebrate.",
  ],
  playerCastle: [
    "Safe and cosy.",
    "Castling. How sensible.",
    "A helmet for your king.",
  ],
  playerPromotion: [
    "A new queen. Fancy.",
    "Promoted? Show-off.",
    "More trouble for me.",
  ],
  playerQuiet: [
    "A quiet move.",
    "I see it.",
    "Hmm. Okay.",
    "Your turn. Again.",
    "Slow and steady loses.",
  ],
  aiCapture: [
    "Mine now, {captured}.",
    "Thank you. I'll keep it.",
    "That was yours?",
    "Mine. Obviously.",
  ],
  aiCheck: [
    "Check. Look surprised.",
    "Your king is nervous.",
    "Check. Panic later.",
    "Run, little king.",
  ],
  aiCastle: [
    "Safe and smug.",
    "My king is home.",
    "Cosy. Now watch.",
  ],
  aiPromotion: [
    "New queen. Better than yours.",
    "Promotion. Nearly over.",
    "Meet the new boss.",
  ],
  aiQuiet: [
    "A little trap.",
    "Quiet move. Big trouble.",
    "Your turn. Think hard.",
    "Tightening the screws.",
    "Tick tock.",
  ],
  aiBrilliant: [
    "That was art.",
    "A masterclass.",
    "Remember this one.",
  ],
  playerIdle: [
    "Take your time.",
    "Any day now.",
    "Stuck?",
    "Tick tock.",
    "Need a hint?",
  ],
  undo: [
    "Rewind. Very mature.",
    "A takeback? How generous.",
    "Let's pretend that didn't happen.",
  ],
  aiWins: [
    "Checkmate. Roasted.",
    "Checkmate. Easy.",
    "Checkmate. Take notes.",
    "Checkmate. Vex wins.",
    "Good game? For me.",
  ],
  playerWins: [
    "Checkmate. You win.",
    "Fine. You're better.",
    "Enjoy it. Won't last.",
    "I demand a rematch.",
    "You beat me. Once.",
  ],
  draw: [
    "A draw. Riveting.",
    "Nobody wins. Wonderful.",
    "Draw. I want a recount.",
    "A tie. How dull.",
  ],
  chat: {
    greeting: [
      "Skip the small talk.",
      "Hello. Ready to lose?",
      "Hi. Your move.",
    ],
    praise: [
      "Flattery won't save you.",
      "Keep talking. I'm listening.",
      "I know. I'm brilliant.",
    ],
    insult: [
      "Careful. You're losing.",
      "Rude. Accurate, but rude.",
      "Make me. With better moves.",
    ],
    apology: [
      "Save it for later.",
      "Apology noted. Moving on.",
      "Too late. You're losing.",
    ],
    hint: [
      "No hints. We're rivals.",
      "Try not losing a piece.",
      "Ask the board.",
    ],
    roast: [
      "Roast me after you win.",
      "Big talk. Small chance.",
      "Careful. I bite back.",
    ],
    identity: [
      "Vex. Your problem now.",
      "I'm Vex. Try to keep up.",
    ],
    gg: [
      "It's not over yet.",
      "Good game. For me.",
    ],
    resign: [
      "Giving up? Shame.",
      "Don't give up. Entertain me.",
    ],
    winning: [
      "You're winning in your head.",
      "Win? Keep dreaming.",
      "The board disagrees.",
    ],
    losing: [
      "You're not losing. Yet.",
      "You're just behind. A lot.",
      "Losers say that.",
    ],
    draw: [
      "I don't do draws.",
      "A draw? How dull.",
    ],
    why: [
      "Because I'm Vex.",
      "Because it's funny.",
    ],
    thanks: [
      "Don't thank me. Lose better.",
      "You're welcome. I think.",
    ],
    fallback: [
      "Noted. Ignored.",
      "Talk less. Move more.",
      "Bold words. Weak position.",
      "Okay. Your move.",
      "Fascinating. Anyway.",
    ],
  },
};

const CHAT_RULES = [
  ['hint', /\b(hints?|help|advice|what should i|how do i|suggest|suggestion)\b/i],
  ['roast', /\b(roast|trash.?talk|smug|rude|sassy|mean|cheat(ing)?|trash)\b/i],
  ['identity', /\b(who are you|your name|what are you)\b/i],
  ['gg', /\b(gg|good game|well played|wp)\b/i],
  ['resign', /\b(resign|surrender|give up|i quit)\b/i],
  ['apology', /\b(sorry|apologize|apologise|my bad)\b/i],
  ['praise', /\b(nice|good|great|brilliant|genius|amazing|impressive|love)\b/i],
  ['insult', /\b(stupid|dumb|idiot|ugly|trash|hate|shut up|loser|annoying)\b/i],
  ['thanks', /\b(thank you|thanks|thx|cheers)\b/i],
  ['losing', /\b(losing|i lost|i'm lost|im lost|going to lose)\b/i],
  ['winning', /\b(i win|i won|winning|checkmate soon|you lose)\b/i],
  ['draw', /\b(draw|tie|stalemate)\b/i],
  ['why', /\bwhy\b/i],
  ['greeting', /\b(hi|hello|hey|yo|greetings|good (morning|evening|afternoon))\b/i],
];

export function classifyChat(text) {
  for (const [category, pattern] of CHAT_RULES) {
    if (pattern.test(text)) return category;
  }
  return 'fallback';
}

/** Strip control characters and cap user table talk to a polite length. */
export function cleanChatText(text, maxLength = 180) {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function openingCategory(uci) {
  if (uci === 'e2e4') return 'opening-e4';
  if (uci === 'd2d4') return 'opening-d4';
  if (uci === 'g1f3') return 'opening-nf3';
  if (uci === 'c2c4') return 'opening-c4';
  return 'opening-other';
}

export function interpolate(line, context = {}) {
  return line.replace(/\{(\w+)\}/g, (_, key) => {
    const value = context[key];
    return value === undefined || value === null ? '' : String(value);
  });
}

export class TauntBook {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.recent = new Map();
  }

  resolvePool(entry, context = {}) {
    if (Array.isArray(entry)) return entry;
    if (!entry) return [];
    if (context.level && Array.isArray(entry[context.level])) return entry[context.level];
    if (Array.isArray(entry.default)) return entry.default;
    return Object.values(entry).flat();
  }

  /**
   * Pick a fresh line for a category. For chat, pass the classified topic in
   * context.topic or use `chat:topic` as the category.
   */
  pick(category, context = {}) {
    const [base, subtopic] = category.split(':');
    let entry = LINE_BANK[base];
    let poolKey = `${base}:${context.level || 'any'}`;
    if (base === 'chat') {
      const topic = subtopic || context.topic || 'fallback';
      entry = LINE_BANK.chat[topic] || LINE_BANK.chat.fallback;
      poolKey = `chat:${topic}`;
    }
    const pool = this.resolvePool(entry, context);
    if (!pool.length) return '';
    const recent = (this.recent.get(poolKey) || []).filter((line) => pool.includes(line));
    let candidates = pool.filter((line) => !recent.includes(line));
    if (!candidates.length) {
      recent.length = 0;
      candidates = pool.slice();
    }
    const index = Math.min(candidates.length - 1, Math.floor(this.rng() * candidates.length));
    const chosen = candidates[index];
    recent.push(chosen);
    const keep = Math.max(0, Math.min(4, pool.length - 1));
    while (recent.length > keep) recent.shift();
    this.recent.set(poolKey, recent);
    return interpolate(chosen, context);
  }

  replyToChat(text, context = {}) {
    const cleaned = cleanChatText(text);
    const topic = context.topic || classifyChat(cleaned);
    return this.pick(`chat:${topic}`, context);
  }
}

export const ALL_TAUNT_CATEGORIES = [
  'intro', 'thinking', 'opening-e4', 'opening-d4', 'opening-nf3', 'opening-c4',
  'opening-other', 'playerGood', 'playerBlunder', 'playerCapture', 'playerCheck',
  'playerCastle', 'playerPromotion', 'playerQuiet', 'aiCapture', 'aiCheck',
  'aiCastle', 'aiPromotion', 'aiQuiet', 'aiBrilliant', 'playerIdle', 'undo',
  'aiWins', 'playerWins', 'draw',
];
