import { describe, expect, it } from 'vitest';
import { formatPrecise, formatSpan, parseTimeInput } from '../src/lib/time';

describe('formatSpan', () => {
  it('shows short ranges in seconds and long ranges as a clock', () => {
    expect(formatSpan(1_880)).toBe('1.88 с');
    expect(formatSpan(20)).toBe('0.02 с');
    expect(formatSpan(83_400)).toBe('1:23.4');
  });
});

describe('parseTimeInput', () => {
  it('reads m:ss.cc and h:mm:ss.cc', () => {
    expect(parseTimeInput('0:18.88')).toBe(18880);
    expect(parseTimeInput('1:02:03.45')).toBe(3_723_450);
    expect(parseTimeInput('1:00:00')).toBe(3_600_000);
  });

  it('reads plain seconds and comma decimals', () => {
    expect(parseTimeInput('18.88')).toBe(18880);
    expect(parseTimeInput('0:18,88')).toBe(18880);
    expect(parseTimeInput('18,5')).toBe(18500);
    expect(parseTimeInput('18')).toBe(18000);
  });

  it('accepts explicit units', () => {
    expect(parseTimeInput('18880ms')).toBe(18880);
    expect(parseTimeInput('18.88s')).toBe(18880);
    expect(parseTimeInput(' 18880 ms ')).toBe(18880);
  });

  it('keeps sub-centisecond precision if it is typed', () => {
    expect(parseTimeInput('0:18.882')).toBe(18882);
  });

  it('rejects malformed values', () => {
    expect(parseTimeInput('')).toBeNull();
    expect(parseTimeInput('abc')).toBeNull();
    expect(parseTimeInput('1:75')).toBeNull();
    expect(parseTimeInput('1:75:00')).toBeNull();
    expect(parseTimeInput('1:2:75')).toBeNull();
    expect(parseTimeInput('1:2:3:4')).toBeNull();
    expect(parseTimeInput('1.5:2')).toBeNull();
    expect(parseTimeInput('-1')).toBeNull();
  });

  it('round-trips the displayed value', () => {
    expect(parseTimeInput(formatPrecise(18882))).toBe(18880);
    expect(parseTimeInput(formatPrecise(3_723_450))).toBe(3_723_450);
  });
});
