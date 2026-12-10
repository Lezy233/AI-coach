import { useId } from 'react'
import { AI_PROVIDERS } from './ai-providers'

/**
 * 「你的数据去了哪里」告知。
 *
 * 静态网页没有服务端，用户对「我填的东西发给了谁」几乎没有直觉，因此把四件事写明：
 * 本机存什么、发给谁、发了什么、怎么删。默认收起，避免首屏噪音，但必须可展开——
 * 这类信息藏在 README 里等于不存在。
 *
 * 服务商名单直接读注册表，不另抄一份：新增厂商时这里自动跟上。
 */
export function PrivacyNote() {
  const titleId = useId()

  return (
    <details className="privacy-note">
      <summary>你的数据去了哪里</summary>

      <div className="privacy-body" aria-labelledby={titleId}>
        <h4 id={titleId}>本机存什么</h4>
        <p>
          提交记录、分析历史、咨询记录、题单、画像与平台账号都存在浏览器的 IndexedDB 里，
          不会上传到任何服务器。API Key 加密后存在 localStorage 或 sessionStorage；
          默认的「不保存 Key」只让它存在当前标签页，关闭浏览器即消失。
        </p>

        <h4>发给谁</h4>
        <p>
          只有你点「生成分析」或「提问」时，浏览器才会直接向你选定的模型服务商发一次请求：
          {AI_PROVIDERS.map((provider) => provider.name).join('、')}。
          本项目没有自建服务器，请求不经过任何中间方。
        </p>

        <h4>发了什么</h4>
        <ul>
          <li>用户画像（水平定位、目标、每周题量等，你填什么就发什么）</li>
          <li>统计摘要（提交数、通过率、难度分布等聚合数字）</li>
          <li>
            提交记录：体检发送全量、咨询只发最近 60 条。
            <strong>提交编号已替换为本地生成的伪 ID</strong>，对方无法据此反查你的账号
          </li>
          <li>内置知识库中被检索命中的技巧与题单，以及你的提问原文</li>
        </ul>

        <h4>怎么删</h4>
        <p>
          「设置 › 数据」的「清除全部本地数据」会一次清空全部本机数据与 AI 配置；
          只想删 Key 用「设置 › AI 配置」的「清除 AI 配置」。
          换设备或清库前先导出一份备份包——它包含除 Key 与账号绑定外的全部数据。
        </p>

        <h4>仍需注意</h4>
        <p>
          提交记录本身是各平台公开可查的，题目组合依然可能暴露身份；
          加密口令内置在前端代码里，只避免明文可读，不是真正的机密保护。
          站点部署在公共域名下时，同一域名下的其它页面理论上能读到本机存储。
        </p>
      </div>
    </details>
  )
}
