import { useEffect, useId, useRef, useState } from "react";
import { verifyAtCoderAccount } from "../platforms/atcoder/verify";
import { verifyCodeforcesAccount } from "../platforms/codeforces/verify";
import {
  ACCOUNT_PLATFORMS,
  verifyLuoguAccountInput,
  type AccountPlatform,
  type AccountProfile,
  type AccountVerifyResult,
  type PlatformAccount,
} from "../platforms/account";
import { isFetchablePlatform } from "../platforms/fetch";
import type { Submission } from "../domain/submission";
import { findAccount } from "./account-store";
import { ExtensionDownload } from "./ExtensionDownload";
import { Note } from "./Note";
import { useAccounts } from "./hooks/useAccounts";
import { usePlatformSync } from "./hooks/usePlatformSync";

type PlatformSpec = {
  /** 平台短名，用于摘要行 */
  label: string;
  /** 输入框标题 */
  fieldLabel: string;
  placeholder: string;
  hint: string;
  numeric: boolean;
};

const PLATFORM_SPECS: Record<AccountPlatform, PlatformSpec> = {
  Luogu: {
    label: "洛谷",
    fieldLabel: "洛谷 UID",
    placeholder: "851600，或粘贴个人主页链接",
    hint: "这里只做格式校验。数据由浏览器扩展抓取后导出 JSON 导入；扩展在下面的「下载扩展」里拿到，UID 与扩展里填写的一致即可。",
    numeric: true,
  },
  Codeforces: {
    label: "Codeforces",
    fieldLabel: "Codeforces handle",
    placeholder: "tourist，或粘贴个人主页链接",
    hint: "不需要口令或 API Key：提交接口匿名公开，账号只决定「抓谁的数据」。校验通过后会显示资料供你确认。",
    numeric: false,
  },
  AtCoder: {
    label: "AtCoder",
    fieldLabel: "AtCoder 用户名",
    placeholder: "tourist，或粘贴个人主页链接",
    hint: "数据经第三方 kenkoooo 获取，提交记录可能有数分钟延迟；官方站点不提供个人提交接口。",
    numeric: false,
  },
};

/**
 * 需要浏览器扩展才能拿到数据的平台。
 *
 * 洛谷的提交列表接口只认同源登录态，页面侧无法直接同步；因此这一行的意义
 * 不在「绑定」，而在「顺便把入口给到用户」——扩展是链路的起点。
 */
const EXTENSION_PLATFORMS: ReadonlySet<AccountPlatform> = new Set<AccountPlatform>(["Luogu"]);

type RowStatus = "idle" | "verifying" | "saved" | "error";

type RowState = {
  /** null 表示用户尚未改动，输入框回显已绑定的规范标识 */
  draft: string | null;
  status: RowStatus;
  message: string;
};

type RowStates = Record<AccountPlatform, RowState>;

