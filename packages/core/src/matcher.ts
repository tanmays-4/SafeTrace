// Aho-Corasick multi-pattern search: finds many literal strings in one pass over the text.
// We need it because a 100 MB HAR may contain hundreds of secrets, each in several encodings,
// and checking them one by one would be far too slow.

export interface Match {
  start: number;
  end: number;
  pattern: number; // index into the pattern list
}

export class Matcher {
  readonly patterns: string[];
  readonly minLength: number;
  private next: Map<number, number>[] = [new Map()];
  private fail: number[] = [0];
  private term: number[] = [-1]; // pattern ending exactly at this node
  private dict: number[] = [-1]; // nearest node on the fail chain that ends a pattern
  // Full transition table for ASCII (node * 128 + char): one array read per character on typical text.
  private ascii: Int32Array = new Int32Array(0);

  constructor(patterns: string[]) {
    this.patterns = patterns;
    this.minLength = patterns.length ? Math.min(...patterns.map((p) => p.length)) : Infinity;
    patterns.forEach((p, index) => this.insert(p, index));
    this.buildLinks();
  }

  private insert(pattern: string, index: number): void {
    let node = 0;
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern.charCodeAt(i);
      let child = this.next[node]!.get(c);
      if (child === undefined) {
        child = this.next.length;
        this.next.push(new Map());
        this.fail.push(0);
        this.term.push(-1);
        this.dict.push(-1);
        this.next[node]!.set(c, child);
      }
      node = child;
    }
    if (this.term[node] === -1) this.term[node] = index;
  }

  private buildLinks(): void {
    const queue: number[] = [...this.next[0]!.values()];
    for (let head = 0; head < queue.length; head++) {
      const u = queue[head]!;
      for (const [c, v] of this.next[u]!) {
        queue.push(v);
        let f = this.fail[u]!;
        while (f !== 0 && !this.next[f]!.has(c)) f = this.fail[f]!;
        const candidate = this.next[f]!.get(c);
        const link = candidate !== undefined && candidate !== v ? candidate : 0;
        this.fail[v] = link;
        this.dict[v] = this.term[link] !== -1 ? link : this.dict[link]!;
      }
    }
    // BFS order guarantees a node's fail target is filled in before the node itself.
    this.ascii = new Int32Array(this.next.length * 128);
    const order = [0, ...queue];
    for (const u of order) {
      for (let c = 0; c < 128; c++) {
        const child = this.next[u]!.get(c);
        this.ascii[u * 128 + c] = child !== undefined ? child : u === 0 ? 0 : this.ascii[this.fail[u]! * 128 + c]!;
      }
    }
  }

  /** All (possibly overlapping) matches. */
  findAll(text: string): Match[] {
    const out: Match[] = [];
    if (text.length < this.minLength) return out;
    let node = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c < 128) {
        node = this.ascii[node * 128 + c]!;
      } else {
        while (node !== 0 && !this.next[node]!.has(c)) node = this.fail[node]!;
        node = this.next[node]!.get(c) ?? 0;
      }
      let hit = this.term[node] !== -1 ? node : this.dict[node]!;
      while (hit !== -1) {
        const p = this.term[hit]!;
        out.push({ start: i + 1 - this.patterns[p]!.length, end: i + 1, pattern: p });
        hit = this.dict[hit]!;
      }
    }
    return out;
  }

  /** Leftmost-longest, non-overlapping matches: the ones we actually replace. */
  findReplaceable(text: string): Match[] {
    const all = this.findAll(text);
    if (all.length <= 1) return all;
    all.sort((a, b) => a.start - b.start || b.end - a.end);
    const picked: Match[] = [];
    let cursor = 0;
    for (const m of all) {
      if (m.start >= cursor) {
        picked.push(m);
        cursor = m.end;
      }
    }
    return picked;
  }
}
