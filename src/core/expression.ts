import type { ContextValue } from './types.js';

type TokenType =
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'NULL'
  | 'IDENT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACKET'
  | 'RBRACKET'
  | 'COMMA'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

export type ExprNode =
  | { kind: 'literal'; value: ContextValue }
  | { kind: 'identifier'; path: string[] }
  | { kind: 'array'; items: ExprNode[] }
  | { kind: 'unary'; op: '!' | '-'; operand: ExprNode }
  | {
      kind: 'binary';
      op:
        | '||'
        | '&&'
        | '=='
        | '!='
        | '<'
        | '<='
        | '>'
        | '>='
        | '+'
        | '-'
        | '*'
        | '/'
        | '%'
        | 'in';
      left: ExprNode;
      right: ExprNode;
    };

export class ExpressionError extends Error {
  constructor(
    message: string,
    public readonly position: number
  ) {
    super(message);
    this.name = 'ExpressionError';
  }
}

const TWO_CHAR_OPS = new Set(['||', '&&', '==', '!=', '<=', '>=']);
const ONE_CHAR_OPS = new Set(['!', '<', '>', '+', '-', '*', '/', '%']);

export function tokenizeExpression(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: ch, pos: i++ });
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ch, pos: i++ });
      continue;
    }
    if (ch === '[') {
      tokens.push({ type: 'LBRACKET', value: ch, pos: i++ });
      continue;
    }
    if (ch === ']') {
      tokens.push({ type: 'RBRACKET', value: ch, pos: i++ });
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ch, pos: i++ });
      continue;
    }

    const two = input.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: 'OP', value: two, pos: i });
      i += 2;
      continue;
    }

    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'OP', value: ch, pos: i++ });
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let str = '';
      while (i < input.length && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i += 1;
        }
        str += input[i++];
      }
      if (i >= input.length) {
        throw new ExpressionError(`Unterminated string literal`, start);
      }
      i += 1;
      tokens.push({ type: 'STRING', value: str, pos: start });
      continue;
    }

    if (/[0-9]/.test(ch)) {
      const start = i;
      let raw = '';
      let hasDot = false;
      while (i < input.length && (/[0-9]/.test(input[i]) || (input[i] === '.' && !hasDot))) {
        if (input[i] === '.') hasDot = true;
        raw += input[i++];
      }
      tokens.push({ type: 'NUMBER', value: raw, pos: start });
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      let raw = '';
      while (i < input.length && /[a-zA-Z0-9_$.]/.test(input[i])) {
        raw += input[i++];
      }
      if (raw === 'true' || raw === 'false') {
        tokens.push({ type: 'BOOLEAN', value: raw, pos: start });
      } else if (raw === 'null') {
        tokens.push({ type: 'NULL', value: raw, pos: start });
      } else if (raw === 'in') {
        tokens.push({ type: 'OP', value: 'in', pos: start });
      } else if (raw === 'and') {
        tokens.push({ type: 'OP', value: '&&', pos: start });
      } else if (raw === 'or') {
        tokens.push({ type: 'OP', value: '||', pos: start });
      } else if (raw === 'not') {
        tokens.push({ type: 'OP', value: '!', pos: start });
      } else {
        tokens.push({ type: 'IDENT', value: raw, pos: start });
      }
      continue;
    }

    throw new ExpressionError(`Unexpected character '${ch}'`, i);
  }

  tokens.push({ type: 'EOF', value: '', pos: input.length });
  return tokens;
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  private expect(type: TokenType, msg: string): Token {
    const tok = this.peek();
    if (tok.type !== type) {
      throw new ExpressionError(`${msg}, got '${tok.value || 'EOF'}'`, tok.pos);
    }
    return this.consume();
  }

  parse(): ExprNode {
    const node = this.parseOr();
    const trailing = this.peek();
    if (trailing.type !== 'EOF') {
      throw new ExpressionError(`Unexpected token '${trailing.value}'`, trailing.pos);
    }
    return node;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.peek().type === 'OP' && this.peek().value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = { kind: 'binary', op: '||', left, right };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseEquality();
    while (this.peek().type === 'OP' && this.peek().value === '&&') {
      this.consume();
      const right = this.parseEquality();
      left = { kind: 'binary', op: '&&', left, right };
    }
    return left;
  }

  private parseEquality(): ExprNode {
    let left = this.parseComparison();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value as '==' | '!=';
      const right = this.parseComparison();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseComparison(): ExprNode {
    let left = this.parseAdditive();
    while (
      this.peek().type === 'OP' &&
      ['<', '<=', '>', '>=', 'in'].includes(this.peek().value)
    ) {
      const op = this.consume().value as '<' | '<=' | '>' | '>=' | 'in';
      const right = this.parseAdditive();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value as '+' | '-';
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    while (
      this.peek().type === 'OP' &&
      ['*', '/', '%'].includes(this.peek().value)
    ) {
      const op = this.consume().value as '*' | '/' | '%';
      const right = this.parseUnary();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  private parseUnary(): ExprNode {
    if (
      this.peek().type === 'OP' &&
      (this.peek().value === '!' || this.peek().value === '-')
    ) {
      const op = this.consume().value as '!' | '-';
      const operand = this.parseUnary();
      return { kind: 'unary', op, operand };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.consume();
      return { kind: 'literal', value: Number(tok.value) };
    }
    if (tok.type === 'STRING') {
      this.consume();
      return { kind: 'literal', value: tok.value };
    }
    if (tok.type === 'BOOLEAN') {
      this.consume();
      return { kind: 'literal', value: tok.value === 'true' };
    }
    if (tok.type === 'NULL') {
      this.consume();
      return { kind: 'literal', value: null };
    }
    if (tok.type === 'IDENT') {
      this.consume();
      return { kind: 'identifier', path: tok.value.split('.') };
    }
    if (tok.type === 'LPAREN') {
      this.consume();
      const expr = this.parseOr();
      this.expect('RPAREN', `Expected ')'`);
      return expr;
    }
    if (tok.type === 'LBRACKET') {
      this.consume();
      const items: ExprNode[] = [];
      if (this.peek().type !== 'RBRACKET') {
        items.push(this.parseOr());
        while (this.peek().type === 'COMMA') {
          this.consume();
          items.push(this.parseOr());
        }
      }
      this.expect('RBRACKET', `Expected ']'`);
      return { kind: 'array', items };
    }

    throw new ExpressionError(`Expected expression, got '${tok.value || 'EOF'}'`, tok.pos);
  }
}

export function parseExpression(input: string): ExprNode {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new ExpressionError('Empty expression', 0);
  }
  const tokens = tokenizeExpression(trimmed);
  return new Parser(tokens).parse();
}

export function extractIdentifiers(node: ExprNode): string[] {
  const found = new Set<string>();
  const walk = (n: ExprNode): void => {
    switch (n.kind) {
      case 'identifier':
        found.add(n.path[0]);
        break;
      case 'array':
        n.items.forEach(walk);
        break;
      case 'unary':
        walk(n.operand);
        break;
      case 'binary':
        walk(n.left);
        walk(n.right);
        break;
      case 'literal':
        break;
    }
  };
  walk(node);
  return Array.from(found);
}

function resolvePath(context: Record<string, ContextValue>, path: string[]): ContextValue {
  let current: unknown = context;
  for (const part of path) {
    if (current !== null && typeof current === 'object' && !Array.isArray(current)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return null;
    }
  }
  if (
    typeof current === 'string' ||
    typeof current === 'number' ||
    typeof current === 'boolean' ||
    current === null ||
    Array.isArray(current)
  ) {
    return current as ContextValue;
  }
  return null;
}

export function evaluateAst(node: ExprNode, context: Record<string, ContextValue>): ContextValue {
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'identifier':
      return resolvePath(context, node.path);
    case 'array':
      return node.items.map((item) => evaluateAst(item, context));
    case 'unary': {
      const val = evaluateAst(node.operand, context);
      if (node.op === '!') return !val;
      return -Number(val ?? 0);
    }
    case 'binary': {
      if (node.op === '&&') {
        return Boolean(evaluateAst(node.left, context)) && Boolean(evaluateAst(node.right, context));
      }
      if (node.op === '||') {
        return Boolean(evaluateAst(node.left, context)) || Boolean(evaluateAst(node.right, context));
      }
      const left = evaluateAst(node.left, context);
      const right = evaluateAst(node.right, context);
      switch (node.op) {
        case '==':
          return left === right;
        case '!=':
          return left !== right;
        case '<':
          return Number(left) < Number(right);
        case '<=':
          return Number(left) <= Number(right);
        case '>':
          return Number(left) > Number(right);
        case '>=':
          return Number(left) >= Number(right);
        case '+':
          if (typeof left === 'string' || typeof right === 'string') {
            return String(left ?? '') + String(right ?? '');
          }
          return Number(left) + Number(right);
        case '-':
          return Number(left) - Number(right);
        case '*':
          return Number(left) * Number(right);
        case '/':
          return Number(right) === 0 ? 0 : Number(left) / Number(right);
        case '%':
          return Number(right) === 0 ? 0 : Number(left) % Number(right);
        case 'in':
          if (Array.isArray(right)) return right.includes(left);
          if (typeof right === 'string') return right.includes(String(left ?? ''));
          return false;
      }
    }
  }
}

export function evaluateGuard(
  expression: string,
  context: Record<string, ContextValue>
): { passed: boolean; error?: string } {
  try {
    const ast = parseExpression(expression);
    return { passed: Boolean(evaluateAst(ast, context)) };
  } catch (err) {
    return {
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
