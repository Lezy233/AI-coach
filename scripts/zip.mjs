import { deflateRawSync } from 'node:zlib'

/**
 * 最小 ZIP 写入器。
 *
 * 只为一件事存在：把 `dist-extension/` 打成一个用户能双击解压的 zip。
 * 不引第三方依赖的理由是构建链只有 node 与 vite，为了一个 3 文件的包多装一个
 * 打包库（及其传递依赖）不划算；而 zip 的「本地头 + 中央目录 + EOCD」结构
 * 是公开且稳定的，写出来也就一百行。
 *
 * 一并放弃的能力（都是刻意不实现）：ZIP64（>4GB 用不上）、加密、分卷、
 * 目录条目、扩展字段。任何一个真被需要时再补，而不是现在预留一半。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)

  for (let index = 0; index < 256; index += 1) {
    let value = index

    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }

    table[index] = value >>> 0
  }

  return table
})()

/** 固定时间戳（2024-01-01 00:00），让同一份输入产出逐字节相同的包 */
const DOS_TIME = 0
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1

const LOCAL_HEADER_SIGNATURE = 0x04034b50
const CENTRAL_HEADER_SIGNATURE = 0x02014b50
const EOCD_SIGNATURE = 0x06054b50

const STORE = 0
const DEFLATE = 8

export function crc32(buffer) {
  let crc = 0xffffffff

  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8)
  }

  return (crc ^ 0xffffffff) >>> 0
}

/**
 * @param {{ name: string, data: Buffer }[]} entries 路径用 `/` 分隔；文件名限 ASCII，
 *   否则要额外置 UTF-8 标志位，而部分解压工具仍会按本地代码页解读，得不偿失
 * @returns {Buffer}
 */
export function createZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8')
    const compressed = deflateRawSync(entry.data, { level: 9 })
    const crc = crc32(entry.data)

    // 压缩后反而更大时改用 stored，省得为几十字节的文件付 deflate 的固定开销
    const useDeflate = compressed.length < entry.data.length
    const payload = useDeflate ? compressed : entry.data
    const method = useDeflate ? DEFLATE : STORE

    const local = Buffer.alloc(30)
    local.writeUInt32LE(LOCAL_HEADER_SIGNATURE, 0)
    local.writeUInt16LE(20, 4) // 解压所需版本 2.0
    local.writeUInt16LE(0, 6) // 通用标志位：文件名保证是 ASCII，无需 UTF-8 标志
    local.writeUInt16LE(method, 8)
    local.writeUInt16LE(DOS_TIME, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(payload.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28) // 扩展字段长度

    const central = Buffer.alloc(46)
    central.writeUInt32LE(CENTRAL_HEADER_SIGNATURE, 0)
    central.writeUInt16LE(20, 4) // 制作版本
    central.writeUInt16LE(20, 6) // 解压所需版本
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt16LE(DOS_TIME, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(payload.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt16LE(0, 30) // 扩展字段
    central.writeUInt16LE(0, 32) // 注释
    central.writeUInt16LE(0, 34) // 起始分卷
    central.writeUInt16LE(0, 36) // 内部属性
    central.writeUInt32LE(0, 38) // 外部属性
    central.writeUInt32LE(offset, 42)

    locals.push(local, nameBytes, payload)
    centrals.push(central, nameBytes)
    offset += local.length + nameBytes.length + payload.length
  }

  const centralDirectory = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(EOCD_SIGNATURE, 0)
  eocd.writeUInt16LE(0, 4) // 当前分卷
  eocd.writeUInt16LE(0, 6) // 中央目录起始分卷
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20) // 注释长度

  return Buffer.concat([...locals, centralDirectory, eocd])
}
