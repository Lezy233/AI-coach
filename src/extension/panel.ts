import type { Submission } from "../domain/submission";
import type { DomScrapeProgress } from "../platforms/dom";
import { downloadSubmissions } from "./export";
import type { ExtensionSite } from "./site";

export const HOST_ID = "ai-coach-export-panel";

const styles = `
  :host {
    all: initial;
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  .panel {
    --background: #ffffff;
    --foreground: #18201c;
    --muted: #58645e;
    --border: #d8dfda;
    --accent: #176b43;
    --accent-hover: #105735;
    --accent-text: #ffffff;
    --secondary: #edf3ef;
    --secondary-hover: #e0eae4;
    --error: #b42318;
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 2147483647;
    width: 304px;
    max-width: calc(100vw - 32px);
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--background);
    box-shadow: 0 12px 32px rgba(17, 32, 24, 0.18);
    color: var(--foreground);
    font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
    color-scheme: light;
  }

  .eyebrow {
    margin: 0 0 2px;
    color: var(--accent);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  h2 {
    margin: 0;
    font-size: 18px;
    line-height: 1.35;
  }

  .description {
    margin: 6px 0 14px;
    color: var(--muted);
    font-size: 12px;
  }

  label {
    display: block;
    margin-bottom: 6px;
    font-size: 12px;
    font-weight: 600;
  }

  input {
    display: block;
    width: 100%;
    height: 40px;
    margin: 0 0 12px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 7px;
    outline: none;
    background: var(--background);
    color: var(--foreground);
    font: inherit;
  }

  input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 3px rgba(23, 107, 67, 0.16);
  }

  input:disabled {
    opacity: 0.65;
  }

  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  button {
    min-height: 40px;
    padding: 8px 12px;
    border: 1px solid transparent;
    border-radius: 7px;
    font: 600 13px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 3px solid rgba(23, 107, 67, 0.3);
    outline-offset: 2px;
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .fetch {
    background: var(--accent);
    color: var(--accent-text);
  }

  .fetch:not(:disabled):hover {
    background: var(--accent-hover);
  }

  .export, .cancel {
    border-color: var(--border);
    background: var(--secondary);
    color: var(--foreground);
  }

  .export:not(:disabled):hover, .cancel:not(:disabled):hover {
    background: var(--secondary-hover);
  }

  .cancel {
    grid-column: 1 / -1;
  }

  .cancel[hidden], .progress[hidden] {
    display: none;
  }

  .progress, .status {
    min-height: 18px;
    margin: 10px 0 0;
    color: var(--muted);
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  .progress {
    margin-bottom: -4px;
    font-variant-numeric: tabular-nums;
  }

  .status[data-kind="error"] {
    color: var(--error);
  }

  .note {
    margin: 10px 0 0;
    color: var(--muted);
    font-size: 11px;
    line-height: 1.5;
  }

  @media (prefers-color-scheme: dark) {
    .panel {
      --background: #18201c;
      --foreground: #f2f6f3;
      --muted: #b6c2ba;
      --border: #3b4840;
      --accent: #3fae76;
      --accent-hover: #52bd86;
      --accent-text: #08150e;
      --secondary: #26342b;
      --secondary-hover: #304237;
      --error: #ff8a80;
      color-scheme: dark;
    }

    input:focus {
      box-shadow: 0 0 0 3px rgba(63, 174, 118, 0.22);
    }
  }
`;

function formatProgress(progress: DomScrapeProgress): string {
	if (progress.page > 0) {
		return `进度：已获取 ${String(progress.fetched)} 条（第 ${String(progress.page)} 页）`;
	}

	if (progress.total !== null) {
		return `进度：${String(progress.fetched)}/${String(progress.total)}`;
	}

	return `进度：已获取 ${String(progress.fetched)} 条`;
}

/**
 * 挂载导出面板。
 *
 * 面板本身不含任何平台知识：站点差异全部来自 `ExtensionSite`
 * （标题、输入字段、地址推断、抓取实现），新增平台只需再加一个适配器。
 */
