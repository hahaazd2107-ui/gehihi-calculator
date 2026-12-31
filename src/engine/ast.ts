import { SyntaxErrorCalc } from './types';

export type AstNode =
  | { type: 'Number'; raw: string }
  | { type: 'Constant'; name: 'pi' | 'e' | 'i' }
  | { type: 'Variable'; name: string }
  | { type: 'Unary'; op: '+' | '-'; operand: AstNode }
  | { type: 'Postfix'; op: '!' | '%' | 'deg' | 'sq' | 'cube' | 'inv'; operand: AstNode }
  | {
      type: 'Binary';
      op: '+' | '-' | '*' | '/' | '^' | 'nCr' | 'nPr' | 'divrem' | 'polar';
      left: AstNode;
      right: AstNode;
    }
  | { type: 'Call'; name: string; args: AstNode[] }
  | { type: 'Integral'; body: AstNode; variable: string; lower: AstNode; upper: AstNode }
  | { type: 'Derivative'; body: AstNode; variable: string; point: AstNode }
  | { type: 'Aggregate'; kind: 'sum' | 'prod'; body: AstNode; variable: string; start: AstNode; end: AstNode };

type TokenType =
  | 'NUMBER'
  | 'IDENT'
  | 'OP'
  | 'POSTFIX'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const KNOWN_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'ln',
  'log',
  'logbase',
  'exp',
  'sqrt',
  'cbrt',
  'nthroot',
  'abs',
  'int',
  'intg',
  'rnd',
  'fact',
  'gcd',
  'lcm',
  'pol',
  'rec',
  'conjg',
  'arg',
  'rep',
  'imp',
  'ran',
  'ranint',
  'ncr',
  'npr',
  'integral',
  'diff',
  'sum',
  'prod',
]);

/** Prefix functions that may bind directly to a single tight operand without parentheses (e.g. √3, sin 30) */
const PREFIX_TIGHT_FUNCTIONS = new Set([
  'sqrt',
  'cbrt',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'ln',
  'log',
]);

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentCont(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch) || ch === '#';
}

/**
 * Normalize Casio Unicode glyphs & shorthand before tokenizing:
 * - × -> *, ÷ -> /, − -> -, ² -> ^2 (actually postfix sq), ³√ -> cbrt, √ -> sqrt,
 * - sin⁻¹ -> asin, cos⁻¹ -> acos, tan⁻¹ -> atan, log_b(x) -> logbase(b, x)
 */
