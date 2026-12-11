import { describe, expect, it } from 'vitest';
import type { AnalysisProblemRef, AnalysisResult } from './analysis';
import type { ConsultProblemRef, ConsultResult } from './consult';
import {
	analysisCitationSample,
	citationModelLabel,
	consultCitationSample,
	countAnalysisCitations,
	countConsultCitations,
	formatCitationRate,
	summarizeCitationQuality,
	UNKNOWN_MODEL_LABEL,
	type CitationSample,
} from './citation-quality';

function problemRef(id: string): AnalysisProblemRef {
	return {
		platform: 'Luogu',
		id,
		name: `题目 ${id}`,
		difficulty: 2,
		source: 'pack-test',
		reason: '练手',
	};
}

function analysisResult(refCount: number): AnalysisResult {
	return {
		summary: '总结',
		suggestions: refCount === 0
			? []
			: [{
				category: '接触新知识点',
				title: '建议',
				relatedProblems: Array.from({ length: refCount }, (_, index) => problemRef(`P${index + 1}`)),
				basis: '依据',
			}],
	};
}

function consultProblemRef(id: string): ConsultProblemRef {
	return {
		platform: 'Codeforces',
		id,
		name: null,
		difficulty: null,
		source: null,
		reason: '练手',
	};
}

function consultResult(problemCount: number, kbRefCount: number): ConsultResult {
	return {
		reply: '回答',
		problems: Array.from({ length: problemCount }, (_, index) => consultProblemRef(`${index + 1000}A`)),
		kbRefs: Array.from({ length: kbRefCount }, (_, index) => ({
			id: `tip-${index}`,
			kind: 'tip' as const,
			note: '参考',
		})),
		gaps: [{ topic: '某个缺口', reason: '需要它' }],
	};
}

function sample(model: string | null, total: number, rejected: number): CitationSample {
	return { model, total, rejected };
}

describe('summarizeCitationQuality', () => {
	it('空记录：总引用为 0，幻觉率为 null 而不是 0', () => {
		expect(summarizeCitationQuality([])).toStrictEqual({
			overall: { total: 0, rejected: 0, rate: null },
			byModel: [],
		});
	});

	it('有记录但没有引用：分母为 0 时率为 null', () => {
		const summary = summarizeCitationQuality([sample('deepseek-chat', 0, 0)]);

		expect(summary.overall.total).toBe(0);
		expect(summary.overall.rate).toBeNull();
		expect(summary.byModel).toStrictEqual([
			{ model: 'deepseek-chat', total: 0, rejected: 0, rate: null },
		]);
	});

	it('没有剔除时率为 0', () => {
		const summary = summarizeCitationQuality([
			sample('deepseek-chat', 6, 0),
			sample('deepseek-chat', 4, 0),
		]);

		expect(summary.overall).toStrictEqual({ total: 10, rejected: 0, rate: 0 });
		expect(summary.byModel).toStrictEqual([
			{ model: 'deepseek-chat', total: 10, rejected: 0, rate: 0 },
		]);
	});

	it('全部剔除时率为 1', () => {
		const summary = summarizeCitationQuality([sample('deepseek-chat', 3, 3)]);

		expect(summary.overall.rate).toBe(1);
	});

	it('按模型分组，各组分母互不串，引用多的模型排在前面', () => {
		const summary = summarizeCitationQuality([
			sample('deepseek-chat', 2, 1),
			sample('glm-4.5', 9, 0),
			sample('deepseek-chat', 2, 1),
			sample(null, 1, 1),
		]);

		expect(summary.overall).toStrictEqual({ total: 14, rejected: 3, rate: 3 / 14 });
		expect(summary.byModel).toStrictEqual([
			{ model: 'glm-4.5', total: 9, rejected: 0, rate: 0 },
			{ model: 'deepseek-chat', total: 4, rejected: 2, rate: 0.5 },
			{ model: null, total: 1, rejected: 1, rate: 1 },
		]);
	});

	it('只有未知模型的记录也能统计', () => {
		const summary = summarizeCitationQuality([sample(null, 4, 2)]);

		expect(summary.byModel).toHaveLength(1);
		expect(citationModelLabel(summary.byModel[0].model)).toBe(UNKNOWN_MODEL_LABEL);
	});
});

describe('countAnalysisCitations', () => {
	it('分母是被接受与被剔除之和', () => {
		expect(countAnalysisCitations(analysisResult(3), [
			{ key: 'Luogu/P9999', reason: '不在候选范围内' },
		])).toStrictEqual({ total: 4, rejected: 1 });
	});

	it('rejected 缺失时按 0 计（老记录与备份导入的记录没有这个字段）', () => {
		expect(countAnalysisCitations(analysisResult(2))).toStrictEqual({ total: 2, rejected: 0 });
	});

	it('没有任何引用时总数为 0', () => {
		expect(countAnalysisCitations(analysisResult(0), [])).toStrictEqual({ total: 0, rejected: 0 });
	});
});

describe('countConsultCitations', () => {
	it('题目与知识库引用都计入分母，gaps 不计入', () => {
		expect(countConsultCitations(consultResult(2, 1), [
			{ kind: 'problem', key: 'Luogu/P9999', reason: '不在候选范围内' },
			{ kind: 'kbRef', key: 'tip-404', reason: '知识库没有这个条目' },
		])).toStrictEqual({ total: 5, rejected: 2 });
	});
});

describe('采样函数', () => {
	it('体检记录缺 model 时归入 null（未知模型）', () => {
		expect(analysisCitationSample({
			result: analysisResult(1),
			rejected: [{ key: 'Luogu/P9999', reason: '不在候选范围内' }],
		})).toStrictEqual({ model: null, total: 2, rejected: 1 });
	});

	it('咨询记录带 model 时原样保留', () => {
		expect(consultCitationSample({
			model: 'glm-4.5',
			result: consultResult(1, 0),
			rejected: [],
		})).toStrictEqual({ model: 'glm-4.5', total: 1, rejected: 0 });
	});
});

describe('formatCitationRate', () => {
	it('率为 null 时说「暂无引用」，不写成 0%', () => {
		expect(formatCitationRate({ total: 0, rejected: 0, rate: null })).toBe('暂无引用');
	});

	it('率保留一位小数', () => {
		expect(formatCitationRate({ total: 3, rejected: 1, rate: 1 / 3 })).toBe('33.3%');
	});
});