function emptyRows(): RowStates {
  return {
    Luogu: { draft: null, status: "idle", message: "" },
    Codeforces: { draft: null, status: "idle", message: "" },
    AtCoder: { draft: null, status: "idle", message: "" },
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : "未知错误";
}

function formatDate(value: Date | null): string {
  if (value === null || Number.isNaN(value.getTime())) {
    return "未知";
  }

  return value.toISOString().slice(0, 10);
}

function describeProfile(profile: AccountProfile): string {
  if (profile.platform === "Codeforces") {
    const parts: string[] = [];

    if (profile.rating !== null) {
      const max = profile.maxRating === null ? "" : `（最高 ${String(profile.maxRating)}）`;
      parts.push(`rating ${String(profile.rating)}${max}`);
    }

    if (profile.rank !== null) {
      parts.push(profile.rank);
    }

    if (profile.organization !== null) {
      parts.push(profile.organization);
    }

    return parts.length > 0 ? parts.join(" · ") : "平台未提供评分";
  }

  if (profile.platform === "AtCoder") {
    const parts: string[] = [];

    parts.push(profile.acCount === null ? "AC 数未知" : `AC ${String(profile.acCount)} 题`);

    if (profile.acRank !== null) {
      parts.push(`排名 ${String(profile.acRank)}`);
    }

    if (profile.sampledSubmissions > 0) {
      const suffix = profile.sampledTruncated ? "+" : "";
      parts.push(`可见提交 ${String(profile.sampledSubmissions)}${suffix} 条`);
      parts.push(`最早 ${formatDate(profile.firstSubmitAt)}`);
    } else {
      parts.push("暂无提交记录");
    }

    return parts.join(" · ");
  }

  return `UID ${String(profile.uid)} · 提交记录由插件导入`;
}

function runVerify(
  platform: AccountPlatform,
  raw: string,
  signal: AbortSignal,
): Promise<AccountVerifyResult> {
  if (platform === "Luogu") {
    return Promise.resolve(verifyLuoguAccountInput(raw));
  }

  if (platform === "Codeforces") {
    return verifyCodeforcesAccount(raw, { signal });
  }

  return verifyAtCoderAccount(raw, { signal });
}

type AccountPanelProps = {
  /** 本地全部提交，仅用于推导增量同步的游标 */
  subs: readonly Submission[];
  importSubmissions: (
    batch: Submission[],
  ) => Promise<{ imported: number; overwritten: number }>;
};

function AccountCard({ account }: { account: PlatformAccount }) {
  const profile = account.profile;

  return (
    <div className="account-card">
      <div className="account-card-head">
        {profile.platform === "Codeforces" && profile.avatarUrl !== null && (
          <img
            className="account-card-avatar"
            src={profile.avatarUrl}
            alt=""
            width={24}
            height={24}
            loading="lazy"
          />
        )}
        <span className="account-card-name">{account.handle}</span>
      </div>
      <p className="account-card-meta">{describeProfile(profile)}</p>
      <p className="account-card-meta">
        校验于 {account.verifiedAt.toLocaleString("zh-CN", { hour12: false })}
      </p>
    </div>
  );
}

export function AccountPanel({ subs, importSubmissions }: AccountPanelProps) {
  const { accounts, save, remove } = useAccounts();
  const {
    states: syncStates,
    sync,
    abort: abortSync,
  } = usePlatformSync({ subs, importSubmissions });
  const titleId = useId();
  const [rows, setRows] = useState<RowStates>(emptyRows);
  const controllers = useRef<Partial<Record<AccountPlatform, AbortController>>>({});

  // 卸载时中断仍在进行的校验，避免状态更新落在已卸载组件上
  useEffect(() => {
    const pending = controllers.current;

    return () => {
      for (const controller of Object.values(pending)) {
        controller?.abort();
      }
    };
  }, []);

  const setRow = (platform: AccountPlatform, patch: Partial<RowState>) => {
    setRows((current) => ({
      ...current,
      [platform]: { ...current[platform], ...patch },
    }));
  };

  /** 输入框的显示值：用户改过就用草稿，否则回显已绑定的规范标识 */
  const valueOf = (platform: AccountPlatform): string => {
    const draft = rows[platform].draft;

    if (draft !== null) {
      return draft;
    }

    return findAccount(accounts, platform)?.handle ?? "";
  };

  const verify = async (platform: AccountPlatform, value: string) => {
    const raw = value.trim();

    if (raw === "") {
      setRow(platform, { status: "error", message: "请先填写用户名或粘贴个人主页链接。" });
      return;
    }

    controllers.current[platform]?.abort();
    const controller = new AbortController();
    controllers.current[platform] = controller;

    setRow(platform, { status: "verifying", message: "正在向平台校验…" });

    const result = await runVerify(platform, raw, controller.signal);

    // 被后发的一次校验取代时，丢弃这次结果
    if (controller.signal.aborted) {
      return;
    }

    if (!result.ok) {
      setRow(platform, { status: "error", message: result.failure.message });
      return;
    }

    try {
      await save(result.account);
      setRow(platform, {
        draft: result.account.handle,
        status: "saved",
        message: `已绑定 ${result.account.handle}。`,
      });
    } catch (error) {
      setRow(platform, {
        status: "error",
        message: `写入本地数据库失败：${describeError(error)}`,
      });
    }
  };

  const handleBlur = (platform: AccountPlatform, value: string) => {
    const trimmed = value.trim();

    if (rows[platform].status === "verifying" || trimmed === "") {
      return;
    }

    // 与已绑定标识一致时无需重复校验
    const saved = findAccount(accounts, platform);

    if (saved !== undefined && saved.handle === trimmed) {
      return;
    }

    void verify(platform, trimmed);
  };

  const handleRemove = async (platform: AccountPlatform) => {
    controllers.current[platform]?.abort();

    try {
      await remove(platform);
      setRow(platform, { draft: null, status: "idle", message: "已解除绑定。" });
    } catch (error) {
      setRow(platform, { status: "error", message: `解除失败：${describeError(error)}` });
    }
  };

  return (
    <section className="settings-section" aria-labelledby={titleId}>
      <h2 id={titleId}>账号绑定</h2>

      <div className="account-list">
        {ACCOUNT_PLATFORMS.map((platform) => {
          const spec = PLATFORM_SPECS[platform];
          const row = rows[platform];
          const saved = findAccount(accounts, platform);
          const inputId = `${titleId}-${platform}`;

          return (
            <div className="account-row" key={platform}>
              <div className="account-row-head">
                <label htmlFor={inputId}>{spec.fieldLabel}</label>
                <span className="account-badge" data-state={saved === undefined ? "unbound" : "bound"}>
                  {saved === undefined ? "未绑定" : "已绑定"}
                </span>
              </div>

              <div className="settings-inline">
                <input
                  id={inputId}
                  type="text"
                  inputMode={spec.numeric ? "numeric" : "text"}
                  value={valueOf(platform)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={spec.placeholder}
                  onChange={(event) => {
                    setRow(platform, {
                      draft: event.target.value,
                      status: row.status === "error" ? "idle" : row.status,
                      message: "",
                    });
                  }}
                  onBlur={(event) => {
                    handleBlur(platform, event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void verify(platform, event.currentTarget.value);
                    }
                  }}
                />
                <button
                  type="button"
                  className="settings-secondary"
                  disabled={row.status === "verifying"}
                  onClick={() => {
                    void verify(platform, valueOf(platform));
                  }}
                >
                  {row.status === "verifying" ? "校验中…" : "校验"}
                </button>
                {saved !== undefined && (
                  <button
                    type="button"
                    className="settings-danger"
                    onClick={() => {
                      void handleRemove(platform);
                    }}
                  >
                    解除
                  </button>
                )}
              </div>

              <Note summary="数据从哪来">{spec.hint}</Note>

              {EXTENSION_PLATFORMS.has(platform) && <ExtensionDownload />}

              {row.message !== "" && (
                <p
                  className="account-status"
                  data-kind={row.status}
                  role={row.status === "error" ? "alert" : "status"}
                  aria-live="polite"
                >
                  {row.message}
                </p>
              )}

              {saved !== undefined && <AccountCard account={saved} />}

              {isFetchablePlatform(platform) && saved !== undefined && (
                <div className="account-sync">
                  <div className="settings-inline">
                    <button
                      type="button"
                      className="settings-secondary"
                      disabled={syncStates[platform].status === "running"}
                      onClick={() => {
                        void sync(platform, saved.handle);
                      }}
                    >
                      {syncStates[platform].status === "running" ? "同步中…" : "同步提交记录"}
                    </button>
                    {syncStates[platform].status === "running" && (
                      <button
                        type="button"
                        className="settings-danger"
                        onClick={() => {
                          abortSync(platform);
                        }}
                      >
                        取消
                      </button>
                    )}
                  </div>

                  {syncStates[platform].message !== "" && (
                    <p
                      className="account-status"
                      data-kind={syncStates[platform].status}
                      role={syncStates[platform].status === "error" ? "alert" : "status"}
                      aria-live="polite"
                    >
                      {syncStates[platform].message}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
