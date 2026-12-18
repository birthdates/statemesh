import { describe, expect, it } from 'vitest';
import {
  evaluateAst,
  evaluateGuard,
  ExpressionError,
  extractIdentifiers,
  parseExpression,
} from '../src/core/expression.js';

describe('guard expression parser & evaluator', () => {
  it('evaluates arithmetic, comparison, and boolean logic accurately', () => {
    const ctx = { retries: 2, maxRetries: 3, blocked: false, role: 'admin' };
    expect(evaluateGuard('retries < maxRetries && !blocked', ctx)).toEqual({ passed: true });
    expect(evaluateGuard('retries >= maxRetries || blocked', ctx)).toEqual({ passed: false });
    expect(evaluateGuard('(retries + 1) == maxRetries', ctx)).toEqual({ passed: true });
    expect(evaluateGuard('role in ["admin", "owner"]', ctx)).toEqual({ passed: true });
    expect(evaluateGuard('role in ["viewer", "guest"]', ctx)).toEqual({ passed: false });
  });

  it('supports human-readable boolean keywords (and / or / not)', () => {
    const ctx = { a: true, b: false };
    expect(evaluateGuard('a and not b', ctx)).toEqual({ passed: true });
    expect(evaluateGuard('b or a', ctx)).toEqual({ passed: true });
  });

  it('handles dotted identifier paths safely without eval', () => {
    const ast = parseExpression('order.total > 100 && !user.banned');
    const refs = extractIdentifiers(ast);
    expect(refs).toEqual(['order', 'user']);
    expect(evaluateAst(ast, { order: null, user: null })).toBe(false);
  });

  it('throws ExpressionError on malformed syntax', () => {
    expect(() => parseExpression('retries <')).toThrow(ExpressionError);
    expect(() => parseExpression('(amount > 0')).toThrow(ExpressionError);
    expect(() => parseExpression('"unterminated')).toThrow(ExpressionError);
    expect(() => parseExpression('')).toThrow(ExpressionError);
  });

  it('returns structured error without crashing inside evaluateGuard', () => {
    const res = evaluateGuard('foo @ bar', { foo: 1, bar: 2 });
    expect(res.passed).toBe(false);
    expect(res.error).toBeDefined();
  });
});