export function mountPanel(site: ExtensionSite): void {
	if (document.getElementById(HOST_ID) !== null) {
		return;
	}

	const host = document.createElement("div");
	host.id = HOST_ID;

	const shadow = host.attachShadow({ mode: "open" });
	shadow.innerHTML = `
    <style>${styles}</style>
    <section class="panel" aria-labelledby="ai-coach-title">
      <p class="eyebrow">AI Coach</p>
      <h2 id="ai-coach-title">导出${site.label}提交</h2>
      <p class="description">在当前浏览器状态下抓取，数据仅保存在本机。</p>
      <form novalidate>
        <label for="ai-coach-target">${site.fieldLabel}</label>
        <input
          id="ai-coach-target"
          name="target"
          type="text"
          inputmode="${site.numeric ? "numeric" : "text"}"
          autocomplete="off"
          spellcheck="false"
          placeholder="${site.placeholder}"
          required
        />
        <div class="actions">
          <button class="fetch" type="submit">抓取提交</button>
          <button class="export" type="button" disabled>导出 JSON</button>
          <button class="cancel" type="button" hidden>中止抓取</button>
        </div>
      </form>
      <p class="progress" hidden>进度：0/…</p>
      <p class="status" role="status" aria-live="polite">填写${site.fieldLabel}后开始抓取。</p>
      <p class="note">${site.hint}</p>
    </section>
  `;

	const form = shadow.querySelector<HTMLFormElement>("form")!;
	const input = shadow.querySelector<HTMLInputElement>("input")!;
	const fetchButton = shadow.querySelector<HTMLButtonElement>(".fetch")!;
	const exportButton = shadow.querySelector<HTMLButtonElement>(".export")!;
	const cancelButton = shadow.querySelector<HTMLButtonElement>(".cancel")!;
	const progress = shadow.querySelector<HTMLParagraphElement>(".progress")!;
	const status = shadow.querySelector<HTMLParagraphElement>(".status")!;

	let submissions: Submission[] | undefined;
	let resultTarget: string | undefined;
	let activeController: AbortController | undefined;
	let observedLocationTarget = site.targetFromLocation(window.location);

	input.value = observedLocationTarget;

	function setStatus(message: string, kind: "idle" | "error" = "idle"): void {
		status.textContent = message;
		status.dataset.kind = kind;
	}

	function currentTarget(): string | null {
		return site.normalizeTarget(input.value);
	}

	function updateExportButton(): void {
		exportButton.disabled =
			submissions === undefined || resultTarget !== currentTarget();
	}

	function syncTargetFromLocation(): void {
		const target = site.targetFromLocation(window.location);

		if (target === "" || target === observedLocationTarget) {
			return;
		}

		observedLocationTarget = target;
		input.value = target;
		updateExportButton();

		if (activeController === undefined && submissions !== undefined) {
			setStatus("采集目标已随页面地址变化，请重新抓取。");
		}
	}

	input.addEventListener("input", () => {
		updateExportButton();

		if (submissions !== undefined && resultTarget !== currentTarget()) {
			setStatus("采集目标已变化，请重新抓取。");
		}
	});

	cancelButton.addEventListener("click", () => {
		activeController?.abort();
		cancelButton.disabled = true;
		setStatus("正在中止抓取…");
	});

	form.addEventListener("submit", async (event) => {
		event.preventDefault();

		const target = currentTarget();

		if (target === null) {
			setStatus(`请输入有效的${site.fieldLabel}。`, "error");
			input.focus();
			return;
		}

		const controller = new AbortController();
		activeController = controller;
		submissions = undefined;
		resultTarget = undefined;
		input.disabled = true;
		fetchButton.disabled = true;
		fetchButton.textContent = "抓取中…";
		exportButton.disabled = true;
		cancelButton.hidden = false;
		cancelButton.disabled = false;
		progress.hidden = false;
		progress.textContent = "进度：0/…";
		setStatus("正在抓取提交记录，可随时中止。");

		try {
			const result = await site.fetch(target, {
				signal: controller.signal,
				onProgress: (current) => {
					progress.textContent = formatProgress(current);
				},
			});

			if (controller.signal.aborted) {
				return;
			}

			submissions = result;
			resultTarget = target;
			setStatus(`已获取 ${String(result.length)} 条提交，可以导出 JSON。`);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				setStatus("抓取已中止。");
			} else {
				const message = error instanceof Error ? error.message : "未知错误";
				setStatus(`抓取失败：${message}`, "error");
			}
		} finally {
			activeController = undefined;
			input.disabled = false;
			fetchButton.disabled = false;
			fetchButton.textContent = "抓取提交";
			cancelButton.hidden = true;
			updateExportButton();
		}
	});

	exportButton.addEventListener("click", () => {
		if (submissions === undefined || resultTarget === undefined) {
			return;
		}

		downloadSubmissions(site.source, resultTarget, submissions);
		setStatus(`已导出 ${String(submissions.length)} 条提交记录。`);
	});

	window.addEventListener("popstate", syncTargetFromLocation);
	window.setInterval(syncTargetFromLocation, 500);

	document.body.append(host);
}
