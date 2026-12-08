import { ContextSnapshot } from '../types';

/**
 * VSCode-style `when` clause evaluator (subset).
 *
 * Supported grammar:
 *   expr    := orExpr
 *   orExpr  := andExpr ( '||' andExpr )*
 *   andExpr := unary ( '&&' unary )*
 *   unary   := '!' unary | primary
 *   primary := '(' expr ')' | comparison | identifier
 *   comparison := identifier ( '==' | '!=' ) value
 *
 * Semantics:
 *   - A bare identifier is truthy when the context key exists and is truthy
 *     (unknown keys evaluate to false, like VSCode).
 *   - `key==value` / `key!=value` use loose equality (so `selectedFiles==2`
 *     works whether the snapshot stores a number).
 */

type Token =
  | { type: 'ident'; value: string }
  | { type: 'op'; value: '==' | '!=' | '&&' | '||' | '!' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'value'; value: string }
  | { type: 'eof' };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.trim();
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '=' && s[i + 1] === '=') {
      tokens.push({ type: 'op', value: '==' });
      i += 2;
      continue;
    }
    if (ch === '!' && s[i + 1] === '=') {
      tokens.push({ type: 'op', value: '!=' });
      i += 2;
      continue;
    }
    if (ch === '&' && s[i + 1] === '&') {
      tokens.push({ type: 'op', value: '&&' });
      i += 2;
      continue;
    }
    if (ch === '|' && s[i + 1] === '|') {
      tokens.push({ type: 'op', value: '||' });
      i += 2;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'op', value: '!' });
      i++;
      continue;
    }
    // identifier: letters, digits, dots, underscore, hyphen, slash
    if (/[A-Za-z0-9._\-\/]/.test(ch)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9._\-\/]/.test(s[j])) j++;
      tokens.push({ type: 'ident', value: s.slice(i, j) });
      i = j;
      continue;
    }
    // quoted value
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let val = '';
      while (j < s.length && s[j] !== quote) {
        val += s[j];
        j++;
      }
      tokens.push({ type: 'value', value: val });
      i = j + 1;
      continue;
    }
    // unknown character — skip it
    i++;
  }
  tokens.push({ type: 'eof' });
  return tokens;
}

/** Build a lookup for a context key name (supports dotted paths like config.aura.x). */
function lookupKey(snapshot: ContextSnapshot, key: string): unknown {
  if (key in snapshot) {
    return (snapshot as unknown as Record<string, unknown>)[key];
  }
  // dotted path lookup (e.g. "config.aura.diff.split")
  if (key.includes('.')) {
    let cur: unknown = snapshot;
    for (const part of key.split('.')) {
      if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[part];
      } else {
        return undefined;
      }
    }
    return cur;
  }
  return undefined;
}

function isTruthy(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value.length > 0;
  return Boolean(value);
}

/** Loose equality matching VSCode's `==` semantics for context keys. */
function looseEquals(a: unknown, b: string): boolean {
  if (a === undefined || a === null) return false;
  if (typeof a === 'boolean') return String(a) === b || (b === 'true' && a) || (b === 'false' && !a);
  if (typeof a === 'number') return String(a) === b;
  return String(a) === b;
}

class WhenParser {
  private pos = 0;

  constructor(
    private tokens: Token[],
    private snapshot: ContextSnapshot
  ) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof' };
  }

  private next(): Token {
    return this.tokens[this.pos++] ?? { type: 'eof' };
  }

  parse(): boolean {
    const result = this.parseOr();
    return result;
  }

  private parseOr(): boolean {
    let left = this.parseAnd();
    for (;;) {
      const t = this.peek();
      if (t.type !== 'op' || t.value !== '||') return left;
      this.next();
      const right = this.parseAnd();
      left = left || right;
    }
  }

  private parseAnd(): boolean {
    let left = this.parseUnary();
    for (;;) {
      const t = this.peek();
      if (t.type !== 'op' || t.value !== '&&') return left;
      this.next();
      const right = this.parseUnary();
      left = left && right;
    }
  }

  private parseUnary(): boolean {
    const t = this.peek();
    if (t.type === 'op' && t.value === '!') {
      this.next();
      return !this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): boolean {
    const t = this.peek();
    if (t.type === 'lparen') {
      this.next();
      const inner = this.parseOr();
      // consume ')'
      if (this.peek().type === 'rparen') this.next();
      return inner;
    }
    if (t.type === 'ident') {
      this.next();
      const next = this.peek();
      if (next.type === 'op' && (next.value === '==' || next.value === '!=')) {
        this.next();
        const valueToken = this.peek();
        const value =
          valueToken.type === 'value' || valueToken.type === 'ident'
            ? valueToken.value
            : '';
        if (valueToken.type !== 'eof') this.next();
        const actual = lookupKey(this.snapshot, t.value);
        if (next.value === '==') return looseEquals(actual, value);
        return !looseEquals(actual, value);
      }
      return isTruthy(lookupKey(this.snapshot, t.value));
    }
    // unexpected token
    this.next();
    return false;
  }
}

/**
 * Evaluate a `when` clause against a context snapshot.
 * `undefined`/empty when means "always enabled".
 */
export function evaluateWhen(when: string | undefined, snapshot: ContextSnapshot): boolean {
  if (!when || when.trim() === '') return true;
  try {
    const parser = new WhenParser(tokenize(when), snapshot);
    return parser.parse();
  } catch {
    return false;
  }
}
