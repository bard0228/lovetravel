import { fetchDeviceCoordinates } from "./geolocation";

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint16(offset, littleEndian);
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  return view.getUint32(offset, littleEndian);
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number {
  const num = readUint32(view, offset, littleEndian);
  const den = readUint32(view, offset + 4, littleEndian);
  if (!den) return 0;
  return num / den;
}

function readDms(view: DataView, offset: number, littleEndian: boolean): number | null {
  if (offset + 24 > view.byteLength) return null;
  const deg = readRational(view, offset, littleEndian);
  const min = readRational(view, offset + 8, littleEndian);
  const sec = readRational(view, offset + 16, littleEndian);
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  return deg + min / 60 + sec / 3600;
}

/**
 * 從原始 JPEG ArrayBuffer 提取 EXIF GPS WGS 84 座標（壓縮前呼叫）
 * 回傳格式化字串 "lat, lng" 或 null
 */
export function extractExifGpsFromBuffer(buffer: ArrayBuffer): string | null {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
      return null;
    }

    let offset = 2;
    while (offset + 4 < view.byteLength) {
      if (view.getUint8(offset) !== 0xff) break;
      const marker = view.getUint8(offset + 1);
      if (marker === 0xda || marker === 0xd9) break; // SOS or EOI

      const segmentLength = view.getUint16(offset + 2, false);
      if (segmentLength < 2 || offset + 2 + segmentLength > view.byteLength) break;

      if (marker === 0xe1) {
        // APP1 - check "Exif\0\0"
        const exifHeaderOffset = offset + 4;
        if (
          exifHeaderOffset + 6 <= view.byteLength &&
          view.getUint32(exifHeaderOffset, false) === 0x45786966 &&
          view.getUint16(exifHeaderOffset + 4, false) === 0x0000
        ) {
          const tiffStart = exifHeaderOffset + 6;
          if (tiffStart + 8 > view.byteLength) return null;

          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (!littleEndian && byteOrder !== 0x4d4d) return null;

          const firstIfdOffset = readUint32(view, tiffStart + 4, littleEndian);
          const ifd0Start = tiffStart + firstIfdOffset;
          if (ifd0Start + 2 > view.byteLength) return null;

          const entryCount = readUint16(view, ifd0Start, littleEndian);
          let gpsIfdOffset: number | null = null;

          for (let i = 0; i < entryCount; i++) {
            const entryOffset = ifd0Start + 2 + i * 12;
            if (entryOffset + 12 > view.byteLength) break;
            const tag = readUint16(view, entryOffset, littleEndian);
            if (tag === 0x8825) {
              // GPSInfoIFDPointer
              gpsIfdOffset = readUint32(view, entryOffset + 8, littleEndian);
              break;
            }
          }

          if (gpsIfdOffset === null) return null;
          const gpsStart = tiffStart + gpsIfdOffset;
          if (gpsStart + 2 > view.byteLength) return null;

          const gpsEntries = readUint16(view, gpsStart, littleEndian);
          let latRef = "N";
          let lngRef = "E";
          let latVal: number | null = null;
          let lngVal: number | null = null;

          for (let i = 0; i < gpsEntries; i++) {
            const entryOffset = gpsStart + 2 + i * 12;
            if (entryOffset + 12 > view.byteLength) break;
            const tag = readUint16(view, entryOffset, littleEndian);
            if (tag === 0x0001) {
              latRef = String.fromCharCode(view.getUint8(entryOffset + 8));
            } else if (tag === 0x0002) {
              const valOffset = tiffStart + readUint32(view, entryOffset + 8, littleEndian);
              latVal = readDms(view, valOffset, littleEndian);
            } else if (tag === 0x0003) {
              lngRef = String.fromCharCode(view.getUint8(entryOffset + 8));
            } else if (tag === 0x0004) {
              const valOffset = tiffStart + readUint32(view, entryOffset + 8, littleEndian);
              lngVal = readDms(view, valOffset, littleEndian);
            }
          }

          if (latVal !== null && lngVal !== null) {
            const signedLat = latRef === "S" ? -Math.abs(latVal) : Math.abs(latVal);
            const signedLng = lngRef === "W" ? -Math.abs(lngVal) : Math.abs(lngVal);
            if (
              signedLat >= -90 &&
              signedLat <= 90 &&
              signedLng >= -180 &&
              signedLng <= 180 &&
              (signedLat !== 0 || signedLng !== 0)
            ) {
              return `${signedLat.toFixed(6)}, ${signedLng.toFixed(6)}`;
            }
          }
          return null;
        }
      }
      offset += 2 + segmentLength;
    }
    return null;
  } catch {
    return null;
  }
}

export async function extractExifGpsFromFile(file: File): Promise<string | null> {
  try {
    const buffer = await file.arrayBuffer();
    return extractExifGpsFromBuffer(buffer);
  } catch {
    return null;
  }
}

/**
 * 座標 3 層優先級的前 2 層：
 * 1. 先讀原始照片 EXIF GPS（壓縮前提取）
 * 2. 若無才抓當下手機 GPS
 * （第 3 層：若仍無，交由 AI 依收據地址推估）
 */
export async function resolveCoordinatesBeforeAi(files: File[]): Promise<string | undefined> {
  for (const f of files) {
    const exifGps = await extractExifGpsFromFile(f);
    if (exifGps) return exifGps;
  }
  const deviceGps = await fetchDeviceCoordinates();
  if (deviceGps?.formatted) return deviceGps.formatted;
  return undefined;
}
