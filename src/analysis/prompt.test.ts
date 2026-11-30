import { describe, expect, it } from 'vitest';
import { computeStats } from '../domain/stats';
import type { Submission } from '../domain/submission';
import type { AnalysisResult } from '../domain/analysis';
import type { UserProfile } from '../domain/profile';
import { PROMPT_VERSION, buildAnalysisMessages } from './prompt';

const submissions: Submission[] = [
	{
		platform: 'Luogu',
		submitId: 1,
		submitTime: new Date('2025-11-12T12:00:00.000Z'),
		submitStatus: 'WA',
		submitScore: 30,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1001',
			name: 'A+B Problem',
			difficulty: 1,
		},
	},
	{
		platform: 'Luogu',
		submitId: 2,
		submitTime: new Date('2025-11-13T12:00:00.000Z'),
		submitStatus: 'AC',
		submitScore: 100,
		submitContest: null,
		problem: {
			platform: 'Luogu',
			id: 'P1002',
			name: '过河卒',
			difficulty: 2,
		},
	},
];

const stats = computeStats(submissions);

const previousResult: AnalysisResult = {
	summary: '上一轮总结',
	suggestions: [
		{
			category: 'other',
			title: '上一轮建议',
			relatedProblems: [],
			basis: '上一轮依据',
		},
	],
};

const profile: UserProfile = {
	displayName: '猫娘',
	goal: '两个月内稳定通过 Div.2 C',
	notes: '每晚只有一小时，周末可以多练',
	updatedAt: new Date('2025-11-30T00:00:00.000Z'),
};

describe('buildAnalysisMessages', () => {
	it('组装 system 与 user 消息，并包含全量提交和统计', () => {
		const messages = buildAnalysisMessages({ submissions, stats, profile: null });

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'user',
		]);
		expect(messages[0].content).toContain('JSON');
		expect(messages[1].content).toContain('P1001');
		expect(messages[1].content).toContain('P1002');
		expect(messages[1].content).toContain('"total": 2');
		expect(messages[1].content).toContain('"accepted": 1');
		expect(messages[1].content).toContain('"byVerdict"');
	});

	it('有上一轮结果时将其作为 assistant 消息', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			previousResult,
		});

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'assistant',
			'user',
		]);
		expect(JSON.parse(messages[1].content)).toStrictEqual(previousResult);
		expect(messages[2].content).toContain('followUp');
	});

	it('上一轮结果为 null 时不添加 assistant 消息', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
			previousResult: null,
		});

		expect(messages.map(({ role }) => role)).toStrictEqual([
			'system',
			'user',
		]);
	});

	it('有画像时在统计数据之前注入用户画像小节', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile,
		});
		const userContent = messages[1].content;

		expect(userContent).toContain('## 用户画像');
		expect(userContent).toContain(profile.displayName);
		expect(userContent).toContain(profile.goal);
		expect(userContent).toContain(profile.notes);
		expect(userContent.indexOf('## 用户画像')).toBeLessThan(
			userContent.indexOf('## 统计数据'),
		);
		expect(userContent).not.toContain('本次未提供用户画像');
		// 规则区必须告知模型如何称呼用户
		expect(messages[0].content).toContain('displayName');
	});

	it('画像为 null 时省略小节并声明本次未提供画像', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: null,
		});
		const userContent = messages[1].content;

		expect(userContent).not.toContain('## 用户画像');
		expect(userContent).toContain('本次未提供用户画像');
		expect(userContent).toContain('## 统计数据');
	});

	it('画像字段为空串时以占位符呈现，不伪造称呼', () => {
		const messages = buildAnalysisMessages({
			submissions,
			stats,
			profile: {
				displayName: '   ',
				goal: '',
				notes: '',
				updatedAt: new Date('2025-12-01T00:00:00.000Z'),
			},
		});

		expect(messages[1].content).toContain('## 用户画像');
		expect(messages[1].content).toContain('（未填写）');
	});

	it('PROMPT_VERSION 已随 prompt 结构变更升到 2', () => {
		expect(PROMPT_VERSION).toBe(2);
	});
});