function preprocessExpression(input: string): string {
  let s = input.trim();
  if (!s) throw new SyntaxErrorCalc('Syntax ERROR: Empty expression');

  // Normalize minus / multiplication / division / inverse trig
  s = s
    .replace(/−/g, '-')
    .replace(/–/g, '-')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷R/gi, ' divrem ')
    .replace(/÷/g, '/')
    .replace(/sin⁻¹/gi, ' asin ')
    .replace(/cos⁻¹/gi, ' acos ')
    .replace(/tan⁻¹/gi, ' atan ')
    .replace(/d\/dx/gi, ' diff ')
    .replace(/∫/g, ' integral ')
    .replace(/∑/g, ' sum ')
    .replace(/∏/g, ' prod ')
    .replace(/³√/g, ' cbrt ')
    .replace(/√/g, ' sqrt ')
    .replace(/RanInt#/gi, ' ranint ')
    .replace(/Ran#/gi, ' ran() ');

  // Convert log_<base>(<arg>) into logbase(<base>, <arg>)
  s = s.replace(/log_([0-9]+(?:\.[0-9]+)?|[a-zA-Z])\s*\(/gi, 'logbase($1, ');

  // Convert shorthand 100C2 / 5P3 (digits directly around single C or P) into nCr / nPr
  s = s.replace(/(\d)([CP])(\d)/g, '$1 n$2r $3');

  return s;
}

function tokenize(rawInput: string): Token[] {
  const s = preprocessExpression(rawInput);
  const tokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Numbers: 123, 0.1, .5, 1.5e-3 (careful: 'e' is scientific notation ONLY if followed by digit or +/-digit)
    if (isDigit(ch) || (ch === '.' && i + 1 < s.length && isDigit(s[i + 1]))) {
      const start = i;
      let hasDot = false;
      while (i < s.length && (isDigit(s[i]) || (s[i] === '.' && !hasDot))) {
        if (s[i] === '.') hasDot = true;
        i++;
      }
      // Scientific notation exponent e.g. 1.5e-3 or 2E+4 (not 2e = 2*e!)
      if (i < s.length && (s[i] === 'e' || s[i] === 'E')) {
        let j = i + 1;
        if (j < s.length && (s[j] === '+' || s[j] === '-')) j++;
        if (j < s.length && isDigit(s[j])) {
          i = j;
          while (i < s.length && isDigit(s[i])) i++;
        }
      }
      tokens.push({ type: 'NUMBER', value: s.slice(start, i), pos: start });
      continue;
    }

    // Special unicode constants / symbols
    if (ch === 'π') {
      tokens.push({ type: 'IDENT', value: 'pi', pos: i });
      i++;
      continue;
    }
    if (ch === '²') {
      tokens.push({ type: 'POSTFIX', value: 'sq', pos: i });
      i++;
      continue;
    }
    if (ch === '³') {
      tokens.push({ type: 'POSTFIX', value: 'cube', pos: i });
      i++;
      continue;
    }
    if (ch === '⁻' && s[i + 1] === '¹') {
      tokens.push({ type: 'POSTFIX', value: 'inv', pos: i });
      i += 2;
      continue;
    }
    if (ch === '°') {
      tokens.push({ type: 'POSTFIX', value: 'deg', pos: i });
      i++;
      continue;
    }
    if (ch === '∠') {
      tokens.push({ type: 'OP', value: 'polar', pos: i });
      i++;
      continue;
    }

    // Postfix ASCII
    if (ch === '!' || ch === '%') {
      tokens.push({ type: 'POSTFIX', value: ch, pos: i });
      i++;
      continue;
    }

    // Operators
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'OP', value: ch, pos: i });
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      tokens.push({ type: 'LPAREN', value: '(', pos: i });
      i++;
      continue;
    }
    if (ch === ')' || ch === ']') {
      tokens.push({ type: 'RPAREN', value: ')', pos: i });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',', pos: i });
      i++;
      continue;
    }

    // Identifiers (functions, keywords, constants, variables)
    if (isIdentStart(ch)) {
      const start = i;
      while (i < s.length && isIdentCont(s[i])) i++;
      const word = s.slice(start, i);
      const lower = word.toLowerCase();

      if (lower === 'ncr') {
        tokens.push({ type: 'OP', value: 'nCr', pos: start });
        continue;
      }
      if (lower === 'npr') {
        tokens.push({ type: 'OP', value: 'nPr', pos: start });
        continue;
      }
      if (lower === 'divrem') {
        tokens.push({ type: 'OP', value: 'divrem', pos: start });
        continue;
      }
      if (lower === 'ans' || lower === 'preans' || lower === 'pi' || KNOWN_FUNCTIONS.has(lower)) {
        tokens.push({ type: 'IDENT', value: word, pos: start });
        continue;
      }

      // Split concatenated tokens like "2xy", "sin30", "sqrt3", "eπ"
      if (word.length > 1) {
        let offset = 0;
        while (offset < word.length) {
          if (isDigit(word[offset])) {
            const numStart = offset;
            while (offset < word.length && isDigit(word[offset])) offset++;
            tokens.push({ type: 'NUMBER', value: word.slice(numStart, offset), pos: start + numStart });
            continue;
          }
          const rest = word.slice(offset);
          const restLower = rest.toLowerCase();
          if (KNOWN_FUNCTIONS.has(restLower) || restLower === 'pi' || restLower === 'ans' || restLower === 'preans') {
            tokens.push({ type: 'IDENT', value: rest, pos: start + offset });
            offset = word.length;
            break;
          }
          let matchedFn: string | null = null;
          for (const fn of [
            'arcsin',
            'arccos',
            'arctan',
            'asinh',
            'acosh',
            'atanh',
            'sinh',
            'cosh',
            'tanh',
            'asin',
            'acos',
            'atan',
            'sqrt',
            'cbrt',
            'sin',
            'cos',
            'tan',
            'log',
            'ln',
            'pi',
          ]) {
            if (restLower.startsWith(fn) && rest.length > fn.length) {
              matchedFn = rest.slice(0, fn.length);
              break;
            }
          }
          if (matchedFn) {
            tokens.push({ type: 'IDENT', value: matchedFn, pos: start + offset });
            offset += matchedFn.length;
          } else {
            tokens.push({ type: 'IDENT', value: word[offset], pos: start + offset });
            offset++;
          }
        }
        continue;
      }

      tokens.push({ type: 'IDENT', value: word, pos: start });
      continue;
    }

    throw new SyntaxErrorCalc(`Syntax ERROR: Unexpected character "${ch}" at position ${i}`);
  }

  tokens.push({ type: 'EOF', value: '', pos: s.length });
  return tokens;
}

