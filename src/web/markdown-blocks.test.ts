import { describe, expect, it } from 'vitest'
import { parseInlineSpans, parseMarkdownBlocks } from './markdown-blocks'

describe('parseMarkdownBlocks', () => {
  it('段落按空行切分，行内换行合并成一段', () => {
    const blocks = parseMarkdownBlocks('第一行\n第二行\n\n第二段')

    expect(blocks).toStrictEqual([
      { type: 'paragraph', text: '第一行 第二行' },
      { type: 'paragraph', text: '第二段' },
    ])
  })

  it('区分二级与三级标题', () => {
    const blocks = parseMarkdownBlocks('## 小节\n\n### 子小节')

    expect(blocks).toStrictEqual([
      { type: 'heading', level: 2, text: '小节' },
      { type: 'heading', level: 3, text: '子小节' },
    ])
  })

  it('无序列表合并为一个块，遇到有序列表即开新块', () => {
    const blocks = parseMarkdownBlocks('- 甲\n- 乙\n1. 丙\n2. 丁')

    expect(blocks).toStrictEqual([
      { type: 'list', ordered: false, items: ['甲', '乙'] },
      { type: 'list', ordered: true, items: ['丙', '丁'] },
    ])
  })

  it('围栏代码块保留语言与原文，块内不再解析 markdown', () => {
    const blocks = parseMarkdownBlocks('```cpp\nint main() {\n  return 0;\n}\n```\n\n收尾')

    expect(blocks).toStrictEqual([
      { type: 'code', language: 'cpp', code: 'int main() {\n  return 0;\n}' },
      { type: 'paragraph', text: '收尾' },
    ])
  })

  it('未闭合的围栏按到结尾处理，不丢内容', () => {
    const blocks = parseMarkdownBlocks('```\nabc')

    expect(blocks).toStrictEqual([
      { type: 'code', language: '', code: 'abc' },
    ])
  })
})

describe('parseInlineSpans', () => {
  it('无行内代码时原样返回单段', () => {
    expect(parseInlineSpans('普通文本')).toStrictEqual([
      { code: false, text: '普通文本' },
    ])
  })

  it('按反引号切出行内代码', () => {
    expect(parseInlineSpans('写 `ios::sync_with_stdio(false)` 即可')).toStrictEqual([
      { code: false, text: '写 ' },
      { code: true, text: 'ios::sync_with_stdio(false)' },
      { code: false, text: ' 即可' },
    ])
  })

  it('反引号未闭合时退回普通文本，不误判为代码', () => {
    expect(parseInlineSpans('漏了 `反引号')).toStrictEqual([
      { code: false, text: '漏了 ' },
      { code: false, text: '`反引号' },
    ])
  })
})
