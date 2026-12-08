import type { ReactNode } from 'react'

type NoteProps = {
  /** 折叠态上显示的标题 */
  summary?: string
  children: ReactNode
}

/**
 * 实现细节与背景说明的统一容器：默认收起，按需展开。
 *
 * 判据：这句话写在这里，是为了让用户「现在就能做出正确操作」吗？
 * 不是的话（讲接口限制、讲字段名、讲成本推导）就收进 Note，
 * 而不是常驻在表单上方——常驻说明会把真正要做的操作淹掉。
 */
export function Note({ summary = '说明', children }: NoteProps) {
  return (
    <details className="note">
      <summary>{summary}</summary>
      <div className="note-body">{children}</div>
    </details>
  )
}
