import { InferenceSession, Tensor } from 'onnxruntime-node'
import sharp from 'sharp'
import type { Raster } from './mask.ts'
import type { CutoutModel } from './models.ts'
import { fromRgb } from './photo.ts'
import type { FindSubject } from './studio.ts'

/** Same preparation as rembg, which these models were packaged for: brightest pixel to 1, then the training average. */
export function toTensor(rgb: Uint8Array, { inputSize, mean, std }: Pick<CutoutModel, 'inputSize' | 'mean' | 'std'>): Float32Array {
  const area = inputSize * inputSize
  const out = new Float32Array(area * 3)
  let peak = 0
  for (const value of rgb) if (value > peak) peak = value
  for (let i = 0; i < area; i++) {
    for (let c = 0; c < 3; c++) out[c * area + i] = (rgb[i * 3 + c] / (peak || 1) - mean[c]) / std[c]
  }
  return out
}

/** Stretch raw scores over 0..255. */
export function toMask(scores: Float32Array, sigmoid: boolean): Uint8Array {
  const values = sigmoid ? scores.map((score) => 1 / (1 + Math.exp(-score))) : scores
  let low = Infinity
  let high = -Infinity
  for (const value of values) {
    if (value < low) low = value
    if (value > high) high = value
  }
  const range = high - low
  return Uint8Array.from(values, (value) => (range > 0 ? ((value - low) / range) * 255 : 0))
}

export async function loadCutout(path: string, model: CutoutModel): Promise<FindSubject> {
  // Without the arena, memory goes back to the system after each photo instead of staying at its peak
  const session = await InferenceSession.create(path, { enableCpuMemArena: false, enableMemPattern: false, logSeverityLevel: 3 })
  const [input] = session.inputNames
  const [output] = session.outputNames
  return async (rgb: Raster) => {
    const side = model.inputSize
    const small = await fromRgb(rgb).resize(side, side, { fit: 'fill' }).raw().toBuffer()
    const result = await session.run({ [input]: new Tensor('float32', toTensor(small, model), [1, 3, side, side]) }, [output])
    const mask = toMask(result[output].data as Float32Array, model.sigmoid)
    return sharp(mask, { raw: { width: side, height: side, channels: 1 } })
      .resize(rgb.width, rgb.height, { fit: 'fill' })
      .extractChannel(0)
      .raw()
      .toBuffer()
  }
}