/**
 * Recursive-Descent AST Parser following exact Casio fx-580VN X precedence:
 *   1. AddSub:        +, -
 *   2. MulDiv:        *, /, divrem (÷R), polar (∠)
 *   3. Unary:         unary +, -   (WEAKER than ^ so -2^2 === -(2^2) === -4)
 *   4. ImplicitMul:   2x, 2π, 2√3, 2(3+1), (1+2)(3+4)
 *   5. Combinatorics: nCr, nPr
 *   6. Power:         ^  (RIGHT-associative so 2^3^2 === 2^(3^2) === 512; exponent allows unary sign e.g. 2^-3)
 *   7. Postfix:       !, %, °, ², ³, ⁻¹
 *   8. Primary:       Number, Constant, Variable, Parenthesized, Function call, Prefix tight fn (√3, sin 30)
 */
class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private consume(): Token {
    const t = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return t;
  }

  private expect(type: TokenType, value?: string): Token {
    const t = this.peek();
    if (t.type !== type || (value !== undefined && t.value !== value)) {
      throw new SyntaxErrorCalc(
        `Syntax ERROR: Expected ${value ?? type} at position ${t.pos}, got "${t.value || t.type}"`
      );
    }
    return this.consume();
  }

  parse(): AstNode {
    const node = this.parseAddSub();
    if (this.peek().type !== 'EOF') {
      throw new SyntaxErrorCalc(
        `Syntax ERROR: Unexpected token "${this.peek().value}" at position ${this.peek().pos}`
      );
    }
    return node;
  }

  private parseAddSub(): AstNode {
    let left = this.parseMulDiv();
    while (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value as '+' | '-';
      const right = this.parseMulDiv();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  private parseMulDiv(): AstNode {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '*' ||
        this.peek().value === '/' ||
        this.peek().value === 'divrem' ||
        this.peek().value === 'polar')
    ) {
      const op = this.consume().value as '*' | '/' | 'divrem' | 'polar';
      const right = this.parseUnary();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  private parseUnary(): AstNode {
    if (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value as '+' | '-';
      const operand = this.parseUnary();
      return { type: 'Unary', op, operand };
    }
    return this.parseImplicitMul();
  }

  private canStartImplicitFactor(tok: Token): boolean {
    return tok.type === 'LPAREN' || tok.type === 'IDENT' || tok.type === 'NUMBER';
  }

  private parseImplicitMul(): AstNode {
    let left = this.parseCombinatorics();
    while (this.canStartImplicitFactor(this.peek())) {
      const right = this.parseCombinatorics();
      left = { type: 'Binary', op: '*', left, right };
    }
    return left;
  }

  private parseCombinatorics(): AstNode {
    let left = this.parsePower();
    while (this.peek().type === 'OP' && (this.peek().value === 'nCr' || this.peek().value === 'nPr')) {
      const op = this.consume().value as 'nCr' | 'nPr';
      const right = this.parsePower();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  private parseSignedPower(): AstNode {
    if (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume().value as '+' | '-';
      const operand = this.parseSignedPower();
      return { type: 'Unary', op, operand };
    }
    return this.parsePower();
  }

  private parsePower(): AstNode {
    const base = this.parsePostfix();
    if (this.peek().type === 'OP' && this.peek().value === '^') {
      this.consume();
      // Right-associative: 2^3^2 = 2^(3^2); also supports signed exponents: 2^-3 = 2^(-3)
      const exponent = this.parseSignedPower();
      return { type: 'Binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePostfix(): AstNode {
    let node = this.parsePrimary();
    while (this.peek().type === 'POSTFIX') {
      const op = this.consume().value as '!' | '%' | 'deg' | 'sq' | 'cube' | 'inv';
      node = { type: 'Postfix', op, operand: node };
    }
    return node;
  }

  private parseArgList(): AstNode[] {
    this.expect('LPAREN');
    const args: AstNode[] = [];
    if (this.peek().type !== 'RPAREN') {
      args.push(this.parseAddSub());
      while (this.peek().type === 'COMMA') {
        this.consume();
        args.push(this.parseAddSub());
      }
    }
    this.expect('RPAREN');
    return args;
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.consume();
      return { type: 'Number', raw: tok.value };
    }

    if (tok.type === 'LPAREN') {
      this.consume();
      const expr = this.parseAddSub();
      this.expect('RPAREN');
      return expr;
    }

    // Allow function-style nCr(n, r) or nPr(n, r) if placed at primary position
    if (tok.type === 'OP' && (tok.value === 'nCr' || tok.value === 'nPr') && this.peek(1).type === 'LPAREN') {
      const op = this.consume().value as 'nCr' | 'nPr';
      const args = this.parseArgList();
      if (args.length !== 2) {
        throw new SyntaxErrorCalc(`Syntax ERROR: ${op} requires 2 arguments`);
      }
      return { type: 'Binary', op, left: args[0], right: args[1] };
    }

    if (tok.type === 'IDENT') {
      const rawName = this.consume().value;
      const lower = rawName.toLowerCase();

      if (lower === 'pi') return { type: 'Constant', name: 'pi' };
      if (rawName === 'e') return { type: 'Constant', name: 'e' };
      if (rawName === 'i') return { type: 'Constant', name: 'i' };

      // Function call with parentheses
      if (KNOWN_FUNCTIONS.has(lower)) {
        if (this.peek().type === 'LPAREN') {
          const args = this.parseArgList();
          return this.buildFunctionAst(lower, args);
        }
        // Prefix tight argument without parentheses: e.g. √3, ³√8, sin 30, ln 2
        if (PREFIX_TIGHT_FUNCTIONS.has(lower)) {
          const operand = this.parseSignedPower();
          return { type: 'Call', name: lower, args: [operand] };
        }
        throw new SyntaxErrorCalc(`Syntax ERROR: Function "${rawName}" requires arguments`);
      }

      return { type: 'Variable', name: rawName };
    }

    throw new SyntaxErrorCalc(
      `Syntax ERROR: Unexpected token "${tok.value || tok.type}" at position ${tok.pos}`
    );
  }

  private buildFunctionAst(name: string, args: AstNode[]): AstNode {
    if (name === 'integral') {
      if (args.length === 3) {
        return { type: 'Integral', body: args[0], variable: 'x', lower: args[1], upper: args[2] };
      }
      if (args.length === 4 && args[1].type === 'Variable') {
        return {
          type: 'Integral',
          body: args[0],
          variable: args[1].name,
          lower: args[2],
          upper: args[3],
        };
      }
      throw new SyntaxErrorCalc('Syntax ERROR: integral expects (expr, a, b) or (expr, var, a, b)');
    }

    if (name === 'diff') {
      if (args.length === 2) {
        return { type: 'Derivative', body: args[0], variable: 'x', point: args[1] };
      }
      if (args.length === 3 && args[1].type === 'Variable') {
        return { type: 'Derivative', body: args[0], variable: args[1].name, point: args[2] };
      }
      throw new SyntaxErrorCalc('Syntax ERROR: d/dx expects (expr, x0) or (expr, var, x0)');
    }

    if (name === 'sum' || name === 'prod') {
      if (args.length === 3) {
        return {
          type: 'Aggregate',
          kind: name,
          body: args[0],
          variable: 'x',
          start: args[1],
          end: args[2],
        };
      }
      if (args.length === 4 && args[1].type === 'Variable') {
        return {
          type: 'Aggregate',
          kind: name,
          body: args[0],
          variable: args[1].name,
          start: args[2],
          end: args[3],
        };
      }
      throw new SyntaxErrorCalc(`Syntax ERROR: ${name} expects (expr, start, end) or (expr, var, start, end)`);
    }

    return { type: 'Call', name, args };
  }
}

export function parseExpression(input: string): AstNode {
  const tokens = tokenize(input);
  const parser = new Parser(tokens);
  return parser.parse();
}

/** Convert an AST subtree back to a clean CAS-friendly LaTeX string for symbolic differentiation */
export function astToLatex(node: AstNode): string {
  switch (node.type) {
    case 'Number':
      return node.raw;
    case 'Constant':
      return node.name === 'pi' ? '\\pi' : node.name;
    case 'Variable':
      return node.name;
    case 'Unary':
      return `${node.op}\\left(${astToLatex(node.operand)}\\right)`;
    case 'Postfix': {
      const inner = astToLatex(node.operand);
      if (node.op === 'sq') return `\\left(${inner}\\right)^2`;
      if (node.op === 'cube') return `\\left(${inner}\\right)^3`;
      if (node.op === 'inv') return `\\left(${inner}\\right)^{-1}`;
      if (node.op === '!') return `\\left(${inner}\\right)!`;
      if (node.op === '%') return `\\frac{${inner}}{100}`;
      return `\\left(${inner}\\right)`;
    }
    case 'Binary': {
      const l = astToLatex(node.left);
      const r = astToLatex(node.right);
      if (node.op === '+') return `\\left(${l} + ${r}\\right)`;
      if (node.op === '-') return `\\left(${l} - ${r}\\right)`;
      if (node.op === '*') return `\\left(${l} \\cdot ${r}\\right)`;
      if (node.op === '/') return `\\frac{${l}}{${r}}`;
      if (node.op === '^') return `\\left(${l}\\right)^{${r}}`;
      return `\\left(${l}\\right)`;
    }
    case 'Call': {
      const args = node.args.map(astToLatex);
      switch (node.name) {
        case 'sqrt':
          return `\\sqrt{${args[0]}}`;
        case 'cbrt':
          return `\\sqrt[3]{${args[0]}}`;
        case 'ln':
          return `\\ln\\left(${args[0]}\\right)`;
        case 'log':
          return args.length === 2
            ? `\\log_{${args[0]}}\\left(${args[1]}\\right)`
            : `\\log_{10}\\left(${args[0]}\\right)`;
        case 'logbase':
          return `\\log_{${args[0]}}\\left(${args[1]}\\right)`;
        case 'sin':
        case 'cos':
        case 'tan':
        case 'sinh':
        case 'cosh':
        case 'tanh':
          return `\\${node.name}\\left(${args[0]}\\right)`;
        case 'asin':
        case 'arcsin':
          return `\\arcsin\\left(${args[0]}\\right)`;
        case 'acos':
        case 'arccos':
          return `\\arccos\\left(${args[0]}\\right)`;
        case 'atan':
        case 'arctan':
          return `\\arctan\\left(${args[0]}\\right)`;
        case 'exp':
          return `e^{${args[0]}}`;
        case 'abs':
          return `\\left|${args[0]}\\right|`;
        default:
          return `${node.name}\\left(${args.join(', ')}\\right)`;
      }
    }
    default:
      return '';
  }
}
