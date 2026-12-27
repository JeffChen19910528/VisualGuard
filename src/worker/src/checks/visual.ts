import { diffImages } from '../diff.js';
import type { BaselineRef, Finding, VisualResult } from '../types.js';

export interface VisualCheck { visual?: VisualResult; finding?: Finding; note?: string }

export async function compareToBaseline(baseline: BaselineRef | undefined, screenshot: string, diffPath: string, pixelThreshold: number, maxDiffRatio: number): Promise<VisualCheck> {
  if (!baseline) return { visual: { status: 'NoBaseline' }, note: '尚未建立 Baseline' };
  try {
    const result = await diffImages(baseline.path, screenshot, diffPath, pixelThreshold, baseline.rects ?? []);
    const different = result.diffRatio > maxDiffRatio;
    const visual: VisualResult = { status: different ? 'Different' : 'Match', diffPixels: result.diffPixels, diffRatio: result.diffRatio, diffPath, regions: result.regions, baselinePath: baseline.path };
    if (!different) return { visual };
    return { visual, finding: { ruleId: 'VG-VIS-001', confidence: 'High', confidenceReason: '超過設定的像素差異容忍度', source: 'Visual Diff', message: `畫面與 Baseline 差異 ${(result.diffRatio * 100).toFixed(3)}%`,
      measurements: { diffPixels: result.diffPixels, diffRatio: result.diffRatio, regions: result.regions.slice(0, 10) }, screenshot: diffPath } };
  } catch (e) { return { note: `比對失敗：${String(e).split('\n')[0]}` }; }
}
