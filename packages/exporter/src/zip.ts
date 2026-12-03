// 결정적 zip 쓰기·읽기(node:zlib, 의존성 0). jszip은 허용 목록에 있으나 guard:deps가 라이선스 식
// `(MIT OR GPL-3.0-or-later)`·pako `(MIT AND Zlib)`을 거부해 자체 구현(ASM-142).
// 결정성: 경로 오름차순, 시각 1980-01-01 00:00 고정, deflate level 9(작아지지 않으면 저장).
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export type ZipInput = ReadonlyMap<string, string | Uint8Array>;

const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
const FLAG_UTF8 = 0x0800;

function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}

export function zipFiles(files: ZipInput): Buffer {
  const names = [...files.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    if (name.startsWith("/") || name.includes("..") || name.includes("\\"))
      throw new Error(`zip 경로 금지: ${name}`);
    const v = files.get(name) ?? "";
    const data = typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v);
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, "utf8");
    const common = Buffer.concat([
      u16(20),
      u16(FLAG_UTF8),
      u16(useDeflate ? 8 : 0),
      u16(DOS_TIME),
      u16(DOS_DATE),
      u32(crc),
      u32(body.length),
      u32(data.length),
      u16(nameBuf.length),
      u16(0),
    ]);
    const lh = Buffer.concat([u32(0x04034b50), common, nameBuf]);
    central.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        common,
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        nameBuf,
      ]),
    );
    local.push(lh, body);
    offset += lh.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(names.length),
    u16(names.length),
    u32(cd.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...local, cd, end]);
}

/** zipFiles 산출(및 일반 저장/deflate zip) 읽기. 테스트·내보내기 검사용. */
export function readZip(buf: Buffer): Map<string, Buffer> {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("zip 끝 레코드 없음");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("중앙 디렉터리 손상");
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    const lnl = buf.readUInt16LE(lho + 26);
    const lel = buf.readUInt16LE(lho + 28);
    const start = lho + 30 + lnl + lel;
    const raw = buf.subarray(start, start + csize);
    out.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw));
    p += 46 + nlen + elen + clen;
  }
  return out;
}
