import { COVER_DATA_LIMIT } from './project-rules.mjs'

export async function compressCover(file) {
  if (file.size > 24 * 1024 * 1024) throw new Error('24MB 이하의 이미지 파일을 선택해 주세요.')
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('이미지를 열 수 없습니다. JPEG, PNG 또는 WebP 파일을 선택해 주세요.')
  }
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    const format = canvas.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'
    const largest = Math.max(image.width, image.height)
    for (const limit of [760, 600, 475, 375, 290, 220]) {
      const scale = Math.min(1, limit / largest)
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      if (format === 'image/jpeg') {
        context.fillStyle = '#fff'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [.82, .68, .53, .4]) {
        const data = canvas.toDataURL(format, quality)
        if (data.length <= COVER_DATA_LIMIT) return data
      }
    }
    throw new Error('대표 이미지를 압축할 수 없습니다. 더 작은 이미지를 선택해 주세요.')
  } finally {
    image.close()
  }
}
