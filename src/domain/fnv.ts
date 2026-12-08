/**
 * FNV-1a 64 位哈希，按 UTF-8 字节计算。
 *
 * 用途只有两个，都不需要抗攻击性，只需要「稳定 + 分布开」：
 * - 知识库内容版本（`computeKbVersion`）；
 * - 提交记录的本地伪 ID（`submissionPseudonym`）。
 *
 * 按字节而不是按 charCode 计算，中文不会被截断成同一个低位；
 * 定长 16 位十六进制输出，便于截取前若干位做展示。
 */
const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

export function fnv1a64(input: string): string {
	let hash = FNV_OFFSET_BASIS;

	for (const byte of new TextEncoder().encode(input)) {
		hash ^= BigInt(byte);
		hash = (hash * FNV_PRIME) & MASK_64;
	}

	return hash.toString(16).padStart(16, '0');
}
