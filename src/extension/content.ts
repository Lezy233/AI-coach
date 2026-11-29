import { mountPanel } from "./panel";
import { pickSite } from "./site";

/**
 * 扩展的内容脚本入口。
 *
 * manifest 里配置的每个站点都会注入同一个脚本，由 `pickSite` 按 hostname
 * 选适配器——这样新增平台只需增加一个 site 适配器与一条 matches 规则。
 */
const site = pickSite(window.location);

if (site !== undefined) {
	mountPanel(site);
}
