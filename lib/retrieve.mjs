// Keyword search (BM25) over the bilingual knowledge base. No embeddings, so it works with any model
// and keeps prompts small enough for Groq's free-tier token limits.

const AR_DIACRITICS = /[ً-ْـ]/g;
const STOP = new Set('the a an of to and or in on for is are be i my me do does how what can with if from at by it this that ده دي هو هي في من على الى إلى عن و او أو ما ماذا هل انا أنا ازاي إزاي ايه إيه لو مع كام يعني اللي عايز عاوز'.split(' '));

export function normalize(text) {
  return String(text).toLowerCase()
    .replace(AR_DIACRITICS, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function stem(t) {
  if (/^[a-z]/.test(t)) return t.length > 4 ? t.replace(/(ing|ers|er|es|s)$/, '') : t;
  // Light Arabic stemming: drop common prefixes (و، ب، ف، ك، ل + ال) and a few suffixes.
  let s = t.replace(/^(وال|بال|فال|كال|لل|ال)/, '');
  if (s.length > 4) s = s.replace(/^[وبفل]/, '');
  if (s.length > 4) s = s.replace(/(ات|ين|ون|يه|ها|هم)$/, '');
  return s.length >= 2 ? s : t;
}

export function tokens(text) {
  return normalize(text).split(/[^a-z0-9\u0621-\u064A]+/).filter((t) => t && !STOP.has(t)).map(stem);
}

export class Retriever {
  build(entries) {
    this.entries = entries;
    this.docs = entries.map((e) => {
      const tf = new Map();
      // Titles count twice: they name the topic most directly.
      for (const t of tokens(`${e.title_en} ${e.title_ar} ${e.title_en} ${e.title_ar} ${e.text_en} ${e.text_ar || ''} ${(e.keywords || []).join(' ')}`)) tf.set(t, (tf.get(t) || 0) + 1);
      let len = 0; for (const v of tf.values()) len += v;
      return { tf, len };
    });
    this.avg = this.docs.reduce((s, d) => s + d.len, 0) / (this.docs.length || 1);
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
  }
  get size() { return this.entries?.length || 0; }
  search(query, k = 5) {
    const q = [...new Set(tokens(query))];
    const N = this.docs.length, k1 = 1.4, b = 0.7;
    const scored = this.docs.map((d, i) => {
      let s = 0;
      for (const t of q) {
        const f = d.tf.get(t); if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
        s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / this.avg));
      }
      return { entry: this.entries[i], score: s };
    });
    return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  }
}
