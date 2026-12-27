import { describe, expect, it } from 'vitest';
import { compareValues, filterRows, label, lines, fileUrl } from './util';

describe('util', () => {
  it('filters nested values without regard to case', () => {
    const rows = [{ issue: { title: 'Alpha' } }, { issue: { title: 'Beta' } }];
    expect(filterRows(rows, 'ALP')).toHaveLength(1);
    expect(filterRows(rows, '  ')).toHaveLength(2);
  });
  it('orders severities by rank and numbers numerically', () => {
    expect(['Low', 'Critical', 'Medium'].sort(compareValues)).toEqual(['Critical', 'Medium', 'Low']);
    expect([10, 2].sort(compareValues)).toEqual([2, 10]);
  });
  it('splits selector lists and encodes file keys', () => {
    expect(lines(' a \n\n b ')).toEqual(['a', 'b']);
    expect(fileUrl('screenshots/a b.png')).toBe('/api/files?path=screenshots%2Fa%20b.png');
  });
  it('never labels an unexecuted outcome as passed', () => {
    for (const outcome of ['NotAssessed', 'Blocked', 'Skipped']) expect(label(outcome)).not.toBe(label('Passed'));
  });
});
